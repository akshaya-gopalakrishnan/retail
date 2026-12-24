"""Exercise preservation checks using a real disposable Git repository."""
import subprocess
import tempfile
import unittest
from pathlib import Path

from performance_core_integrity import compare, snapshot


class CoreIntegrityTests(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        self.root = Path(self.directory.name)
        self.repo = self.root / "apps/frappe"
        self.repo.mkdir(parents=True)
        self.git("init", "-q")
        (self.repo / "source.py").write_text("original\n")
        self.git("add", "source.py")
        self.git("-c", "user.name=Validation", "-c", "user.email=validation@example.invalid",
                 "commit", "-qm", "fixture")

    def git(self, *args):
        subprocess.run(["git", "-C", str(self.repo), *args], check=True,
                       stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)

    def test_preexisting_dirty_and_deleted_files_are_preserved(self):
        (self.repo / "source.py").write_text("user changes\n")
        before = snapshot(self.root)
        self.assertTrue(compare(before, snapshot(self.root))["unchanged"])
        (self.repo / "source.py").unlink()
        self.assertFalse(compare(before, snapshot(self.root))["unchanged"])
        self.assertFalse((self.repo / "source.py").exists())

    def test_untracked_source_mutation_and_staging_are_detected(self):
        extra = self.repo / "user.py"
        extra.write_text("user source\n")
        before = snapshot(self.root)
        extra.write_text("changed\n")
        self.assertFalse(compare(before, snapshot(self.root))["unchanged"])
        extra.write_text("user source\n")
        self.git("add", "user.py")
        result = compare(before, snapshot(self.root))
        self.assertFalse(result["unchanged"])
        self.assertIn("index_sha256", {change["kind"] for change in result["changes"]})

    def test_alias_is_deduplicated_and_app_addition_is_detected(self):
        aliases = self.root / "performance-phase1/bench/apps"
        aliases.mkdir(parents=True)
        (aliases / "frappe").symlink_to(self.repo, target_is_directory=True)
        before = snapshot(self.root)
        self.assertEqual(len(before["repositories"]), 1)
        second = self.root / "apps/hrms"
        second.mkdir()
        subprocess.run(["git", "clone", "-q", str(self.repo), str(second)], check=True)
        self.assertFalse(compare(before, snapshot(self.root))["unchanged"])


if __name__ == "__main__":
    unittest.main()
