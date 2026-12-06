"""Check the deployable shell without npm dependencies or a browser."""

import argparse
import base64
import hashlib
from html.parser import HTMLParser
import json
from pathlib import Path
import re
import subprocess
import sys
from urllib.parse import unquote, urlsplit

DEFAULT_ROOT = Path(__file__).resolve().parents[1] / "ro-survivors-frontend-2026-12-02"
STATIC_IMPORT = re.compile(r'''\b(?:import|export)\s*(?:[^;'"\x60]*?\bfrom\s*)?['"](\.{1,2}/[^'"\n]+)['"]''')
DYNAMIC_IMPORT = re.compile(r'''\bimport\s*\(\s*['"](\.{1,2}/[^'"\n]+)['"]\s*\)''')


class DeploymentError(Exception):
    pass


class Resources(HTMLParser):
    def __init__(self):
        super().__init__()
        self.urls = []

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == "script" and attrs.get("src"):
            self.urls.append(attrs["src"])
        if tag == "link" and set(attrs.get("rel", "").split()) & {
            "stylesheet", "modulepreload", "manifest", "icon", "apple-touch-icon"
        } and attrs.get("href"):
            self.urls.append(attrs["href"])


def resource(root, owner, url):
    parsed = urlsplit(url)
    if parsed.scheme or parsed.netloc or not parsed.path:
        return None
    path = unquote(parsed.path)
    if path.startswith("/"):
        raise DeploymentError(f"Root-relative resource is not portable to fork Pages: {url}")
    target = (owner.parent / path).resolve()
    if not target.is_relative_to(root) or not target.is_file():
        raise DeploymentError(f"Missing local resource in {owner.name}: {url}")
    return target


def check(root):
    root = root.resolve()
    for name in ("index.html", "sw.js", "app-manifest.json", "status.json", "assets/manifest.json"):
        if not (root / name).is_file():
            raise DeploymentError(f"Missing required file: {name}")
    for name in ("app-manifest.json", "status.json", "assets/manifest.json"):
        json.loads((root / name).read_text())

    worker = (root / "sw.js").read_text()
    manifest = re.search(r"const PRECACHE = JSON\.parse\(atob\('([^']+)'\)\);", worker)
    identity = re.search(r"const SHELL = 'ro-shell-([0-9a-f]{12})';", worker)
    if not manifest or not identity:
        raise DeploymentError("Cannot locate the offline shell manifest or identity")
    entries = json.loads(base64.b64decode(manifest[1], validate=True))
    if not isinstance(entries, list) or not entries:
        raise DeploymentError("Offline shell manifest is empty or invalid")
    cached, digest = set(), hashlib.sha256()
    for entry in entries:
        if not isinstance(entry, list) or len(entry) != 2:
            raise DeploymentError("Invalid offline shell entry")
        name, size = entry
        if not isinstance(name, str) or type(size) is not int or size < 0:
            raise DeploymentError("Invalid offline shell path or byte size")
        if name in cached:
            raise DeploymentError(f"Duplicate offline shell entry: {name}")
        path = resource(root, root / "sw.js", name)
        if path is None:
            raise DeploymentError(f"Offline shell entry must be local: {name}")
        body = path.read_bytes()
        if len(body) != size:
            raise DeploymentError(f"Stale precache size for {name}; run npm run precache")
        cached.add(name)
        digest.update(name.encode())
        digest.update(b"\0")
        digest.update(body)
    if identity[1] != digest.hexdigest()[:12]:
        raise DeploymentError("Stale offline shell identity; run npm run precache")

    def require_cached(owner, url):
        target = resource(root, owner, url)
        if target is not None and target.suffix in {".js", ".css"}:
            relative = target.relative_to(root).as_posix()
            if relative not in cached:
                raise DeploymentError(f"Code resource is missing from offline precache: {relative}")

    for html in root.glob("*.html"):
        parser = Resources()
        parser.feed(html.read_text())
        for url in parser.urls:
            require_cached(html, url)
    scripts = sorted(root.rglob("*.js"))
    for script in scripts:
        source = script.read_text()
        for pattern in (STATIC_IMPORT, DYNAMIC_IMPORT):
            for match in pattern.finditer(source):
                require_cached(script, match[1])
        result = subprocess.run(["node", "--check", str(script)], capture_output=True, text=True)
        if result.returncode:
            details = "\n".join(result.stderr.splitlines()[-8:])[-3000:]
            raise DeploymentError(f"JavaScript syntax error in {script.relative_to(root)}:\n{details}")
    return len(cached), len(scripts)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, default=DEFAULT_ROOT)
    args = parser.parse_args()
    try:
        files, scripts = check(args.root)
    except (DeploymentError, OSError, ValueError, TypeError) as error:
        print(f"Deployment check failed: {error}", file=sys.stderr)
        return 1
    print(f"Deployment checks passed: {files} cached files, {scripts} JavaScript files.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
