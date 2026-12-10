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
import os
import shutil
import struct
import tempfile
import threading
import unittest
import zlib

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


if __name__ == "__main__":
    unittest.main()
