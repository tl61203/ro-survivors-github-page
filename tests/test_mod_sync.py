"""Exercise the sync against a tiny, offline fork, including a concurrent edit."""
from pathlib import Path
import importlib.util
import os
import tempfile
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location("sync", Path(__file__).resolve().parents[1] / "scripts/sync-mod.py")
sync = importlib.util.module_from_spec(spec)
spec.loader.exec_module(sync)


class SyncTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        previous = Path.cwd()
        os.chdir(temp.name)
        self.addCleanup(os.chdir, previous)
        sync.git("init", "-q", "-b", "main")
        self.bundle = sync.GAME + "/build/main-example.js"
        self.index = sync.GAME + "/index.html"
        self.policy = ".github/workflows/pages.yml"
        self.base = self.commit({self.bundle: "a();b();c();d();e();\n", self.index: "<head>\n</head>\n",
                                 self.policy: "template", "old.txt": "removed", "conflict": "old"})
        self.head = self.commit({self.bundle: "gm();b();c();d();e();\n", self.policy: "local",
                                 sync.MARKER: self.base + "\n", "conflict": "my edits", "my-mod": "keep",
                                 self.index: self.links("gm")})
        sync.git("checkout", "-q", "--detach", self.base)

    def commit(self, changes):
        for name, data in changes.items():
            path = Path(name)
            path.parent.mkdir(parents=True, exist_ok=True)
            if data is None:
                path.unlink()
            else:
                path.write_bytes(data.encode())
        sync.git("add", "-A")
        sync.git("commit", "-qm", "fixture")
        return sync.oid("rev-parse", "HEAD")

    def links(self, module):
        return f'<head>\n<link data-startup-module rel="modulepreload" crossorigin href="./{module}.js" />\n</head>\n'

    def test_disjoint_edits_and_protected_paths(self):
        tip = self.commit({self.bundle: "a();b();c();d();up();\n", self.index: self.links("added"),
                           self.policy: "do not copy", ".github/workflows/auto-sync.yml": "skip",
                           "scripts/sync-mod.py": "skip", "new.txt": "added", "old.txt": None})
        tree = sync.candidate(self.head, self.base, tip)
        self.assertEqual(tree, sync.candidate(self.head, self.base, tip))
        self.assertEqual(sync.git("show", tree + ":" + self.bundle), b"gm();b();c();d();up();\n")
        html = sync.git("show", tree + ":" + self.index)
        self.assertIn(b"gm.js", html)
        self.assertIn(b"added.js", html)
        self.assertEqual(sync.git("show", tree + ":" + self.policy), b"local")
        self.assertEqual(sync.git("show", tree + ":my-mod"), b"keep")
        self.assertEqual(sync.git("show", tree + ":new.txt"), b"added")
        self.assertEqual(sync.git("show", tree + ":" + sync.MARKER), (tip + "\n").encode())
        self.assertFalse(sync.git("ls-tree", tree, "--", "old.txt", ".github/workflows/auto-sync.yml", "scripts/sync-mod.py"))
        self.assertFalse(sync.git("status", "--porcelain"))

    def test_conflicts_do_not_move_main(self):
        tip = self.commit({"conflict": "theirs", self.bundle: "changed();b();c();d();e();\n"})
        with self.assertRaisesRegex(ValueError, "conflict"):
            sync.candidate(self.head, self.base, tip)
        self.assertEqual(self.head, sync.oid("rev-parse", "main"))

    def test_entire_prepare_and_push_to_local_fork(self):
        tip = self.commit({"new.txt": "added"})
        root = Path.cwd().resolve()
        upstream = root / "upstream.git"
        fork = root / "fork.git"
        sync.git("init", "--bare", "-q", str(upstream))
        sync.git("init", "--bare", "-q", str(fork))
        sync.git("push", "-q", str(upstream), tip + ":refs/heads/main")
        sync.git("push", "-q", str(fork), self.head + ":refs/heads/main")
        sync.git("checkout", "-q", "main")
        with patch.object(sync, "UPSTREAM", upstream.as_uri()), patch.object(sync, "FORK", fork.as_uri()), \
             patch.object(sync, "emit") as output, patch.object(sync, "summary"):
            sync.build(tip, False)
            tested = output.call_args.args[1]
            self.assertEqual(sync.oid("write-tree"), tested)
            self.assertEqual(Path(sync.MARKER).read_text().strip(), tip)
            with patch.object(sync.os, "environ", {**os.environ, "TESTED_TREE": tested}):
                sync.build(tip, True)
            final = sync.remote(fork.as_uri())
            self.assertEqual(sync.oid("rev-parse", final + "^{tree}"), tested)
            self.assertEqual(sync.oid("rev-parse", final + "^"), self.head)
            self.assertIn(tip, sync.git("log", "-1", "--format=%B", final).decode())

    def test_reject_unverified_tree_or_changed_fork(self):
        tip = self.commit({"new.txt": "added"})
        sync.git("checkout", "-q", "main")
        tree = sync.candidate(self.head, self.base, tip)
        with patch.object(sync, "fetch_history"), patch.object(sync, "remote", return_value=tip):
            with patch.object(sync.os, "environ", {**os.environ, "TESTED_TREE": "f" * 40}), self.assertRaisesRegex(ValueError, "tested"):
                sync.build(tip, True)
            with patch.object(sync.os, "environ", {**os.environ, "TESTED_TREE": tree}), self.assertRaisesRegex(ValueError, "main changed"):
                sync.build(tip, True)
        self.assertEqual(sync.oid("rev-parse", "main"), self.head)


if __name__ == "__main__":
    unittest.main()
