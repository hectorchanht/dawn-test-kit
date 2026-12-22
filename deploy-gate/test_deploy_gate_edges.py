"""Coverage burn 2026-12-21: paths of deploy_gate.py / live_probe.py that
test_deploy_gate.py never reaches. Stdlib only, no network beyond localhost.

Run: python3 -m unittest discover -s deploy-gate

@unittest.expectedFailure = a KNOWN BUG, pinned. The body states the correct
behaviour; the day the bug is fixed the run goes red ("unexpected success") -
then drop the decorator.
"""
import contextlib
import http.server
import io
import json
import os
import subprocess
import tempfile
import threading
import unittest
from unittest import mock

import test_deploy_gate as base  # puts deploy-gate/ on sys.path; module import so its cases are not re-collected
import deploy_gate
import live_probe

write, gate, gate_json = base.write, base.gate, base.gate_json


@contextlib.contextmanager
def serve(responses, default=(404, "text/plain", b"")):
    """Local HTTP server: {path: (status, content_type, body)}. Yields (base, seen_paths)."""
    seen = []

    class Handler(http.server.BaseHTTPRequestHandler):
        def do_GET(self):
            seen.append(self.path)
            status, ctype, body = responses.get(self.path, default)
            self.send_response(status)
            self.send_header("content-type", ctype)
            self.send_header("content-length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, *a):
            pass

    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    try:
        yield f"http://127.0.0.1:{srv.server_port}/", seen
    finally:
        srv.shutdown()
        srv.server_close()


class GateUsage(base.Tmp):
    def test_conflicting_arguments_exit_2(self):
        write(self.root, "m.json", "{}")
        mf = os.path.join(self.root, "m.json")
        self.assertEqual(gate(self.set, "--stage", self.set, self.set)[0], 2)
        self.assertEqual(gate(self.set, "--live-manifest", mf, "--live-base", "http://127.0.0.1:9/")[0], 2)

    def test_malformed_config_exits_2_instead_of_gating_with_defaults(self):
        for i, body in enumerate(("{not json", '{"allow_md": "changelog.md"}', '{"exclude": {}}',
                                  '{"allow_dot": [".git/HEAD"]}')):
            write(self.root, f"c{i}.json", body)
            code, out = gate(self.set, "--config", os.path.join(self.root, f"c{i}.json"))
            self.assertEqual(code, 2, body)
            self.assertIn("bad config", out)

    def test_stage_source_must_be_a_directory(self):
        code, out = gate("--stage", os.path.join(self.root, "nope"), os.path.join(self.root, "out"))
        self.assertEqual(code, 2)
        self.assertIn("not a directory", out)

    def test_text_report_names_each_leak_and_truncates_long_lists(self):
        for i in range(53):
            write(self.set, f"n{i:02}.md")
        code, out = gate(self.set)
        self.assertEqual(code, 1)
        self.assertIn("FAIL markdown: 53", out)
        self.assertIn("n00.md", out)
        self.assertIn("... 3 more", out)
        self.assertIn("deploy_gate: FAIL", out)

    @unittest.expectedFailure
    def test_documented_default_config_inside_the_set_is_usable(self):
        # BUG: the docstring's default is <set_dir>/.deploy-gate.json, but the gate
        # then fails that very file as a dotfile, so `check` can never pass with it.
        write(self.set, "changelog.md")
        write(self.set, ".deploy-gate.json", json.dumps({"allow_md": ["changelog.md"]}))
        self.assertEqual(gate(self.set)[0], 0)


class LiveBase(base.Tmp):
    def test_live_5xx_fails_closed_even_in_report_mode(self):
        write(self.set, "index.html")
        with serve({}, default=(503, "text/plain", b"")) as (url, _):
            code, out = gate(self.set, "--live-base", url, "--reconcile", "report")
        self.assertEqual(code, 1)
        self.assertIn("unreachable", out)

    def test_410_is_new_and_paths_are_url_quoted(self):
        write(self.set, "gone.html")
        write(self.set, "a b#1.html", "same")
        with serve({"/gone.html": (410, "text/plain", b""),
                    "/a%20b%231.html": (200, "text/html", b"same")}) as (url, seen):
            code, rep = gate_json(self.set, "--live-base", url)
        self.assertEqual(code, 1)
        self.assertEqual(rep["reconcile"], {"new": ["gone.html"], "changed": [], "removed": []})
        self.assertIn("/a%20b%231.html", seen)


class StageSources(base.Tmp):
    def setUp(self):
        super().setUp()
        self.src = os.path.join(self.root, "src")
        self.out = os.path.join(self.root, "out")
        write(self.src, "index.html")

    def test_non_git_source_stages_every_file_but_still_skips_never_ship(self):
        for p in (".env", "README.md", "js/app.js"):
            write(self.src, p)
        code, rep = gate_json("--stage", self.src, self.out)
        self.assertEqual(code, 0, rep)
        self.assertEqual(deploy_gate.walk(self.out), ["index.html", "js/app.js"])
        self.assertEqual(rep["stage"]["skipped"], [".env", "README.md"])

    def test_gitignored_build_dir_falls_back_to_all_files(self):
        # deploy-gate.yml `build:` + `src: dist` - nothing under src is tracked.
        repo = os.path.join(self.root, "repo")
        write(repo, ".gitignore", "dist/\n")
        write(repo, "dist/index.html")
        write(repo, "dist/assets/a.js")
        subprocess.run(["git", "init", "-q", repo], check=True)
        subprocess.run(["git", "-C", repo, "add", ".gitignore"], check=True)
        code, rep = gate_json("--stage", os.path.join(repo, "dist"), self.out)
        self.assertEqual(code, 0, rep)
        self.assertEqual(deploy_gate.walk(self.out), ["assets/a.js", "index.html"])

    def test_stage_ships_a_listed_well_known_file(self):
        write(self.src, ".well-known/assetlinks.json", "[]")
        write(self.src, ".well-known/other.json", "[]")
        code, rep = gate_json("--stage", self.src, self.out, "--allow-dot", ".well-known/assetlinks.json")
        self.assertEqual(code, 0, rep)
        self.assertEqual(deploy_gate.walk(self.out), [".well-known/assetlinks.json", "index.html"])


class Symlinks(base.Tmp):
    @unittest.expectedFailure
    def test_symlinked_directory_in_the_set_is_inspected(self):
        # BUG: walk() uses os.walk(followlinks=False) and never reports symlinked
        # directories, so everything behind one is invisible and the set PASSes.
        write(self.set, "index.html")
        write(self.root, "outside/.env", "KEY=1")
        os.symlink(os.path.join(self.root, "outside"), os.path.join(self.set, "assets"))
        self.assertEqual(gate(self.set)[0], 1)

    @unittest.expectedFailure
    def test_stage_never_ships_an_internal_file_through_a_symlink(self):
        # BUG: stage() checks the link's name but copies the target's bytes, so
        # config.txt -> .env ships the secret under a clean name.
        src, out = os.path.join(self.root, "src"), os.path.join(self.root, "out")
        write(src, "index.html")
        write(src, ".env", "KEY=supersecret")
        os.symlink(".env", os.path.join(src, "config.txt"))
        code, _ = gate("--stage", src, out)
        self.assertEqual(deploy_gate.walk(src), [".env", "config.txt", "index.html"])  # guard: fixture is as described
        shipped = b""
        for f in deploy_gate.walk(out):
            with open(os.path.join(out, f), "rb") as fh:
                shipped += fh.read()
        self.assertFalse(code == 0 and b"supersecret" in shipped)


class ProbeMain(unittest.TestCase):
    """live_probe.main decides whether fleet-leak-probe.yml goes red."""

    def run_main(self, origins, *flags):
        # load_products only admits https origins, so the local http one is injected.
        orig = live_probe.load_products
        live_probe.load_products = lambda src: origins
        out = io.StringIO()
        try:
            with contextlib.redirect_stdout(out):
                code = live_probe.main(list(flags))
        finally:
            live_probe.load_products = orig
        return code, out.getvalue()

    def test_clean_site_exits_0(self):
        # an SPA answering every path with 200 + HTML is clean, not a leak
        with serve({}, default=(200, "text/html", b"<!doctype html>")) as (url, seen):
            code, out = self.run_main([url])
        self.assertEqual(code, 0, out)
        self.assertEqual(len(seen), len(live_probe.PATHS))
        self.assertIn("1 properties, 0 serve never-ship files (0 severe), 0 unreachable", out)

    def test_any_leak_exits_1_and_severity_is_tagged(self):
        with serve({"/README.md": (200, "text/markdown", b"# x")}) as (mild, _), \
                serve({"/.env": (200, "text/plain", b"K=1")}) as (severe, _):
            code, out = self.run_main([mild, severe])
        self.assertEqual(code, 1)
        self.assertIn(f"LEAK   {mild} README.md", out)
        self.assertIn(f"SEVERE {severe} .env", out)
        self.assertIn("2 serve never-ship files (1 severe)", out)

    def test_json_report_lists_leaking_and_unreachable(self):
        with serve({"/.git/HEAD": (200, "", b"ref: refs/heads/main")}) as (url, _):
            code, out = self.run_main([url, "http://127.0.0.1:9/"], "--json")
        rep = json.loads(out)
        self.assertEqual(code, 1)
        self.assertEqual(rep["properties"], 2)
        self.assertEqual([r["leaks"] for r in rep["leaking"]], [[".git/HEAD"]])
        self.assertEqual([r["origin"] for r in rep["unreachable"]], ["http://127.0.0.1:9/"])

    @unittest.expectedFailure
    def test_probe_that_reached_nothing_is_not_green(self):
        # BUG: unreachable properties never affect the exit code, so a run in which
        # every site was unreachable (runner DNS/egress down) reports success.
        self.assertNotEqual(self.run_main(["http://127.0.0.1:9/"])[0], 0)

    @unittest.expectedFailure
    def test_empty_product_list_is_not_green(self):
        # BUG: products.json changing shape / going empty disarms the probe silently.
        self.assertNotEqual(self.run_main([])[0], 0)

    @unittest.expectedFailure
    def test_one_dropped_connection_does_not_hide_a_later_leak(self):
        # BUG: probe() stops at the first network error, so one blip on .git/HEAD
        # leaves the other 15 paths unasked: a served .env is reported as merely
        # "unreachable", which exits 0.
        real = live_probe.urllib.request.urlopen

        def flaky(req, timeout=None):
            if req.full_url.endswith("/.git/HEAD"):
                raise ConnectionResetError("blip")
            return real(req, timeout=timeout)

        with serve({"/.env": (200, "text/plain", b"K=1")}) as (url, _), \
                mock.patch.object(live_probe.urllib.request, "urlopen", flaky):
            self.assertEqual(live_probe.probe(url)["leaks"], [".env"])

    def test_products_object_shape_skips_unusable_entries(self):
        with tempfile.TemporaryDirectory() as d:
            write(d, "p.json", json.dumps({"products": [
                None, {}, {"url": "http://plain.example/"}, {"url": "https://b.example/x?y=1"}]}))
            self.assertEqual(live_probe.load_products(os.path.join(d, "p.json")), ["https://b.example/"])

    def test_products_are_read_over_http(self):
        body = json.dumps([{"url": "https://a.example/app"}]).encode()
        with serve({"/products.json": (200, "application/json", body)}) as (url, _):
            self.assertEqual(live_probe.load_products(url + "products.json"), ["https://a.example/"])


class ProbeRules(unittest.TestCase):
    """Coverage gap pass 2026-12-22: the probe's own never-ship list."""

    SEVERE = (".git/HEAD", ".git/config", ".env", ".env.production", ".dev.vars", ".planning/STATE.md",
              ".planning/ROADMAP.md", "CLAUDE.md", "AGENTS.md", ".codegraph/codegraph.db")
    PLAIN = ("DECISIONS.md", "README.md", ".gitignore", ".github/workflows/test.yml",
             ".github/workflows/deploy.yml", ".github/dawn-gate/check.py")

    def test_every_never_ship_path_is_asked_for_and_ranked(self):
        body = (200, "text/plain", b"internal")
        with serve({}, default=body) as (url, seen):
            r = live_probe.probe(url)
        self.assertEqual(sorted(seen), sorted("/" + p for p in self.SEVERE + self.PLAIN))
        self.assertEqual(sorted(r["severe"]), sorted(self.SEVERE))
        self.assertEqual(sorted(r["leaks"]), sorted(self.SEVERE + self.PLAIN))

    def test_an_html_fallback_with_a_wrong_content_type_is_not_a_leak(self):
        for head in (b"<!DOCTYPE html>", b"  \n<html lang=en>"):
            self.assertFalse(live_probe.is_leak(200, "text/plain", head), head)


class GateRules(base.Tmp):
    def test_every_private_key_name_fails(self):
        for name in ("id_rsa", "id_ed25519", "id_ecdsa", "id_ecdsa.bak"):
            self.assertTrue(deploy_gate.is_secret("keys/" + name), name)

    def test_a_leading_slash_in_a_pattern_means_the_set_root(self):
        write(self.set, "changelog.md")
        self.assertEqual(gate(self.set, "--allow-md", "/changelog.md")[0], 0)
        write(self.set, "docs/changelog.md")
        self.assertEqual(gate(self.set, "--allow-md", "/changelog.md")[0], 1)


if __name__ == "__main__":
    unittest.main()
