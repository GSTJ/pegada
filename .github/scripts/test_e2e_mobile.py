"""Tests for e2e-mobile.yml's gate structure.

The required lane being hard-gated is a property somebody could delete in one
line while "just" touching the extended lanes, and the shard flow lists are
strings that drift silently from the .maestro directory.
"""

from __future__ import annotations

import re
import unittest
from pathlib import Path

SCRIPTS = Path(__file__).resolve().parent
REPO = SCRIPTS.parents[1]
E2E_WORKFLOW = REPO / ".github" / "workflows" / "e2e-mobile.yml"
MAESTRO_DIR = REPO / "apps" / "mobile" / ".maestro"


class E2EWorkflowTest(unittest.TestCase):
    def setUp(self) -> None:
        self.workflow = E2E_WORKFLOW.read_text()

    def _job(self, name: str) -> str:
        """The block of YAML from `  <name>:` to the next job at that indent."""
        match = re.search(
            rf"^  {re.escape(name)}:\n(.*?)(?=^  [a-z][\w-]*:\n)",
            self.workflow,
            flags=re.MULTILINE | re.DOTALL,
        )
        self.assertIsNotNone(match, f"job {name} is missing from e2e-mobile.yml")
        assert match is not None
        return match.group(1)

    def test_the_required_lane_is_still_a_hard_gate(self) -> None:
        """The failure mode this file's header exists to prevent.

        JOB-level continue-on-error only. The required build legitimately
        carries a step-level one on its bundle-swap, which exists so a bad
        swap falls back to a full build instead of shipping a broken .app.
        """
        required = self._job("build-ios-required")
        self.assertNotIn("\n    continue-on-error", "\n" + required)
        self.assertIn("Required flows failed after 3 retries", required)
        self.assertIn(
            "needs: [changes, build-ios-required]", self._job("e2e-required-gate")
        )

    def test_the_required_flow_list_is_unchanged(self) -> None:
        self.assertIn('REQUIRED_FLOWS: "01-launch"', self.workflow)

    def test_every_flow_named_by_a_shard_exists(self) -> None:
        """Shard membership is a string; the .maestro directory is not."""
        stems = {path.stem for path in MAESTRO_DIR.glob("*.yaml")}

        ios = re.findall(r'^\s+flows: "([^"]+)"$', self.workflow, flags=re.MULTILINE)
        self.assertTrue(ios, "no shard flow lists found")
        for shard in ios:
            for entry in re.split(r"[,\s]+", shard.strip()):
                if not entry:
                    continue
                self.assertIn(entry, stems, f"no flow file for stem {entry}")

    def test_the_extended_ios_lane_stays_optional(self) -> None:
        self.assertIn("\n    continue-on-error: true", self._job("e2e-ios-extended"))

    def test_the_extended_ios_lane_runs_the_grand_journey(self) -> None:
        self.assertIn('flows: "50-grand-journey"', self._job("e2e-ios-extended"))

    def test_the_extended_ios_lane_passes_the_backend_settings(self) -> None:
        ios = self._job("e2e-ios-extended")
        self.assertIn("EXPO_PUBLIC_API_URL: ${{ secrets.EXPO_PUBLIC_API_URL }}", ios)
        self.assertIn("DATABASE_URL: ${{ secrets.DATABASE_URL }}", ios)

    def test_flow_34_stays_off_the_lane_that_cannot_seed_it(self) -> None:
        """The chat date assertion needs the pre-script to backdate a message."""
        self.assertNotIn("34-chat-day-separator", self._job("e2e-ios-extended"))

    def test_the_grand_journey_accounts_are_magic_emails(self) -> None:
        """Flow 50 deletes account A mid-run if these fall out of the list."""
        ios = self._job("e2e-ios-extended")

        self.assertIn("journey-a@pegada.app", ios)
        self.assertIn("journey-b@pegada.app", ios)


if __name__ == "__main__":
    unittest.main()
