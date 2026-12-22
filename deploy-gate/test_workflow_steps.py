"""Coverage burn 5 (2026-12-21): the shell INSIDE deploy-gate.yml.

test_deploy_gate*.py prove deploy_gate.py's exit codes. Consumers never call that
script, they call the reusable workflow - so what blocks a deploy is the exit code
of the workflow's `run:` step. These tests take the real step text out of the YAML
and run it the way a Linux runner does when no `shell:` is set: `bash -e {0}`
(no pipefail; that is only added by an explicit `shell: bash`).
https://docs.github.com/actions/reference/workflows-and-actions/workflow-syntax

Run: python3 -m unittest discover -s deploy-gate

@unittest.expectedFailure = a KNOWN BUG, pinned. The body states the correct
behaviour; the day the bug is fixed the run goes red ("unexpected success") -
then drop the decorator.
"""
import json
import os
import re
import shutil
import subprocess
import unittest

import test_deploy_gate as base  # module import so its cases are not re-collected
from test_deploy_gate_edges import serve

HERE = os.path.dirname(os.path.abspath(__file__))
WORKFLOW = os.path.join(HERE, "..", ".github", "workflows", "deploy-gate.yml")
write = base.write


def step(name, workflow=WORKFLOW):
    """(script, shell argv) of the step called `name` (stdlib only, so no YAML parser)."""
    with open(workflow, encoding="utf-8") as fh:
        text = fh.read()
    # one chunk per list item of `steps:`
    chunk = next(c for c in re.split(r"(?m)^      - ", text) if c.startswith("name: " + name))
    lines = chunk.split("\n        run: |\n", 1)[1].split("\n")
    body = []
    for line in lines:
        if line.strip() and not line.startswith(" " * 10):
            break
        body.append(line[10:])
    # a step-, job- or workflow-level `shell: bash` turns pipefail on
    explicit = re.search(r"(?m)^\s+shell:\s*bash\s*$", chunk) or re.search(
        r"(?m)^\s*defaults:\s*\n\s+run:\s*\n\s+shell:\s*bash\s*$", text)
    argv = ["bash", "--noprofile", "--norc", "-eo", "pipefail"] if explicit else ["bash", "-e"]
    return "\n".join(body), argv


class WorkflowTmp(base.Tmp):
    """A caller checkout laid out as the job sees it."""

    def setUp(self):
        super().setUp()
        self.ws = os.path.join(self.root, "ws")
        self.temp = os.path.join(self.root, "temp")
        os.makedirs(self.temp)
        write(self.ws, "index.html", "<!doctype html>")
        gate_dir = os.path.join(self.ws, ".dawn-deploy-gate", "deploy-gate")
        os.makedirs(gate_dir)
        shutil.copy(os.path.join(HERE, "deploy_gate.py"), gate_dir)

    def run_step(self, name, **env):
        script, argv = step(name)
        path = os.path.join(self.root, "step.sh")
        with open(path, "w", encoding="utf-8") as fh:
            fh.write(script)
        p = subprocess.run(argv + [path], cwd=self.ws, capture_output=True, text=True, timeout=60, env=dict(
            os.environ, GITHUB_WORKSPACE=self.ws, RUNNER_TEMP=self.temp,
            GITHUB_STEP_SUMMARY=os.path.join(self.root, "summary.md"), **env))
        return p.returncode, p.stdout + p.stderr

    def stage(self, src="."):
        return self.run_step("Stage + gate", SRC=src)

    def shipped(self):
        return base.deploy_gate.walk(os.path.join(self.temp, "deploy-set"))


class StageStep(WorkflowTmp):
    def test_clean_checkout_passes_and_ships_only_the_site(self):
        write(self.ws, "README.md")
        write(self.ws, ".github/workflows/x.yml")
        code, out = self.stage()
        self.assertEqual(code, 0, out)
        self.assertIn("deploy_gate: PASS", out)
        self.assertEqual(self.shipped(), ["index.html"])

    def test_poisoned_checkout_is_reported_as_FAIL(self):
        # guard for the pinned bug below: the script itself does say FAIL here
        write(self.ws, "server.pem", "KEY")
        self.assertIn("deploy_gate: FAIL", self.stage()[1])

    @unittest.expectedFailure
    def test_a_gate_FAIL_fails_the_step(self):
        # BUG (severe): `deploy_gate.py ... | tee gate.txt` without pipefail returns
        # tee's 0. The step is green, the Summary step prints "Deploy gate: PASS" and
        # the set, server.pem included, is uploaded as the artifact consumers deploy.
        write(self.ws, "server.pem", "KEY")
        self.assertNotEqual(self.stage()[0], 0)

    @unittest.expectedFailure
    def test_a_gate_usage_error_fails_the_step(self):
        # Same cause: a malformed .deploy-gate.json (exit 2, nothing gated) is green too.
        write(self.ws, ".deploy-gate.json", "{not json")
        self.assertNotEqual(self.stage()[0], 0)


class StepConfig(WorkflowTmp):
    """Which .deploy-gate.json the step hands to the gate."""

    def setUp(self):
        super().setUp()
        write(self.ws, "dist/index.html", "<!doctype html>")
        write(self.ws, "dist/changelog.md")

    def config(self, rel, **cfg):
        write(self.ws, rel, json.dumps(cfg))

    def test_root_config_applies_to_a_build_dir_without_its_own(self):
        self.config(".deploy-gate.json", allow_md=["changelog.md"])
        self.stage("dist")
        self.assertEqual(self.shipped(), ["changelog.md", "index.html"])

    def test_config_only_in_src_applies(self):
        self.config("dist/.deploy-gate.json", allow_md=["changelog.md"])
        self.stage("dist")
        self.assertEqual(self.shipped(), ["changelog.md", "index.html"])

    @unittest.expectedFailure
    def test_src_config_wins_over_the_root_one(self):
        # BUG: the header documents `<src>/.deploy-gate.json`, but when both exist
        # `cfg` stays the bare name, which resolves to the workspace root's file.
        # Here the src's "exclude" is dropped and internal.html ships.
        write(self.ws, "dist/internal.html")
        self.config("dist/.deploy-gate.json", exclude=["internal.html"])
        self.config(".deploy-gate.json", allow_md=[])
        self.stage("dist")
        self.assertNotIn("internal.html", self.shipped())


class ReconcileStep(WorkflowTmp):
    def reconcile(self, live):
        code, out = self.run_step("Reconcile vs live", LIVE=live)
        with open(os.path.join(self.root, "summary.md"), encoding="utf-8") as fh:
            return code, out, fh.read()

    def test_drift_is_written_to_the_job_summary_without_failing(self):
        write(self.ws, "new.html")
        self.stage()
        with serve({"/index.html": (200, "text/html", b"old bytes")}) as (url, _):
            code, out, summary = self.reconcile(url)
        self.assertEqual(code, 0, out)
        self.assertIn("reconcile new: new.html", summary)
        self.assertIn("reconcile changed: index.html", summary)

    @unittest.expectedFailure
    def test_an_allowlisted_md_is_not_reported_as_FAIL(self):
        # BUG: this step re-gates the staged set without the --config the stage step
        # used, so a deliberately public .md that just PASSed is a FAIL here. Hidden
        # today by the missing pipefail: turning pipefail on alone would block every
        # caller with an allow_md / allow_dot list and a live-base. Fix both together.
        write(self.ws, "changelog.md")
        write(self.ws, ".deploy-gate.json", json.dumps({"allow_md": ["changelog.md"]}))
        self.assertIn("deploy_gate: PASS", self.stage()[1])
        with serve({}) as (url, _):
            _, _, summary = self.reconcile(url)
        self.assertIn("deploy_gate: PASS", summary)


class UploadStep(WorkflowTmp):
    """What the caller's deploy job downloads must be the set that was gated."""

    def setUp(self):
        super().setUp()
        with open(WORKFLOW, encoding="utf-8") as fh:
            self.text = fh.read()
        self.upload = self.text.split("- uses: actions/upload-artifact@", 1)[1]

    def with_(self, key):
        return re.search(r"(?m)^          %s: (.+)$" % key, self.upload).group(1)

    def test_uploads_the_directory_the_gate_step_staged(self):
        self.stage()
        path = self.with_("path").replace("${{ runner.temp }}", self.temp)
        self.assertEqual(base.deploy_gate.walk(path), ["index.html"])

    def test_runs_after_the_gate_and_an_empty_set_is_red(self):
        self.assertLess(self.text.index("name: Stage + gate"), self.text.index("actions/upload-artifact@"))
        self.assertEqual(self.with_("if-no-files-found"), "error")

    def test_default_name_is_the_one_the_readme_tells_callers_to_download(self):
        self.assertEqual(self.with_("name"), "${{ inputs.artifact }}")
        default = re.search(r"(?m)^      artifact:\n(?:        .+\n)*?        default: (.+)$", self.text).group(1)
        with open(os.path.join(HERE, "..", "README.md"), encoding="utf-8") as fh:
            self.assertIn("with: { name: %s, path: %s }" % (default, default), fh.read())

    def test_an_allowed_well_known_file_reaches_the_staged_set(self):
        # guard for the pinned bug below: the gate step itself lets the file through
        rel = ".well-known/assetlinks.json"
        write(self.ws, rel, "[]")
        write(self.ws, ".deploy-gate.json", json.dumps({"allow_dot": [rel]}))
        self.stage()
        self.assertIn(rel, self.shipped())

    @unittest.expectedFailure
    def test_an_allowed_well_known_file_survives_the_upload(self):
        # BUG: "allow_dot" lets .well-known/assetlinks.json through the gate and into
        # the staged set, but upload-artifact (v4.4+) drops every path under a
        # dot-directory unless include-hidden-files is true. The deployed site then
        # silently lacks the file. (The set is already gated, so uploading it whole
        # is safe - once the pipefail bug above is fixed.)
        self.assertEqual(self.with_("include-hidden-files"), "true")


class ReconcileMode(WorkflowTmp):
    def test_reconcile_runs_in_report_mode(self):
        # Asserted on the text: until the step has pipefail its exit code cannot show it.
        self.assertIn("--reconcile report", step("Reconcile vs live")[0])


PROBE_WORKFLOW = os.path.join(HERE, "..", ".github", "workflows", "fleet-leak-probe.yml")


class LeakProbeWorkflow(base.Tmp):
    """fleet-leak-probe.yml with live_probe.py replaced by a stub of known outcome."""

    def run_step(self, name, exit_code=0):
        write(self.root, "deploy-gate/live_probe.py",
              "print('ok     https://a/')\nprint('LEAK   https://b/ README.md')\n"
              "print('live_probe: 2 properties')\nraise SystemExit(%d)\n" % exit_code)
        script, argv = step(name, PROBE_WORKFLOW)
        path = os.path.join(self.root, "step.sh")
        with open(path, "w", encoding="utf-8") as fh:
            fh.write(script)
        return subprocess.run(argv + [path], cwd=self.root, capture_output=True, text=True, timeout=60, env=dict(
            os.environ, GITHUB_STEP_SUMMARY=os.path.join(self.root, "summary.md"))).returncode

    def test_a_leak_turns_the_job_red(self):
        self.assertEqual(self.run_step("Probe live fleet", exit_code=1), 1)
        self.assertEqual(self.run_step("Probe live fleet", exit_code=0), 0)

    def test_the_summary_is_written_for_a_red_run_and_names_the_leaks(self):
        with open(PROBE_WORKFLOW, encoding="utf-8") as fh:
            self.assertRegex(fh.read(), r"name: Summary\n        if: always\(\)")
        self.run_step("Probe live fleet", exit_code=1)
        self.assertEqual(self.run_step("Summary", exit_code=1), 0)
        with open(os.path.join(self.root, "summary.md"), encoding="utf-8") as fh:
            summary = fh.read()
        self.assertIn("live_probe: 2 properties", summary)
        self.assertIn("LEAK   https://b/ README.md", summary)
        self.assertNotIn("ok     https://a/", summary)

    def test_it_runs_daily(self):
        with open(PROBE_WORKFLOW, encoding="utf-8") as fh:
            self.assertRegex(fh.read(), r"- cron: '\d+ \d+ \* \* \*'")


if __name__ == "__main__":
    unittest.main()
