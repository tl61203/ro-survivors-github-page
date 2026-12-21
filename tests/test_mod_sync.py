"""Exercise the sync against a tiny, offline fork, including a concurrent edit."""
from pathlib import Path
import importlib.util
import json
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

    def fork_changes(self, original, local, upstream):
        base = self.commit(original)
        head = self.commit({**local, sync.MARKER: base + "\n"})
        sync.git("checkout", "-q", "--detach", base)
        target = self.commit(upstream)
        return head, base, target

    def test_guild_upgrade_and_local_close_are_both_retained(self):
        path = "server/guild-war.mjs"
        old = "  return {join,pickChest,status,\n    close(){save();},\n  };\n"
        ours = old.replace("close(){save();}", "close(opts){if(opts.saveJournal)save();}")
        theirs = old.replace("pickChest,", "pickChest,progression,upgrade,")
        refs = self.fork_changes({path: old}, {path: ours}, {path: theirs})
        tree = sync.candidate(*refs)
        self.assertEqual(sync.git("show", tree + ":" + path),
                         ours.replace("pickChest,", "pickChest,progression,upgrade,").encode())
        self.assertEqual(sync.candidate(*refs), tree)

    def test_ledger_factory_migration_retains_cleanup(self):
        p = "tests/guild-war-progress.test.mjs"
        old = ('import {join} from "node:path";\n'
               'import {createGuildWar} from "../server/guild-war.mjs";\n'
               'import test from "node:test";\n\n'
               'const make=()=>createGuildWar({file});\n')
        ours = old.replace("{join}", "{dirname,join}").replace("{createGuildWar}", "{createGuildWar as openGuildWar}")
        ours = ours.replace("const make", "function createGuildWar(options) {return openGuildWar(options);}\n"
                                          "function cleanupArenaFiles(dir) {}\nconst make")
        new = ('import {createLedger} from "./fixtures/guild-war-ledger.mjs";\n'
               + old.splitlines(True)[0] + "".join(old.splitlines(True)[2:]).replace("createGuildWar", "createLedger"))
        tree = sync.candidate(*self.fork_changes({p: old}, {p: ours}, {p: new}))
        merged = sync.git("show", tree + ":" + p)
        for fragment in (b"createLedger as openGuildWar", b"function createLedger(options)",
                         b"cleanupArenaFiles(dir)", b"const make=()=>createLedger({file})"):
            self.assertIn(fragment, merged)
        self.assertNotIn(b"createGuildWar", merged)

    def test_imports_tokens_and_mod_defaults(self):
        path = sync.GAME + "/standalone-example.js"
        src = 'import {run} from "./combat.js";\nconst trainerRate = 10;\nsetRate(1,2);\n'
        ours = src.replace("{run}", "{run,mod}").replace("10;", "20;").replace("(1,", "(3,")
        theirs = src.replace("{run}", "{run,cast}").replace("10;", "30;").replace(",2)", ",4)")
        tree = sync.candidate(*self.fork_changes({path: src}, {path: ours}, {path: theirs}))
        self.assertEqual(sync.git("show", tree + ":" + path),
                         b'import {run, cast, mod} from "./combat.js";\nconst trainerRate = 20;\nsetRate(3,4);\n')

    def test_one_ambiguous_hunk_blocks_the_entire_update(self):
        p = "server/guild-war.mjs"
        src = "score(1,2);\nkeep();\nkeep2();\nconst cap = 5;\n"
        ours = src.replace("1,", "4,").replace("5;", "20;")
        theirs = src.replace(",2", ",8").replace("5;", "50;")
        head, base, target = self.fork_changes({p: src}, {p: ours}, {p: theirs})
        with self.assertRaisesRegex(ValueError, "guild-war.mjs"):
            sync.candidate(head, base, target)
        self.assertEqual(sync.git("show", head + ":" + sync.MARKER), (base + "\n").encode())
        self.assertEqual(sync.oid("rev-parse", "main"), self.head)

    def test_silent_hook_removal_is_rejected(self):
        p = sync.GAME + "/battle.js"
        refs = self.fork_changes({p: "trainerFreeRefine();\n"}, {}, {p: "refine();\n"})
        with self.assertRaisesRegex(ValueError, "trainerFreeRefine"):
            sync.candidate(*refs)

    def test_renamed_bundle_retains_hooks_and_local_files(self):
        p = sync.GAME + "/build/main-old.js"
        q = sync.GAME + "/build/main-new.js"
        motion = sync.GAME + "/gm-motion.js"
        src = "start();\n" * 20
        refs = self.fork_changes({p: src}, {p: "trainerBoot();\n" + src, motion: "local"},
                                 {p: None, q: src, motion: "upstream"})
        tree = sync.candidate(*refs)
        self.assertEqual(sync.git("show", tree + ":" + q), ("trainerBoot();\n" + src).encode())
        self.assertEqual(sync.git("show", tree + ":" + motion), b"local")

    def test_content_conflict_on_renamed_bundle(self):
        old = sync.GAME + "/build/main-abc12345.js"
        new = sync.GAME + "/build/main-new67890.js"
        base = "const a=1;const b=2;call(a,b);\n" + "".join(f"draw({i});\n" for i in range(20))
        ours = base.replace("a=1", "a=trainerSpeed()")
        theirs = base.replace("b=2", "b=4")
        refs = self.fork_changes({old: base}, {old: ours}, {old: None, new: theirs})
        tree = sync.candidate(*refs)
        self.assertEqual(sync.git("show", tree + ":" + new), ours.replace("b=2", "b=4").encode())
        self.assertFalse(sync.git("ls-tree", tree, "--", old))

    def test_competing_gameplay_defaults_are_not_guessed(self):
        path = self.bundle
        args = self.fork_changes({path: "const cap=10;\n"}, {path: "const cap=20;\n"}, {path: "const cap=12;\n"})
        with self.assertRaisesRegex(ValueError, "main-example.js"):
            sync.candidate(*args)

    def requested_merge(self):
        head, base, target = self.fork_changes(
            {self.bundle: "const rate=5;start();\n"},
            {self.bundle: "const rate=trainerRate()?20:5;start();\n"},
            {self.bundle: "const rate=7;start();\n"})
        with patch("builtins.print") as messages, self.assertRaisesRegex(ValueError, "main-example"):
            sync.candidate(head, base, target)
        report, = [json.loads(call.args[0].split(" ", 1)[1]) for call in messages.call_args_list
                   if call.args and str(call.args[0]).startswith("MOD_CONFLICT ")]
        self.assertEqual(report["file"], self.bundle)
        self.assertIn("trainerRate", report["mod"])
        self.assertIn("rate=7", report["upstream"])
        self.assertIn("rate=5", report["base"])
        replacement = report["mod"].replace(":5", ":7")
        return head, base, target, {report["key"]: replacement}

    def test_only_matching_hunks_and_preserved_hooks_are_accepted(self):
        head, base, target, fixes = self.requested_merge()
        with self.assertRaisesRegex(ValueError, "stale or unrelated"):
            sync.candidate(head, base, target, {**fixes, "a"*64: "other"})
        with self.assertRaisesRegex(ValueError, "trainerRate"):
            sync.candidate(head, base, target, {next(iter(fixes)): "const rate=7;"})
        tree = sync.candidate(head, base, target, fixes)
        self.assertEqual(sync.git("show", tree + ":" + self.bundle), b"const rate=trainerRate()?20:7;start();\n")

    def test_sync_check_is_bound_to_both_revisions_and_cannot_resolve_conflicts(self):
        head, base, target, fixes = self.requested_merge()
        branch = f"mod-repair-{head[:12]}-{target[:12]}-check"
        sync.git("checkout", "-q", "--detach", head)
        request = self.commit({sync.REPAIR: json.dumps(dict(head=head, target=target, fixes={}))})
        env = {**os.environ, "MOD_REPAIR_SHA": request, "GITHUB_REF_NAME": branch}
        with patch.object(sync, "remote", return_value=head):
            with patch.object(sync.os, "environ", env):
                parent, empty = sync.repair_inputs(request, target)
                self.assertEqual((parent, empty), (head, {}))
                with patch("builtins.print") as logs, self.assertRaisesRegex(ValueError, "main-example"):
                    sync.candidate(parent, base, target, empty)
                self.assertTrue(any(str(c.args[0]).startswith("MOD_CONFLICT ") for c in logs.call_args_list))
            for wrong in (branch[:-5] + "1", branch.replace(target[:12], base[:12]), ""):
                with patch.object(sync.os, "environ", {**env, "GITHUB_REF_NAME": wrong}), self.assertRaises(ValueError):
                    sync.repair_inputs(request, target)
            sync.git("checkout", "-q", "--detach", head)
            other = self.commit({sync.REPAIR: json.dumps(dict(head=head, target=target, fixes=fixes))})
            with patch.object(sync.os, "environ", {**env, "MOD_REPAIR_SHA": other}), self.assertRaises(ValueError):
                sync.repair_inputs(other, target)

    def test_repair_must_be_one_manifest_commit_based_on_current_main(self):
        head, base, target, fixes = self.requested_merge()
        sync.git("checkout", "-q", "--detach", head)
        manifest = json.dumps(dict(head=head, target=target, fixes=fixes))
        request = self.commit({sync.REPAIR: manifest})
        with patch.object(sync.os, "environ", {**os.environ, "MOD_REPAIR_SHA": request}), patch.object(sync, "remote", return_value=head):
            self.assertEqual(sync.repair_inputs(request, target), (head, fixes))
            with self.assertRaisesRegex(ValueError, "Stale"):
                sync.repair_inputs(request, base)
            with patch.object(sync, "remote", return_value=base), self.assertRaisesRegex(ValueError, "Stale"):
                sync.repair_inputs(request, target)
        sync.git("checkout", "-q", "--detach", head)
        extra = self.commit({sync.REPAIR: manifest, "other.txt": "must not be accepted"})
        with patch.object(sync.os, "environ", {**os.environ, "MOD_REPAIR_SHA": extra}), self.assertRaisesRegex(ValueError, "Only a new"):
            sync.repair_inputs(extra, target)

    def test_repair_prepare_rebuild_and_publish_without_manifest(self):
        head, base, target, fixes = self.requested_merge()
        sync.git("checkout", "-q", "--detach", head)
        request = self.commit({sync.REPAIR: json.dumps(dict(head=head, target=target, fixes=fixes))})
        root = Path.cwd().resolve()
        upstream, fork = root / "upstream.git", root / "fork.git"
        for remote, revision in [(upstream, target), (fork, head)]:
            sync.git("init", "--bare", "-q", str(remote))
            sync.git("push", "-q", str(remote), revision + ":refs/heads/main")
        with patch.object(sync, "UPSTREAM", upstream.as_uri()), patch.object(sync, "FORK", fork.as_uri()), \
             patch.object(sync.os, "environ", {**os.environ, "MOD_REPAIR_SHA": request}), patch.object(sync, "emit") as output, patch.object(sync, "summary"):
            sync.plan()
            sync.build(target, False)
            tested = output.call_args.args[1]
            self.assertEqual(sync.oid("write-tree"), tested)
            self.assertFalse(Path(sync.REPAIR).exists())
            with patch.object(sync.os, "environ", {**os.environ, "TESTED_TREE": "f"*40}), self.assertRaisesRegex(ValueError, "tested"):
                sync.build(target, True)
            self.assertEqual(sync.remote(fork.as_uri()), head)
            with patch.object(sync.os, "environ", {**os.environ, "TESTED_TREE": tested}):
                sync.build(target, True)
            final = sync.remote(fork.as_uri())
            self.assertEqual(sync.oid("rev-parse", final + "^{tree}"), tested)
            self.assertEqual(sync.oid("rev-parse", final + "^"), head)
            self.assertFalse(sync.git("ls-tree", final, "--", sync.REPAIR))
            self.assertIn(request, sync.git("log", "-1", "--format=%B", final).decode())
            self.assertEqual(sync.git("show", final + ":" + self.bundle), b"const rate=trainerRate()?20:7;start();\n")

    def test_entire_prepare_and_push_to_local_fork(self):
        tip = self.commit({"new.txt": "added", self.bundle: "a();b();c();d();up();\n"})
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
            self.assertEqual(sync.git("show", final + ":" + self.bundle), b"gm();b();c();d();up();\n")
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
