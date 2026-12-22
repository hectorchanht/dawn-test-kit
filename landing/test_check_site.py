"""Self-test for check-site.py: every check PASSES on a good landing and FAILS on a
broken one, in both repo mode and live (HTTP) mode. A check that wrongly passes
would turn the whole fleet's smoke run green while a landing is broken.

Run: python3 -m unittest landing/test_check_site.py   (stdlib only)
"""
import contextlib
import functools
import http.server
import importlib.util
import io
import json
import os
import shutil
import struct
import subprocess
import tempfile
import threading
import unittest
import zlib
from unittest import mock

HERE = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location("check_site", os.path.join(HERE, "check-site.py"))
cs = importlib.util.module_from_spec(spec)
spec.loader.exec_module(cs)

PARA = "Dawn teaches the world honestly, one open lesson at a time. " * 20  # ~1200 chars


def png(w, h):
    def chunk(t, d):
        return struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xFFFFFFFF)
    raw = b"".join(b"\x00" + b"\x00" * w for _ in range(h))
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 0, 0, 0, 0))
            + chunk(b"IDAT", zlib.compress(raw)) + chunk(b"IEND", b""))


def page(base, body_extra="", goal="END GOAL", roadmap="Roadmap", zh="繁中", text=PARA,
         og="og.png", asset="style.css", js_text=False, toggle=None):
    og_meta = '<meta property="og:image" content="%s%s">' % (base, og) if og else ""
    body_text = "" if js_text else text
    if toggle is None:
        toggle = '<button data-lang="en">EN</button><button data-lang="zh">%s</button>' % zh
    js = ('<script>document.getElementById("copy").textContent = %r;</script>' % text) if js_text else ""
    return """<!doctype html><html><head><meta charset="utf-8"><title>T</title>
<link rel="canonical" href="%s">%s<link rel="stylesheet" href="%s"></head><body>
<header><div class="lang-switch">%s</div></header>
<p id="copy">%s</p><h2>%s</h2><p>x</p><h2>%s</h2><p>y</p>%s%s</body></html>""" % (
        base, og_meta, asset, toggle, body_text, goal, roadmap, body_extra, js)


class Site:
    """A fixture landing on disk, optionally served over HTTP on localhost."""

    def __init__(self, **kw):
        self.dir = tempfile.mkdtemp(prefix="checksite-")
        self.kw = kw
        handler = functools.partial(_Quiet, directory=self.dir)
        self.httpd = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
        self.base = "http://127.0.0.1:%d/" % self.httpd.server_address[1]
        og_size = kw.pop("og_size", (1200, 630))
        write_og = kw.pop("write_og", True)
        write_asset = kw.pop("write_asset", True)
        with open(os.path.join(self.dir, "index.html"), "w", encoding="utf-8") as f:
            f.write(page(self.base, **kw))
        if write_og:
            with open(os.path.join(self.dir, "og.png"), "wb") as f:
                f.write(png(*og_size))
        if write_asset:
            with open(os.path.join(self.dir, "style.css"), "w") as f:
                f.write("body{}")
        threading.Thread(target=self.httpd.serve_forever, daemon=True).start()

    def close(self):
        self.httpd.shutdown()
        self.httpd.server_close()
        shutil.rmtree(self.dir, ignore_errors=True)


class _Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


def run(args):
    buf = io.StringIO()
    with contextlib.redirect_stdout(buf):
        code = cs.main(args)
    return code, buf.getvalue()


def failed_checks(out):
    return {line.split()[1] for line in out.splitlines() if line.strip().startswith("FAIL")}


class Base(unittest.TestCase):
    chrome = "none"

    def setUp(self):
        self._env = os.environ.get("CHECK_SITE_CHROME")
        os.environ["CHECK_SITE_CHROME"] = self.chrome

    def tearDown(self):
        if self._env is None:
            os.environ.pop("CHECK_SITE_CHROME", None)
        else:
            os.environ["CHECK_SITE_CHROME"] = self._env

    def both(self, expect_fail, **kw):
        """Assert the same verdict in repo mode and live mode."""
        s = Site(**kw)
        try:
            for mode in (["--repo", s.dir, "--no-live"], ["--live", s.base]):
                code, out = run(mode)
                if expect_fail is None:
                    self.assertEqual(code, 0, "%s should PASS:\n%s" % (mode[0], out))
                    self.assertIn("RESULT: PASS", out)
                else:
                    self.assertNotEqual(code, 0, "%s should FAIL on %s:\n%s" % (mode[0], expect_fail, out))
                    self.assertEqual(failed_checks(out), {expect_fail}, out)
        finally:
            s.close()


class RawRendererTest(Base):
    chrome = "none"

    def test_good_landing_passes(self):
        self.both(None)

    def test_short_text_fails(self):
        self.both("text", text="Too short.")

    def test_missing_end_goal_fails(self):
        self.both("goal", goal="Purpose")

    def test_missing_roadmap_fails(self):
        self.both("roadmap", roadmap="Plans")

    def test_missing_zh_toggle_fails(self):
        self.both("lang", zh="中文")

    def test_single_flip_toggle_with_en_markup_passes(self):
        self.both(None, toggle='<button id="langBtn">繁中</button><span data-en="Hi" data-zh="你好">Hi</span>')

    def test_combined_toggle_passes(self):
        self.both(None, toggle='<button class="langbtn" id="langToggle" type="button">繁中 / EN</button>')

    def test_zh_toggle_without_any_english_fails(self):
        self.both("lang", toggle='<button id="langBtn">繁中</button>')

    def test_zh_word_outside_a_control_fails(self):
        self.both("lang", toggle='<span>繁中</span><span>EN</span>')

    def test_og_wrong_size_fails(self):
        self.both("og", og_size=(800, 600))

    def test_og_missing_file_fails(self):
        self.both("og", write_og=False)

    def test_og_meta_missing_fails(self):
        self.both("og", og=None)

    def test_asset_404_fails(self):
        self.both("assets", write_asset=False)

    def test_zh_markers_count(self):
        self.both(None, goal="最終目標", roadmap="路線圖")

    def test_live_unreachable_exits_nonzero(self):
        code, out = run(["--live", "http://127.0.0.1:9/"])
        self.assertEqual(code, 2, out)

    def test_repo_without_index_exits_nonzero(self):
        d = tempfile.mkdtemp()
        try:
            code, out = run(["--repo", d, "--no-live"])
            self.assertEqual(code, 2, out)
        finally:
            shutil.rmtree(d)

    def test_raw_cannot_see_js_text(self):
        # Without a renderer, JS-injected copy is invisible: the check must FAIL, not guess.
        self.both("text", js_text=True)


class DefaultRepoTest(unittest.TestCase):
    def test_vendored_in_dot_dir_checks_the_parent(self):
        d = tempfile.mkdtemp()
        try:
            os.mkdir(os.path.join(d, ".smoke"))
            dst = os.path.join(d, ".smoke", "check-site.py")
            shutil.copy(os.path.join(HERE, "check-site.py"), dst)
            sp = importlib.util.spec_from_file_location("cs_vendored", dst)
            m = importlib.util.module_from_spec(sp)
            sp.loader.exec_module(m)
            self.assertEqual(os.path.realpath(m.default_repo()), os.path.realpath(d))
        finally:
            shutil.rmtree(d)


class ImageSizeTest(unittest.TestCase):
    def test_png(self):
        self.assertEqual(cs.image_size(png(1200, 630)), (1200, 630))

    def test_jpeg_sof(self):
        jpg = b"\xff\xd8" + b"\xff\xe0\x00\x04ab" + b"\xff\xc0\x00\x11\x08" + struct.pack(">HH", 630, 1200) + b"\x00" * 12
        self.assertEqual(cs.image_size(jpg), (1200, 630))

    def test_garbage(self):
        self.assertIsNone(cs.image_size(b"<html>not an image</html>"))


# Coverage burn 2026-12-21 (kept in this file because ci.yml runs it by path).
# @unittest.expectedFailure = a KNOWN BUG, pinned: the body states the correct
# behaviour and the run goes red the day it is fixed - then drop the decorator.

class WebpSizeTest(unittest.TestCase):
    """og.webp covers: each WebP flavour stores its size differently."""

    @staticmethod
    def riff(kind, payload):
        return b"RIFF\x00\x00\x00\x00WEBP" + kind + struct.pack("<I", len(payload)) + payload

    def test_vp8x(self):
        body = b"\x00" * 4 + (1199).to_bytes(3, "little") + (629).to_bytes(3, "little")
        self.assertEqual(cs.image_size(self.riff(b"VP8X", body)), (1200, 630))

    def test_vp8_lossy_masks_the_scale_bits(self):
        body = b"\x00\x00\x00\x9d\x01\x2a" + struct.pack("<HH", 1200 | 0x4000, 630 | 0x8000)
        self.assertEqual(cs.image_size(self.riff(b"VP8 ", body)), (1200, 630))

    def test_vp8l_lossless(self):
        body = b"\x2f" + (1199 | (629 << 14)).to_bytes(4, "little")
        self.assertEqual(cs.image_size(self.riff(b"VP8L", body)), (1200, 630))


class AssetRefsTest(unittest.TestCase):
    def test_collects_every_kind_once_and_skips_non_assets(self):
        doc = """<link rel="canonical" href="https://x/"><link rel="alternate" href="feed.xml">
          <link rel="icon" href="i.png"><link rel="preload" href="f.woff2"><script src="a.js"></script>
          <img src="a.png" srcset="a.png 1x, b.png 2x"><video poster="p.jpg" src="v.mp4"></video>
          <img src="data:image/png;base64,AA"><img src="{{ hero }}"><!-- <img src="old.png"> -->
          <a href="page.html">x</a>"""
        self.assertCountEqual(cs.asset_refs(doc),
                              ["i.png", "f.woff2", "a.js", "a.png", "b.png", "p.jpg", "v.mp4"])

    @unittest.expectedFailure
    def test_markup_inside_an_inline_script_string_is_not_an_asset(self):
        # BUG: iter_tags strips comments but not <script> bodies, so a JS template
        # string is reported as a broken asset and fails a healthy landing.
        doc = "<script>el.innerHTML = '<img src=\"img/' + n + '.png\">'</script><img src=\"a.png\">"
        self.assertEqual(cs.asset_refs(doc), ["a.png"])

    @unittest.expectedFailure
    def test_srcset_url_containing_commas_is_one_asset(self):
        # BUG: srcset is split on every comma. A comma with no space after it is part
        # of the URL (image CDNs: /w_300,h_200/), so a healthy image is reported as
        # two broken assets.
        doc = '<img srcset="/w_300,h_200/a.png 1x, /w_600,h_400/a.png 2x">'
        self.assertEqual(cs.asset_refs(doc), ["/w_300,h_200/a.png", "/w_600,h_400/a.png"])


class VisibleTextTest(unittest.TestCase):
    """--min-text / goal / roadmap read this: hidden copy must not count."""

    def test_only_what_a_visitor_reads_counts(self):
        doc = """<head><title>END GOAL</title></head><!-- Roadmap --><body>
          <style>.a{}</style><script>var x = "Roadmap"</script><noscript>no js</noscript>
          <template>tpl</template><svg><text>pic</text></svg>
          <p>Fish &amp;   <b>chips</b></p></body>"""
        self.assertEqual(cs.visible_text(doc), "Fish & chips")


class RepoMappingTest(Base):
    """check_repo maps URLs to files: a wrong mapping hides or invents breakage."""

    def setUp(self):
        super().setUp()
        self.d = tempfile.mkdtemp()

    def tearDown(self):
        shutil.rmtree(self.d)
        super().tearDown()

    def build(self, sub="", **kw):
        root = os.path.join(self.d, sub)
        os.makedirs(root, exist_ok=True)
        with open(os.path.join(root, "index.html"), "w", encoding="utf-8") as f:
            f.write(page("https://x.example/", **kw))
        with open(os.path.join(root, "og.png"), "wb") as f:
            f.write(png(1200, 630))
        with open(os.path.join(root, "my style.css"), "w") as f:
            f.write("body{}")

    def check(self):
        return run(["--repo", self.d, "--no-live"])

    def test_same_host_absolute_quoted_and_query_refs_resolve(self):
        self.build(asset="https://x.example/my%20style.css?v=2")
        code, out = self.check()
        self.assertEqual(code, 0, out)

    def test_same_host_absolute_missing_file_fails(self):
        self.build(asset="https://x.example/nope.css")
        self.assertEqual(failed_checks(self.check()[1]), {"assets"})

    def test_other_host_assets_are_out_of_scope(self):
        self.build(asset="https://cdn.example/lib.css")
        self.assertEqual(self.check()[0], 0)

    def test_og_image_on_another_host_fails(self):
        self.build(asset="my%20style.css", og="og.png")
        index = os.path.join(self.d, "index.html")
        with open(index, encoding="utf-8") as f:
            doc = f.read()
        with open(index, "w", encoding="utf-8") as f:
            f.write(doc.replace("https://x.example/og.png", "https://other.example/og.png"))
        code, out = self.check()
        self.assertEqual(code, 1)
        self.assertEqual(failed_checks(out), {"og"})
        self.assertIn("not on this site's host", out)

    def test_site_subdirectory_is_the_root(self):
        self.build(sub="site", asset="my%20style.css")
        code, out = self.check()
        self.assertEqual(code, 0, out)
        self.assertIn(os.path.join("site", "index.html"), out)

    def test_canonical_falls_back_to_og_url(self):
        self.assertEqual(cs.canonical('<meta property="og:url" content="https://y.example/">'), "https://y.example/")
        self.assertIsNone(cs.canonical("<title>x</title>"))


class CliTest(Base):
    def test_repo_run_also_checks_its_canonical_live_url(self):
        s = Site()
        try:
            code, out = run(["--repo", s.dir, "--json"])
            rep = json.loads(out)
            self.assertEqual(code, 0, out)
            self.assertEqual([t["target"] for t in rep["targets"]],
                             ["repo:" + os.path.abspath(s.dir), "live:" + s.base])
            self.assertTrue(rep["pass"])
            self.assertEqual(rep["renderer"], "raw")
        finally:
            s.close()

    def test_healthy_repo_with_dead_live_site_fails(self):
        s = Site()
        try:
            code, out = run(["--repo", s.dir, "--live", "http://127.0.0.1:9/", "--json"])
            rep = json.loads(out)
            self.assertEqual(code, 2)
            self.assertFalse(rep["pass"])
            self.assertEqual(rep["targets"][1]["checks"][0]["check"], "load")
        finally:
            s.close()

    def test_nothing_to_check_exits_2(self):
        with contextlib.redirect_stderr(io.StringIO()):
            self.assertEqual(run(["--live", "http://127.0.0.1:9/", "--no-live"])[0], 2)


fspec = importlib.util.spec_from_file_location("fleet", os.path.join(HERE, "fleet.py"))
fleet = importlib.util.module_from_spec(fspec)
fspec.loader.exec_module(fleet)


class FleetTest(unittest.TestCase):
    """fleet.py is the fleet-wide verdict: one broken landing must turn it red."""

    def setUp(self):
        self.d = tempfile.mkdtemp()

    def tearDown(self):
        shutil.rmtree(self.d)

    def repo(self, name, script=None):
        """A checkout whose vendored .smoke/check-site.py is `script`."""
        path = os.path.join(self.d, name)
        os.makedirs(os.path.join(path, ".smoke"))
        if script is not None:
            with open(os.path.join(path, ".smoke", "check-site.py"), "w", encoding="utf-8") as f:
                f.write(script)
        return path

    def reporter(self, name, ok, detail="d"):
        rep = {"pass": ok, "targets": [
            {"target": "repo:/x", "checks": [{"check": "og", "pass": ok, "detail": detail}]},
            {"target": "live:https://x/", "checks": [{"check": "og", "pass": True, "detail": "d"}]}]}
        return self.repo(name, "import json, sys\nprint(json.dumps(%r))\nsys.exit(%d)\n" % (rep, 0 if ok else 1))

    def main(self, *argv):
        buf, old = io.StringIO(), fleet.sys.argv
        fleet.sys.argv = ["fleet.py"] + list(argv)
        try:
            with contextlib.redirect_stdout(buf):
                return fleet.main(), buf.getvalue()
        finally:
            fleet.sys.argv = old

    def test_all_pass_exits_0(self):
        code, out = self.main(self.reporter("a", True), self.reporter("b", True))
        self.assertEqual(code, 0)
        self.assertIn("**2/2 PASS**", out)

    def test_one_failure_exits_1_and_is_named(self):
        code, out = self.main(self.reporter("a", True), self.reporter("b", False, "og.png -> 404"))
        self.assertEqual(code, 1)
        self.assertIn("**1/2 PASS**", out)
        row = next(line for line in out.splitlines() if line.startswith("| b "))
        self.assertIn("| FAIL |", row)
        self.assertIn("❌✅", row)  # repo cell, then live cell
        self.assertIn("repo:og og.png -> 404", row)

    def test_crashing_checker_is_a_failure_not_a_skip(self):
        code, out = self.main(self.repo("boom", "raise SystemExit('kaput')\n"))
        self.assertEqual(code, 1)
        self.assertIn("kaput", out)
        self.assertIn("**0/1 PASS**", out)

    def test_without_a_vendored_copy_the_canonical_script_runs(self):
        rep = fleet.run_one(self.repo("bare"))  # no index.html, so the canonical check refuses it
        self.assertFalse(rep["pass"])
        self.assertEqual(rep["exit"], 2)
        self.assertEqual(rep["repo"], "bare")
        self.assertIn("no index.html", rep["targets"][0]["checks"][0]["detail"])

    def test_json_and_md_outputs_are_written(self):
        j, m = os.path.join(self.d, "o.json"), os.path.join(self.d, "o.md")
        self.main(self.reporter("a", True), "--json", j, "--md", m)
        with open(j, encoding="utf-8") as f:
            self.assertEqual([(r["repo"], r["exit"]) for r in json.load(f)], [("a", 0)])
        with open(m, encoding="utf-8") as f:
            self.assertIn("**1/1 PASS**", f.read())

    @unittest.expectedFailure
    def test_one_hung_landing_does_not_lose_the_whole_report(self):
        # BUG: run_one lets subprocess.TimeoutExpired escape, so a single landing over
        # the 300s limit aborts the run: no table, no --json / --md, for any repo.
        hung, fine = self.repo("hung", ""), self.reporter("fine", True)
        real = fleet.subprocess.run

        def fake(cmd, **kw):
            if hung in cmd:
                raise subprocess.TimeoutExpired(cmd, kw.get("timeout"))
            return real(cmd, **kw)

        with mock.patch.object(fleet.subprocess, "run", fake):
            code, out = self.main(hung, fine)
        self.assertEqual(code, 1)
        self.assertIn("**1/2 PASS**", out)


CHROME = cs.find_chrome() if os.environ.get("CHECK_SITE_CHROME", "") != "none" else None


@unittest.skipUnless(CHROME, "no headless Chrome found")
class ChromeRendererTest(Base):
    chrome = CHROME or "none"

    def test_good_landing_passes(self):
        self.both(None)

    def test_js_injected_text_counts(self):
        self.both(None, js_text=True)

    def test_short_text_fails(self):
        self.both("text", text="Too short.")


class UnreachableTest(unittest.TestCase):
    """Coverage gap pass 2026-12-22: status 0 (DNS, TLS, timeout) is broken, not skipped."""

    def test_unreachable_asset_and_og_image_fail(self):
        down = lambda ref: (0, b"")
        name, ok, detail = cs.assets_check(["https://cdn.example/x.js"], down)
        self.assertFalse(ok)
        self.assertIn("https://cdn.example/x.js -> unreachable", detail)
        self.assertFalse(cs.og_check("https://cdn.example/og.png", down)[1])


class SmokeWorkflowTest(unittest.TestCase):
    """landing/smoke.yml, run in a repo vendored the way the README says."""

    def smoke(self, **kw):
        with open(os.path.join(HERE, "smoke.yml"), encoding="utf-8") as f:
            text = f.read()
        script = text.split("name: check-site (repo tree + live)\n        run: ", 1)[1].splitlines()[0]
        s = Site(**kw)
        try:
            os.mkdir(os.path.join(s.dir, ".smoke"))
            shutil.copy(os.path.join(HERE, "check-site.py"), os.path.join(s.dir, ".smoke"))
            p = subprocess.run(["bash", "-e", "-c", script], cwd=s.dir, capture_output=True, text=True,
                               timeout=120, env=dict(os.environ, CHECK_SITE_CHROME="none"))
            return p.returncode, p.stdout + p.stderr
        finally:
            s.close()

    def test_checks_the_repo_tree_and_its_live_site(self):
        code, out = self.smoke()
        self.assertEqual(code, 0, out)
        self.assertIn("repo:", out)
        self.assertIn("live:http://127.0.0.1", out)

    def test_a_broken_landing_turns_the_job_red(self):
        code, out = self.smoke(goal="Aim")
        self.assertEqual(code, 1, out)
        self.assertEqual(failed_checks(out), {"goal"})

    def test_runs_on_push_and_daily(self):
        with open(os.path.join(HERE, "smoke.yml"), encoding="utf-8") as f:
            text = f.read()
        self.assertRegex(text, r"(?m)^  push:")
        self.assertRegex(text, r"- cron: '\d+ \d+ \* \* \*'")


if __name__ == "__main__":
    unittest.main()
