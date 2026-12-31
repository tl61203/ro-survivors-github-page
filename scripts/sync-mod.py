"""Three-way sync for the GM fork. Never run candidate code in the writer job."""
from collections import Counter
import hashlib
import json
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
         GAME + "/gm-motion.js", GAME + "/gm-hunt.js", GAME + "/gm-dodge.js", "tests/fixtures/guild-war-files.mjs", "tests/test_mod_sync.py",
         "scripts/stage-pages.mjs", "scripts/ci-policy.mjs", "scripts/wait-pages-artifact.mjs"}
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


# Resolve only the conflict regions, leaving Git's clean edits on both sides intact.
HUNK = re.compile(rb"(?ms)^<<<<<<< MOD\n(.*?)^\|{7} BASE\n(.*?)^=======\n(.*?)^>>>>>>> UPSTREAM\n")
PRELOAD = re.compile(rb'[ \t]*<link data-startup-module rel="modulepreload" crossorigin href="\./[\w./-]+\.js" />\r?\n')
IMPORT = re.compile(rb'(import\s*\{)([^{}\n]+)(\}\s*from\s*["\'][^"\']+["\'];?\s*)')
SETTING = re.compile(rb'([ \t]*(?:(?:const|let|var)\s+)?(?:trainer|gm)[A-Z_]\w*\s*[:=]\s*)'
                     rb'(-?(?:\d+(?:\.\d+)?|\.\d+)|true|false)([;,]?[ \t]*\r?\n?)')
# Keep literals, names, numbers and compound operators intact. Unrecognized
# syntax falls back to a manual review rather than splitting a string or regex.
TOKEN = re.compile(rb'''(?:'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"|[\w$\x80-\xff]+(?:\.\d+)?|\s+|[.,;:(){}\[\]]|[=><!?+\-*%&|^~]+)''')


def separate_edits(ours, base, theirs):
    """Combine two disjoint replacement spans in a sequence of lines or tokens."""
    def edit(side):
        left = 0
        end = min(len(base), len(side))
        while left < end and side[left] == base[left]:
            left += 1
        right = 0
        while right < end - left and side[-1-right] == base[-1-right]:
            right += 1
        return left, len(base) - right, side[left:len(side)-right]

    a, b = sorted((edit(ours), edit(theirs)), key=lambda e: e[0])
    if a[1] > b[0] or a[0] == b[0]:
        return None
    return base[:a[0]] + a[2] + base[a[1]:b[0]] + b[2] + base[b[1]:]


def merge_line(path, sides):
    ours, base, theirs = sides
    if ours == base or ours == theirs:
        return theirs
    if theirs == base:
        return ours
    if path.startswith(GAME + "/"):
        # A genuine same-setting conflict is MOD-first only in our namespace.
        settings = [SETTING.fullmatch(line) for line in sides]
        if all(settings) and len({(m[1], m[3]) for m in settings}) == 1:
            if len({m[2] in (b"true", b"false") for m in settings}) == 1:
                return ours
    imports = [IMPORT.fullmatch(line) for line in sides]
    if all(imports) and len({(m[1], m[3]) for m in imports}) == 1:
        names = [[s.strip() for s in m[2].split(b",")] for m in imports]
        if (all(re.fullmatch(rb"[a-zA-Z_$][\w$]*", n) for group in names for n in group)
                and set(names[1]) <= set(names[0]) & set(names[2])):
            return imports[0][1] + b", ".join(dict.fromkeys(names[2] + names[0])) + imports[0][3]
        return None
    if not path.endswith((".mjs", ".js")) or max(map(len, sides)) > 65536:
        return None
    parts = [TOKEN.findall(line) for line in sides]
    if any(b"".join(tokens) != line for tokens, line in zip(parts, sides)):
        return None
    merged = separate_edits(*parts)
    if merged is not None and TOKEN.findall(b"".join(merged)) == merged:
        return b"".join(merged)


def combine_hunk(path, match):
    sides = [side.splitlines(keepends=True) for side in match.groups()]
    ours, base, theirs = sides
    if not base:
        if path == GAME + "/index.html" and all(PRELOAD.fullmatch(line) for line in ours + theirs):
            return b"".join(dict.fromkeys(ours + theirs))
        return match[0]
    if len(ours) == len(base) == len(theirs):
        joined = [merge_line(path, lines) for lines in zip(*sides)]
        if None not in joined:
            return b"".join(joined)
    merged = separate_edits(*sides)
    return b"".join(merged) if merged is not None else match[0]


def migrate_ledger_wrapper(sources):
    # Guild tests moved the factory into a fixture. Rebase the fork's file
    # cleanup wrapper onto the new factory, including its aliased import.
    ours, base, theirs = sources
    old = b'import {createGuildWar} from "../server/guild-war.mjs";\n'
    new = b'import {createLedger} from "./fixtures/guild-war-ledger.mjs";\n'
    alias = old.replace(b"createGuildWar", b"createGuildWar as openGuildWar")
    if (theirs.startswith(new) and b"createGuildWar" not in theirs and base.count(old) == 1
            and ours.count(alias) == 1 and b"function createGuildWar(options)" in ours
            and b"createLedger" not in ours + base and b"cleanupArenaFiles" in ours):
        sources[0] = (new.replace(b"createLedger", b"createLedger as openGuildWar") +
                      ours.replace(alias, b"").replace(b"createGuildWar(", b"createLedger("))
        sources[1] = new + base.replace(old, b"").replace(b"createGuildWar(", b"createLedger(")


def previous_bundle(path, head, base, target):
    """Follow Git's detected upstream rename only for the same build entry."""
    def family(name):
        return re.fullmatch(re.escape(GAME) + r"/build/([^/]+)-[\w-]{6,}\.(js|css)", name)

    entry = family(path)
    if not entry or git("ls-tree", head, "--", path) or git("ls-tree", base, "--", path):
        return path
    records = iter(git("diff", "--name-status", "-z", "--find-renames", base, target,
                       "--", GAME + "/build").decode().rstrip("\0").split("\0"))
    for status in records:
        if not status:
            break
        old = next(records)
        if status.startswith("R") and next(records) == path:
            prior = family(old)
            if prior and prior.groups() == entry.groups():
                return old
    return path


# A repair branch contains one data-only commit on top of the current fork.
# Its only input is replacement text keyed to an unresolved three-way hunk.
REPAIR = ".github/mod-repair.json"
SENTINEL = b"\x01GM_LF\x02"


def repair_inputs(checkout, target):
    request = os.getenv("MOD_REPAIR_SHA")
    if not request:
        return checkout, {}
    if sha(request) != checkout:
        raise ValueError("Unexpected repair checkout")
    parent = sha(git("log", "-1", "--format=%P", checkout).decode().strip())
    if (git("diff", "--name-only", "-z", parent, checkout) != REPAIR.encode() + b"\0"
            or not git("ls-tree", checkout, "--", REPAIR).startswith(b"100644 blob ")
            or git("ls-tree", parent, "--", REPAIR)):
        raise ValueError("Only a new repair manifest is allowed")
    if int(git("cat-file", "-s", f"{checkout}:{REPAIR}")) > 256 * 1024:
        raise ValueError("Repair request too large")
    data = json.loads(git("show", f"{checkout}:{REPAIR}").decode())
    if (set(data) != {"head", "target", "fixes"} or data["head"] != parent
            or data["target"] != target or remote(FORK) != parent):
        raise ValueError("Stale or invalid repair request")
    fixes = data["fixes"]
    # A delayed schedule can be retried once per revision pair through the
    # same owner-only gate. A check may request a normal merge, never a fix.
    allow_sync_check = os.getenv("GITHUB_REF_NAME") == f"mod-repair-{parent[:12]}-{target[:12]}-check"
    if not isinstance(fixes, dict) or len(fixes) > 64:
        raise ValueError("Invalid repair set")
    if allow_sync_check != (not fixes):
        raise ValueError("Only a matching sync check must have an empty repair set")
    for key, value in fixes.items():
        if (not re.fullmatch("[0-9a-f]{64}", key) or not isinstance(value, str)
                or "\0" in value or SENTINEL in value.encode()
                or re.search(r"(?m)^(?:<<<<<<<|\|{7}|=======|>>>>>>>)", value)):
            raise ValueError("Invalid repair hunk")
    return parent, fixes


def resolve_hunk(path, match, bundle, fixes):
    merged = combine_hunk(path, match)
    if merged != match[0]:
        return merged
    key = hashlib.sha256(path.encode() + b"\0" + str(match.start()).encode() + b"\0" + merged).hexdigest()
    if key in fixes:
        text = fixes.pop(key).encode()
        return text.replace(b"\n", SENTINEL) if bundle else text

    def snippet(raw):
        if bundle:
            raw = raw.replace(b"\n", b"").replace(SENTINEL, b"\n")
        return raw.decode("utf-8", errors="replace")

    report = dict(file=path, key=key, mod=snippet(match[1]), base=snippet(match[2]), upstream=snippet(match[3]))
    report["before"] = snippet(match.string[max(0, match.start()-220):match.start()])
    report["after"] = snippet(match.string[match.end():match.end()+220])
    if any(len(report[k]) > 6000 for k in ("mod", "base", "upstream")):
        report = dict(file=path, key=key, oversized=True)
    # A single escaped line, never a workflow command or an executable patch.
    print("MOD_CONFLICT " + json.dumps(report, ensure_ascii=True), flush=True)
    return merged


def refine_merge(path, versions, folder, fixes):
    bundle = path.startswith(GAME + "/build/") and path.endswith((".js", ".css"))
    if not ((path.startswith((GAME + "/", "server/", "tests/")) and path.endswith((".js", ".mjs", ".css")))
            or path == GAME + "/index.html"):
        return None
    sentinel = SENTINEL
    sources = []
    old = previous_bundle(path, *versions) if bundle else path
    for rev, name in zip(versions, (old, old, path)):
        if not git("ls-tree", rev, "--", name).startswith(b"100644 blob "):
            return None
        src = git("show", f"{rev}:{name}")
        if sentinel in src or b"\0" in src or re.search(rb"(?m)^(?:<<<<<<<|\|{7}|=======|>>>>>>>)", src):
            return None
        sources.append(src)
    if path == "tests/guild-war-progress.test.mjs":
        migrate_ledger_wrapper(sources)
    inputs = []
    for i, src in enumerate(sources):
        if bundle:
            src = re.sub(rb"([;{}])", rb"\1\n", src.replace(b"\n", sentinel))
        source = folder / f"side{i}"
        source.write_bytes(src)
        inputs.append(str(source))
    result = subprocess.run(["git", "merge-file", "--diff3", "-p", "-L", "MOD", "-L", "BASE",
                             "-L", "UPSTREAM", *inputs], stdout=subprocess.PIPE)
    merged = result.stdout
    if result.returncode:
        if not 0 < result.returncode <= 127:
            return None
        merged, count = HUNK.subn(lambda m: resolve_hunk(path, m, bundle, fixes), merged)
        if count != result.returncode or b"<<<<<<<" in merged:
            return None
    return merged.replace(b"\n", b"").replace(sentinel, b"\n") if bundle else merged


MOD_HOOK = re.compile(rb"\b(?:trainer[A-Z_]\w*|roBattleTrainer|GmMotion|soloAntNestScript|trainer-[\w-]+)\b")


def check_mod_hooks(head, tree):
    # Also guard conflict-free Git merges. A removed or renamed bundle must
    # still contain the MOD hooks or we must stop before advancing the marker.
    changes = git("diff", "--name-status", "-z", "--find-renames=40%", head, tree, "--", GAME).split(b"\0")
    items = iter(changes[:-1])
    for status in items:
        old = next(items).decode()
        new = next(items).decode() if status.startswith(b"R") else old
        if status == b"A" or not old.endswith((".js", ".css", ".html")):
            continue
        before = Counter(MOD_HOOK.findall(git("show", f"{head}:{old}")))
        if not before:
            continue
        after = Counter() if status == b"D" else Counter(MOD_HOOK.findall(git("show", f"{tree}:{new}")))
        missing = before - after
        if missing:
            raise ValueError(f"MOD hooks missing from {new!r}: {sorted(missing)[:10]!r}")


def candidate(head, base, target, fixes=None):
    pending = dict(fixes or {})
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
        blocked, resolved = [], []
        for path in paths:
            merged = refine_merge(path, (head, base, other), folder, pending)
            if merged is None:
                blocked.append(path)
            else:
                git("update-index", "--add", "--cacheinfo", "100644", blob(merged), path, index=index)
                resolved.append(path)
        if pending:
            raise ValueError("Repair request contains stale or unrelated hunk keys")
        if blocked:
            raise ValueError("MOD 合併衝突，已保留現有版本。需處理 " + repr(blocked))
        git("update-index", "--add", "--cacheinfo", "100644", blob((target + "\n").encode()),
            MARKER, index=index)
        result = oid("write-tree", index=index)
        paths = git("diff", "--name-only", "--no-renames", "-z", head, result).decode().split("\0")
        if any(protected(p) and p != MARKER for p in paths):
            raise ValueError("Protected fork files changed")
        check_mod_hooks(head, result)
        if resolved:
            summary("已自動合併衝突檔案\n\n" +
                    "\n".join("    " + repr(p) for p in resolved))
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
    if os.getenv("MOD_REPAIR_SHA"):
        repair_inputs(oid("rev-parse", "HEAD"), target)
        if base == target:
            raise ValueError("This update has already been integrated")
    emit("target", target)
    emit("changed", str(base != target).lower())
    summary(f"上游基準 {base} → {target}" if base != target else f"上游已同步至 {target}。")


def build(target, publish):
    checkout = oid("rev-parse", "HEAD")
    head, fixes = repair_inputs(checkout, target)
    base = sha(git("show", f"{head}:{MARKER}").decode().strip())
    if base == target:
        if publish:
            raise ValueError("No changes to publish")
        emit("tree", oid("rev-parse", "HEAD^{tree}"))
        return
    fetch_history(base, target)
    tree = candidate(head, base, target, fixes)
    if not publish:
        git("read-tree", "-m", "-u", checkout, tree)
        emit("tree", tree)
        summary(git("diff", "--shortstat", head, tree).decode().strip())
        return
    # Rebuild on a separate runner. No candidate checkout, test code or artifact
    # from the read-only job is executed here.
    if sha(os.environ["TESTED_TREE"]) != tree:
        raise ValueError("Rebuilt tree differs from the tested one")
    if head != remote(FORK):
        raise ValueError("main changed during testing. Retry with the latest MOD.")
    if target != remote(UPSTREAM):
        raise ValueError("Upstream changed during testing. Rebuild against the new release.")
    trailers = f"Upstream-Commit: {target}"
    if fixes:
        trailers += f"\nMOD-Repair: {checkout}"
    commit = oid("commit-tree", tree, "-p", head, "-m", f"Sync upstream {target[:12]} with GM MOD",
                 "-m", trailers)
    git("-c", "credential.helper=", "-c", "credential.helper=!gh auth git-credential",
        "push", FORK, f"{commit}:refs/heads/main")
    emit("commit", commit)
    summary(f"已保留 MOD 並同步至 {commit}。")


def verify():
    from precache import render
    root = Path(GAME)
    expected = {name: hashlib.sha256((root / name).read_bytes()).digest()
                for name in ("index.html", "release.json", "save-storage.js", "save-transfer.js", "gm-motion.js", "gm-hunt.js", "gm-dodge.js", "standalone-guild-war-rules.js",
                             "standalone-guild-war-rewards.js", "standalone-ant-hell.js", "standalone-tower.js")}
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
