"""Three-way sync for the GM fork. Never run candidate code in the writer job."""
import hashlib
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import time
import urllib.request

UPSTREAM = "https://github.com/Unknown-ai-game/ro-survivors-github-page.git"
FORK = "https://github.com/tl61203/ro-survivors-github-page.git"
SITE = "https://tl61203.github.io/ro-survivors-github-page/"
MARKER = ".github/mod-upstream.txt"
GAME = "ro-survivors-frontend-2026-12-02"
LOCAL = {".gitignore", ".gitattributes", ".gitmodules", "README.md", "scripts/sync-mod.py",
         "tests/test_mod_sync.py", "scripts/stage-pages.mjs", "scripts/ci-policy.mjs",
         "scripts/wait-pages-artifact.mjs"}
BOT = "github-actions[bot]"
MAIL = "41898282+github-actions[bot]@users.noreply.github.com"


def git(*args, data=None, index=None):
    env = os.environ.copy()
    if index:
        env["GIT_INDEX_FILE"] = str(index)
    return subprocess.check_output(
        ["git", "-c", "core.autocrlf=false", "-c", f"user.name={BOT}",
         "-c", f"user.email={MAIL}", *args], input=data, env=env)


def sha(value):
    if not re.fullmatch("[0-9a-f]{40}", value):
        raise ValueError("Expected full Git object ID")
    return value


def oid(*args, **kwargs):
    return sha(git(*args, **kwargs).decode().strip())


def emit(key, value):
    print(f"{key}: {value}", flush=True)
    if "GITHUB_OUTPUT" in os.environ:
        with open(os.environ["GITHUB_OUTPUT"], "a", encoding="utf-8") as stream:
            print(f"{key}={value}", file=stream)


def summary(message):
    print(message, flush=True)
    if "GITHUB_STEP_SUMMARY" in os.environ:
        with open(os.environ["GITHUB_STEP_SUMMARY"], "a", encoding="utf-8") as stream:
            print(message, file=stream)


def remote(url):
    return sha(git("ls-remote", "--exit-code", url, "refs/heads/main").decode().split()[0])


def blob(data):
    return oid("hash-object", "-w", "--stdin", data=data)


def protected(path):
    return (path in LOCAL or path.startswith((".github/", "tests/gm-", ".impeccable/"))
            or path.split("/")[-1] in {".gitattributes", ".gitmodules"})


def filtered_tree(base, target, index):
    # Build a synthetic upstream tree that never imports CI or deployment policy.
    records = git("diff", "--raw", "-z", "--no-abbrev", "--no-renames", base, target).split(b"\0")
    changes = []
    for header, raw in zip(records[::2], records[1::2]):
        path = raw.decode()
        if protected(path):
            continue
        _, mode, _, obj, _ = header.split()
        if mode not in (b"100644", b"100755", b"000000"):
            raise ValueError(f"Unsupported file type: {path!r}")
        changes.append(mode + b" " + obj + b"\t" + raw + b"\0")
    git("read-tree", base, index=index)
    git("update-index", "-z", "--index-info", index=index, data=b"".join(changes))
    return oid("write-tree", index=index)


def refine_merge(path, versions, folder):
    # Long one-line bundles can have independent edits on the same line.
    # Make statement boundaries visible to Git without reformatting the bundle.
    bundle = path.startswith(GAME + "/build/") and path.endswith((".js", ".css"))
    html = path == GAME + "/index.html"
    if not (bundle or html):
        return None
    sentinel = b"\x01GM_LF\x02"
    inputs = []
    for i, rev in enumerate(versions):
        if not git("ls-tree", rev, "--", path).startswith(b"100644 blob "):
            return None
        src = git("show", f"{rev}:{path}")
        if sentinel in src or b"\0" in src:
            return None
        if bundle:
            src = re.sub(rb"([;{}])", rb"\1\n", src.replace(b"\n", sentinel))
        source = folder / f"side{i}"
        source.write_bytes(src)
        inputs.append(str(source))
    result = subprocess.run(["git", "merge-file", "--diff3", "-p", "-L", "MOD", "-L", "BASE",
                             "-L", "UPSTREAM", *inputs], stdout=subprocess.PIPE)
    merged = result.stdout
    if result.returncode:
        if not html:
            return None
        # Only combine independent preload insertions into the same empty gap.
        def combine(match):
            links = (match[1] + match[2]).splitlines(keepends=True)
            if not all(re.fullmatch(rb'[ \t]*<link data-startup-module rel="modulepreload" crossorigin href="\./[\w./-]+\.js" />\r?\n', line) for line in links):
                return match[0]
            return b"".join(dict.fromkeys(links))
        merged, count = re.subn(rb"(?ms)^<<<<<<< MOD\n(.*?)^\|{7} BASE\n=======\n(.*?)^>>>>>>> UPSTREAM\n", combine, merged)
        if count != result.returncode or b"<<<<<<<" in merged:
            return None
    return merged.replace(b"\n", b"").replace(sentinel, b"\n") if bundle else merged


def candidate(head, base, target):
    with tempfile.TemporaryDirectory() as tmp:
        folder = Path(tmp)
        index = folder / "index"
        filtered = filtered_tree(base, target, index)
        other = oid("commit-tree", filtered, "-p", base, "-m", "Filtered upstream")
        merge = subprocess.run(["git", "-c", "core.autocrlf=false", "merge-tree", "--write-tree",
                                "--name-only", "--no-messages", "-z", "--merge-base=" + base,
                                head, other], stdout=subprocess.PIPE)
        if merge.returncode not in (0, 1):
            raise RuntimeError("Cannot compute the merge")
        tree, *paths = merge.stdout.decode().rstrip("\0").split("\0")
        if merge.returncode and not paths:
            raise RuntimeError("Unidentified merge conflict")
        git("read-tree", sha(tree), index=index)
        blocked = []
        for path in paths:
            merged = refine_merge(path, (head, base, other), folder)
            if merged is None:
                blocked.append(path)
            else:
                git("update-index", "--add", "--cacheinfo", "100644", blob(merged), path, index=index)
        if blocked:
            raise ValueError("MOD 合併衝突，已保留現有版本。需處理 " + repr(blocked))
        git("update-index", "--add", "--cacheinfo", "100644", blob((target + "\n").encode()),
            MARKER, index=index)
        result = oid("write-tree", index=index)
        paths = git("diff", "--name-only", "--no-renames", "-z", head, result).decode().split("\0")
        if any(protected(p) and p != MARKER for p in paths):
            raise ValueError("Protected fork files changed")
        return result


def fetch_history(base, target):
    for depth in (128, 1024, 4096):
        git("fetch", "--no-tags", "--no-recurse-submodules", f"--depth={depth}", UPSTREAM, target)
        if subprocess.run(["git", "merge-base", "--is-ancestor", base, target],
                          stderr=subprocess.DEVNULL).returncode == 0:
            return
    raise ValueError("Upstream history has diverged from the recorded revision")


def plan():
    base = sha(Path(MARKER).read_text().strip())
    target = remote(UPSTREAM)
    emit("target", target)
    emit("changed", str(base != target).lower())
    summary(f"上游基準 {base} → {target}" if base != target else f"上游已同步至 {target}。")


def build(target, publish):
    head = oid("rev-parse", "HEAD")
    base = sha(git("show", f"{head}:{MARKER}").decode().strip())
    if base == target:
        if publish:
            raise ValueError("No changes to publish")
        emit("tree", oid("rev-parse", "HEAD^{tree}"))
        return
    fetch_history(base, target)
    tree = candidate(head, base, target)
    if not publish:
        git("read-tree", "-m", "-u", head, tree)
        emit("tree", tree)
        summary(git("diff", "--shortstat", head, tree).decode().strip())
        return
    # Rebuild on a separate runner. No candidate checkout, test code or artifact
    # from the read-only job is executed here.
    if sha(os.environ["TESTED_TREE"]) != tree:
        raise ValueError("Rebuilt tree differs from the tested one")
    if head != remote(FORK):
        raise ValueError("main changed during testing. Retry with the latest MOD.")
    commit = oid("commit-tree", tree, "-p", head, "-m", f"Sync upstream {target[:12]} with GM MOD",
                 "-m", f"Upstream-Commit: {target}")
    git("-c", "credential.helper=", "-c", "credential.helper=!gh auth git-credential",
        "push", FORK, f"{commit}:refs/heads/main")
    emit("commit", commit)
    summary(f"已保留 MOD 並同步至 {commit}。")


def verify():
    from precache import render
    root = Path(GAME)
    expected = {name: hashlib.sha256((root / name).read_bytes()).digest()
                for name in ("index.html", "release.json", "gm-motion.js")}
    expected["sw.js"] = hashlib.sha256(render(root).encode()).digest()
    for path in (root / "build").glob("*.js"):
        if path.name.startswith(("main-", "soul_linker-")):
            expected["build/" + path.name] = hashlib.sha256(path.read_bytes()).digest()
    for i in range(35):
        try:
            for name in ("sw.js", *[k for k in expected if k != "sw.js"]):
                with urllib.request.urlopen(SITE + name + f"?check={os.environ['GITHUB_RUN_ID']}-{i}", timeout=15) as res:
                    if hashlib.sha256(res.read()).digest() != expected[name]:
                        break
            else:
                summary(f"已驗證 [GM 遊戲與離線快取]({SITE}?trainer=1)。")
                return
        except OSError as error:
            print(error, flush=True)
        time.sleep(10)
    raise RuntimeError("Pages does not match the tested files. Check the Pages run.")


if __name__ == "__main__":
    try:
        mode = sys.argv[1]
        if mode == "plan":
            plan()
        elif mode in ("prepare", "publish"):
            build(sha(os.environ["TARGET"]), mode == "publish")
        elif mode == "verify":
            verify()
        else:
            raise ValueError("Unknown mode")
    except Exception as error:
        summary("同步未完成，請檢查執行紀錄。\n\n    " + str(error)[:2000].replace("\n", "\n    "))
        raise
