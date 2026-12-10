"""Seam tests for deploy_gate.py - run: python3 -m unittest discover -s deploy-gate

Each test pins one rule of the never-ship list or the Reconcile Law. If the
gate stops catching a class of leak, a test here goes red.
"""
import functools
import http.server
import io
import json
import os
import subprocess
import sys
import tempfile
import threading
import unittest
from contextlib import redirect_stdout, redirect_stderr

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import deploy_gate  # noqa: E402


def write(root, rel, data="x"):
    path = os.path.join(root, rel)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as fh:
        fh.write(data)


def gate(*argv):
    out, err = io.StringIO(), io.StringIO()
    with redirect_stdout(out), redirect_stderr(err):
        code = deploy_gate.run(list(argv))
    return code, out.getvalue() + err.getvalue()


def gate_json(*argv):
    out = io.StringIO()
    with redirect_stdout(out), redirect_stderr(io.StringIO()):
        code = deploy_gate.run(list(argv) + ["--json"])
    return code, json.loads(out.getvalue())


class Tmp(unittest.TestCase):
    def setUp(self):
        self._td = tempfile.TemporaryDirectory()
        self.root = self._td.name
        self.set = os.path.join(self.root, "set")
        os.makedirs(self.set)

    def tearDown(self):
        self._td.cleanup()


class NeverShip(Tmp):
    def test_clean_set_passes(self):
        write(self.set, "index.html", "<!doctype html>")
        write(self.set, "assets/app.css", "body{}")
        code, out = gate(self.set)
        self.assertEqual(code, 0, out)
        self.assertIn("PASS", out)

    def test_poisoned_set_fails_all_three_categories(self):
        write(self.set, "index.html")
        write(self.set, ".git/HEAD", "ref: refs/heads/main")
        write(self.set, "ROADMAP.md", "# secret plan")
        write(self.set, "server.key", "-----BEGIN")
        code, rep = gate_json(self.set)
        self.assertEqual(code, 1)
        self.assertEqual(rep["failures"]["dotfiles"], [".git/HEAD"])
        self.assertEqual(rep["failures"]["markdown"], ["ROADMAP.md"])
        self.assertEqual(rep["failures"]["secrets"], ["server.key"])

    def test_nested_dot_dirs_and_files_fail(self):
        for p in (".github/workflows/test.yml", "a/.codegraph/db", "b/.gitignore", ".env.production"):
            write(self.set, p)
        code, rep = gate_json(self.set)
        self.assertEqual(code, 1)
        self.assertEqual(len(rep["failures"]["dotfiles"]), 4)
        self.assertIn(".env.production", rep["failures"]["secrets"])

    def test_secret_name_patterns(self):
        for p in ("cert.pem", "x/Credentials.json", "my_SECRET.txt", "id_ed25519", "bundle.p12"):
            write(self.set, p)
        code, rep = gate_json(self.set)
        self.assertEqual(code, 1)
        self.assertEqual(len(rep["failures"]["secrets"]), 5)

    def test_md_is_internal_by_default_and_allowlist_is_exact(self):
        write(self.set, "changelog.md")
        write(self.set, "docs/notes.md")
        write(self.set, "README.MD")
        code, rep = gate_json(self.set, "--allow-md", "changelog.md")
        self.assertEqual(code, 1)
        self.assertEqual(sorted(rep["failures"]["markdown"]), ["README.MD", "docs/notes.md"])
        # a root-only allow entry does not whitelist the same name in a subdir
        write(self.set, "deep/changelog.md")
        code, rep = gate_json(self.set, "--allow-md", "changelog.md", "--allow-md", "docs/*.md",
                              "--allow-md", "README.MD")
        self.assertEqual(code, 1)
        self.assertEqual(rep["failures"]["markdown"], ["deep/changelog.md"])

    def test_config_file_allowlist(self):
        write(self.set, "changelog.md")
        cfg = os.path.join(self.root, "cfg.json")
        write(self.root, "cfg.json", json.dumps({"allow_md": ["changelog.md"]}))
        self.assertEqual(gate(self.set, "--config", cfg)[0], 0)

    def test_usage_errors_exit_2(self):
        self.assertEqual(gate()[0], 2)
        self.assertEqual(gate(os.path.join(self.root, "missing"))[0], 2)
        write(self.root, "bad.json", "[1]")
        self.assertEqual(gate(self.set, "--config", os.path.join(self.root, "bad.json"))[0], 2)


class Reconcile(Tmp):
    def setUp(self):
        super().setUp()
        write(self.set, "same.html", "same")
        write(self.set, "changed.html", "v2")
        write(self.set, "new.html", "new")
        self.live = {"same.html": deploy_gate.sha256(os.path.join(self.set, "same.html")),
                     "changed.html": "0" * 64, "gone.html": "1" * 64}
        self.mf = os.path.join(self.root, "live.json")
        write(self.root, "live.json", json.dumps(self.live))

    def test_unacked_drift_fails_with_each_category(self):
        code, rep = gate_json(self.set, "--live-manifest", self.mf)
        self.assertEqual(code, 1)
        self.assertEqual(rep["failures"]["unacked_new"], ["new.html"])
        self.assertEqual(rep["failures"]["unacked_changed"], ["changed.html"])
        self.assertEqual(rep["failures"]["unacked_removed"], ["gone.html"])
        self.assertNotIn("same.html", json.dumps(rep["reconcile"]))

    def test_acked_drift_passes(self):
        code, out = gate(self.set, "--live-manifest", self.mf, "--ack-new", "new.html",
                         "--ack-new", "changed.html", "--ack-new", "gone.html")
        self.assertEqual(code, 0, out)

    def test_report_mode_lists_but_does_not_fail(self):
        code, rep = gate_json(self.set, "--live-manifest", self.mf, "--reconcile", "report")
        self.assertEqual(code, 0)
        self.assertEqual(rep["reconcile"]["new"], ["new.html"])

    def test_report_mode_never_waives_privacy(self):
        write(self.set, "NOTES.md")
        code, _ = gate_json(self.set, "--live-manifest", self.mf, "--reconcile", "report")
        self.assertEqual(code, 1)

    def test_emit_then_consume_round_trip(self):
        out = os.path.join(self.root, "base.json")
        self.assertEqual(gate(self.set, "--emit-manifest", out)[0], 0)
        self.assertEqual(gate(self.set, "--live-manifest", out)[0], 0)

    def test_live_base_fetches_live_bytes(self):
        live_dir = os.path.join(self.root, "live")
        write(live_dir, "same.html", "same")
        write(live_dir, "changed.html", "v1")
        handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=live_dir)
        handler.log_message = lambda *a, **k: None
        srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
        threading.Thread(target=srv.serve_forever, daemon=True).start()
        try:
            base = f"http://127.0.0.1:{srv.server_port}/"
            code, rep = gate_json(self.set, "--live-base", base)
            self.assertEqual(code, 1)
            self.assertEqual(rep["reconcile"], {"new": ["new.html"], "changed": ["changed.html"], "removed": []})
            code, _ = gate_json(self.set, "--live-base", base, "--ack-new", "*.html")
            self.assertEqual(code, 0)
        finally:
            srv.shutdown()

    def test_unreachable_live_fails_closed(self):
        code, _ = gate(self.set, "--live-base", "http://127.0.0.1:9/")
        self.assertEqual(code, 1)


class Stage(Tmp):
    def setUp(self):
        super().setUp()
        os.rmdir(self.set)
        self.src = os.path.join(self.root, "repo")
        for p, d in (("index.html", "<html>"), ("README.md", "# r"), ("changelog.md", "c"),
                     (".github/workflows/t.yml", "y"), ("test.js", "t"), ("img/a.png", "p")):
            write(self.src, p, d)
        write(self.src, "untracked.html", "not in git")
        subprocess.run(["git", "init", "-q", self.src], check=True)
        subprocess.run(["git", "-C", self.src, "add", "--", "index.html", "README.md", "changelog.md",
                        ".github", "test.js", "img"], check=True)
        write(self.src, ".deploy-gate.json", json.dumps({"allow_md": ["changelog.md"], "exclude": ["test.js"]}))
        subprocess.run(["git", "-C", self.src, "add", ".deploy-gate.json"], check=True)

    def test_stage_copies_only_shippable_tracked_files(self):
        code, rep = gate_json("--stage", self.src, self.set)
        self.assertEqual(code, 0, rep)
        self.assertEqual(deploy_gate.walk(self.set), ["changelog.md", "img/a.png", "index.html"])
        self.assertIn("README.md", rep["stage"]["skipped"])
        self.assertIn("test.js", rep["stage"]["skipped"])

    def test_stage_still_fails_on_tracked_secret(self):
        write(self.src, "deploy.key", "k")
        subprocess.run(["git", "-C", self.src, "add", "deploy.key"], check=True)
        code, rep = gate_json("--stage", self.src, self.set)
        self.assertEqual(code, 1)
        self.assertEqual(rep["failures"]["secrets"], ["deploy.key"])

    def test_stage_refuses_non_empty_target(self):
        write(self.set, "old.html")
        self.assertEqual(gate("--stage", self.src, self.set)[0], 2)


class Cli(unittest.TestCase):
    def test_script_entrypoint_and_help(self):
        here = os.path.dirname(os.path.abspath(__file__))
        r = subprocess.run([sys.executable, os.path.join(here, "deploy_gate.py"), "--help"],
                           capture_output=True, text=True)
        self.assertEqual(r.returncode, 0)
        self.assertIn("nothing ships without a PASS", r.stdout)


if __name__ == "__main__":
    unittest.main()


class LiveProbe(unittest.TestCase):
    def test_html_fallback_is_not_a_leak_but_real_files_are(self):
        import live_probe
        self.assertFalse(live_probe.is_leak(200, "text/html; charset=utf-8", b"anything"))
        self.assertFalse(live_probe.is_leak(200, "application/octet-stream", b"  <!DOCTYPE html>"))
        self.assertFalse(live_probe.is_leak(404, "text/markdown", b"# x"))
        self.assertTrue(live_probe.is_leak(200, "text/markdown", b"# OpenLaw"))
        self.assertTrue(live_probe.is_leak(200, "", b"ref: refs/heads/main"))

    def test_probe_flags_served_repo_files_against_a_local_site(self):
        import live_probe
        with tempfile.TemporaryDirectory() as site:
            write(site, "index.html", "<!doctype html>")
            write(site, "README.md", "# leaked")
            write(site, ".git/HEAD", "ref: refs/heads/main")
            handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=site)
            handler.log_message = lambda *a, **k: None
            srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
            threading.Thread(target=srv.serve_forever, daemon=True).start()
            try:
                r = live_probe.probe(f"http://127.0.0.1:{srv.server_port}/")
            finally:
                srv.shutdown()
        self.assertEqual(r["leaks"], [".git/HEAD", "README.md"])
        self.assertEqual(r["severe"], [".git/HEAD"])

    def test_products_list_origins_deduped(self):
        import live_probe
        with tempfile.TemporaryDirectory() as d:
            write(d, "p.json", json.dumps([{"url": "https://a.dawnstudio.app/play/"},
                                           {"url": "https://a.dawnstudio.app/"}, {"url": "x"}]))
            self.assertEqual(live_probe.load_products(os.path.join(d, "p.json")),
                             ["https://a.dawnstudio.app/"])


class WellKnown(Tmp):
    def test_well_known_fails_unless_listed(self):
        write(self.set, ".well-known/assetlinks.json", "[]")
        self.assertEqual(gate(self.set)[0], 1)
        self.assertEqual(gate(self.set, "--allow-dot", ".well-known/assetlinks.json")[0], 0)

    def test_allow_dot_outside_well_known_is_refused(self):
        write(self.set, ".git/HEAD")
        for bad in (".git/HEAD", ".well-known/.env", "x/.well-known/a", ".well-known/../.git/HEAD"):
            self.assertEqual(gate(self.set, "--allow-dot", bad)[0], 2, bad)

    def test_allowed_well_known_still_fails_secret_and_md_rules(self):
        write(self.set, ".well-known/credentials.json")
        write(self.set, ".well-known/notes.md")
        code, rep = gate_json(self.set, "--allow-dot", ".well-known/*")
        self.assertEqual(code, 1)
        self.assertEqual(rep["failures"]["secrets"], [".well-known/credentials.json"])
        self.assertEqual(rep["failures"]["markdown"], [".well-known/notes.md"])

    def test_glob_cannot_wave_through_nested_dotfile(self):
        write(self.set, ".well-known/sub/.hidden")
        code, rep = gate_json(self.set, "--allow-dot", ".well-known/*")
        self.assertEqual(code, 1)
        self.assertEqual(rep["failures"]["dotfiles"], [".well-known/sub/.hidden"])
