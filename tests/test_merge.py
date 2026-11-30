"""Tests for tools/merge_results.py.  Run from the repo root:
    python -m unittest discover -s tests -p "test_*.py"
"""
import csv
import importlib.util
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
spec = importlib.util.spec_from_file_location("merge_results", ROOT / "tools" / "merge_results.py")
merge = importlib.util.module_from_spec(spec)
spec.loader.exec_module(merge)


def write(folder, name, rows):
    cols = []
    for r in rows:
        for k in r:
            if k not in cols:
                cols.append(k)
    with open(Path(folder) / name, "w", encoding="utf-8", newline="") as f:
        w = csv.DictWriter(f, fieldnames=cols)
        w.writeheader()
        w.writerows(rows)


def common(study, pid, session, li, debug="false", version="v1"):
    return {"prolific_pid": pid, "session_id": session, "study_config": study, "study_version": version,
            "list_index": str(li), "list": "x", "device": "desktop", "debug": debug}


class MergeTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.dir = Path(self.tmp.name)

    def tearDown(self):
        self.tmp.cleanup()

    def test_ranking_rows_line_up_across_orders(self):
        # Two participants see the same set in different left-to-right orders.
        for pid, li, shown, nat in [("p1", 0, ["dw1", "dw3", "dw5"], ["dw3", "dw1", "dw5"]),
                                    ("p2", 1, ["dw3", "dw5", "dw1"], ["dw3", "dw5", "dw1"])]:
            c = common("study2", pid, pid + "s", li)
            row = dict(c, task="video_ranking", position="1", setting="kieks_7", group="dw", rotation=str(li),
                       video1=shown[0], video2=shown[1], video3=shown[2],
                       naturalness_rank1=nat[0], naturalness_rank2=nat[1], naturalness_rank3=nat[2],
                       form_rank1=shown[0], form_rank2=shown[1], form_rank3=shown[2])
            write(self.dir, f"{pid}.csv", [dict(c, task="consent"), row])
        studies, _, _ = merge.merge_folder(self.dir)
        rows = studies["study2"]["rows"]
        self.assertEqual(len(rows), 6)  # 2 participants x 3 versions
        get = {(r["prolific_pid"], r["version"]): r for r in rows}
        self.assertEqual(get[("p1", "dw3")]["naturalness_rank"], 1)
        self.assertEqual(get[("p1", "dw1")]["shown_position"], 1)
        self.assertEqual(get[("p2", "dw1")]["naturalness_rank"], 3)
        self.assertEqual(get[("p2", "dw1")]["shown_position"], 3)
        self.assertEqual(get[("p2", "dw5")]["form_rank"], 2)

    def test_pair_preferred_and_target_side(self):
        c1 = common("study3a", "p1", "s1", 0)
        c2 = common("study3a", "p2", "s2", 1)
        write(self.dir, "a.csv", [dict(c1, task="video_pair", pair="k_1", category="1", category_name="unguided", left_role="target", right_role="other",
                                       left_video="u/kyle_1_A.mp4", right_video="u/kyle_2_B.mp4", left_audio="", right_audio="",
                                       answer="0", preferred="target", plays_left="1", plays_right="1")])
        write(self.dir, "b.csv", [dict(c2, task="video_pair", pair="k_1", category="1", category_name="unguided", left_role="other", right_role="target",
                                       left_video="u/kyle_2_B.mp4", right_video="u/kyle_1_A.mp4", left_audio="", right_audio="",
                                       answer="2", preferred="target", plays_left="2", plays_right="1")])
        rows = {r["prolific_pid"]: r for r in merge.merge_folder(self.dir)[0]["study3a"]["rows"]}
        self.assertEqual(rows["p1"]["target_side"], "left")
        self.assertEqual(rows["p2"]["target_side"], "right")
        for r in rows.values():
            self.assertEqual(r["target_video"], "u/kyle_1_A.mp4")
            self.assertEqual(r["other_video"], "u/kyle_2_B.mp4")
            self.assertEqual(r["preferred"], "target")
            self.assertEqual((r["category"], r["category_name"]), ("1", "unguided"))
        self.assertEqual(rows["p2"]["plays_target"], "1")
        self.assertEqual(rows["p2"]["plays_other"], "2")

    def test_skips_debug_duplicates_and_other_versions(self):
        trial = {"task": "video_rating", "is_practice": "false", "utterance": "1", "condition": "A", "likert_humanlike": "5"}
        write(self.dir, "real.csv", [dict(common("s1", "p1", "s1", 0), **trial)])
        write(self.dir, "real_again.csv", [dict(common("s1", "p1", "s1", 0), **trial)])
        write(self.dir, "debug.csv", [dict(common("s1", "anon", "d1", 0, debug="true"), **trial)])
        write(self.dir, "old.csv", [dict(common("s1", "p9", "s9", 1, version="v0"), **trial)])
        st = merge.merge_folder(self.dir)[0]["s1"]
        self.assertEqual(len(st["rows"]), 2)  # real + old version (kept by default)
        self.assertEqual(st["report"]["skipped: debug run"], 1)
        self.assertEqual(st["report"]["skipped: same session uploaded twice"], 1)
        st = merge.merge_folder(self.dir, version="v1")[0]["s1"]
        self.assertEqual(len(st["rows"]), 1)
        self.assertEqual(st["report"]["skipped: version v0"], 1)
        st = merge.merge_folder(self.dir, include_debug=True, version="v1")[0]["s1"]
        self.assertEqual(len(st["rows"]), 2)
        self.assertEqual(st["rows"][0]["likert_humanlike"], "5")

    def test_cli_writes_utf8_bom_and_ignores_its_own_output(self):
        trial = {"task": "video_rating", "is_practice": "false", "utterance": "1", "condition": "A",
                 "answer_label": "Café"}
        write(self.dir, "p.csv", [dict(common("s1", "p1", "s1", 0), **trial)])
        merge.main([str(self.dir)])
        out = self.dir / "merged" / "s1_merged.csv"
        self.assertTrue(out.read_bytes().startswith(b"\xef\xbb\xbf"))
        merge.main([str(self.dir)])  # a second run must not read merged/ as input
        with open(out, encoding="utf-8-sig", newline="") as f:
            rows = list(csv.DictReader(f))
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0]["answer_label"], "Café")


if __name__ == "__main__":
    unittest.main()
