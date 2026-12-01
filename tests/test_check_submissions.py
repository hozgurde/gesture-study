"""Tests for tools/check_submissions.py.  Run from the repo root:
    python -m unittest discover -s tests -p "test_*.py"
"""
import contextlib
import csv
import importlib.util
import io
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
spec = importlib.util.spec_from_file_location("check_submissions", ROOT / "tools" / "check_submissions.py")
chk = importlib.util.module_from_spec(spec)
spec.loader.exec_module(chk)

P1, P2, P3, P4, P5 = (f"{i:024x}" for i in range(1, 6))


def write_csv(path, rows):
    cols = []
    for r in rows:
        for k in r:
            if k not in cols:
                cols.append(k)
    path.parent.mkdir(parents=True, exist_ok=True)
    with open(path, "w", encoding="utf-8", newline="") as f:
        w = csv.DictWriter(f, fieldnames=cols)
        w.writeheader()
        w.writerows(rows)


def data_file(folder, name, pid, n_trials, study="study1_k", debug="false", minutes=10):
    c = {"prolific_pid": pid, "session_id": name, "study_config": study, "debug": debug}
    rows = [dict(c, task="instructions", time_elapsed="1000")]
    rows.append(dict(c, task="video_rating", is_practice="true", time_elapsed="2000"))
    rows += [dict(c, task="video_rating", is_practice="false", time_elapsed=str(3000 + i)) for i in range(n_trials)]
    rows.append(dict(c, task="feedback", time_elapsed=str(minutes * 60000)))
    write_csv(Path(folder) / name, rows)


def run(argv):
    out = io.StringIO()
    with contextlib.redirect_stdout(out):
        chk.main(argv)
    return out.getvalue()


class CheckTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.dir = Path(self.tmp.name)
        self.results = self.dir / "results"
        data_file(self.results / "drive", "a.csv", P1, 3)        # complete
        data_file(self.results, "b.csv", P2, 1)                  # incomplete
        data_file(self.results, "d.csv", P4, 3)                  # not in the export
        data_file(self.results, "dbg.csv", P3, 3, debug="true")  # debug run: ignored
        data_file(self.results, "s2.csv", P3, 3, study="study2_compare")  # other study

    def tearDown(self):
        self.tmp.cleanup()

    def verdicts(self):
        with open(self.dir / "export_check.csv", encoding="utf-8-sig", newline="") as f:
            return {r["participant_id"]: r for r in csv.DictReader(f)}

    def test_export_verdicts_and_approve_list(self):
        write_csv(self.dir / "export.csv", [
            {"Submission id": "x1", "Participant id": P1, "Status": "AWAITING REVIEW", "Completion code": "C1", "Time taken": "600"},
            {"Submission id": "x2", "Participant id": P2, "Status": "AWAITING REVIEW", "Completion code": "C1", "Time taken": "120"},
            {"Submission id": "x3", "Participant id": P3, "Status": "AWAITING REVIEW", "Completion code": "C1", "Time taken": "30"},
            {"Submission id": "x5", "Participant id": P5, "Status": "RETURNED", "Completion code": "", "Time taken": ""},
        ])
        out = run([str(self.dir / "export.csv"), str(self.results), "--study", "study1_k"])
        v = self.verdicts()
        self.assertEqual(v[P1]["verdict"], "approve")
        self.assertEqual(v[P1]["minutes_in_study"], "10.0")
        self.assertEqual(v[P2]["verdict"], "incomplete")
        self.assertEqual(v[P3]["verdict"], "no data")  # its debug run and study2 file don't count
        self.assertEqual(v[P5]["verdict"], "not awaiting review")
        self.assertEqual((self.dir / "export_approve.txt").read_text(encoding="utf-8"), P1 + "\n")
        self.assertIn(P4, out)  # data without a submission is listed
        self.assertIn("full run has 3 real trials", out)

    def test_plain_id_list(self):
        (self.dir / "export.txt").write_text(f"{P1}\n{P2}, {P3}\n", encoding="utf-8")
        run([str(self.dir / "export.txt"), str(self.results), "--study", "study1_k", "--trials", "1"])
        v = self.verdicts()
        self.assertEqual([v[p]["verdict"] for p in (P1, P2, P3)], ["approve", "approve", "no data"])

    def test_needs_study_when_several(self):
        (self.dir / "export.txt").write_text(P1, encoding="utf-8")
        with self.assertRaises(SystemExit):
            run([str(self.dir / "export.txt"), str(self.results)])

    def test_rejects_export_without_participant_column(self):
        write_csv(self.dir / "export.csv", [{"Submission id": P1, "Status": "AWAITING REVIEW"}])
        with self.assertRaises(SystemExit):
            run([str(self.dir / "export.csv"), str(self.results), "--study", "study1_k"])


if __name__ == "__main__":
    unittest.main()
