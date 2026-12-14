"""Merge all participants' data files into one table per study, whatever list each one had.

Usage:
  python tools/merge_results.py results/                  # folder with the CSVs from DataPipe (Drive)
  python tools/merge_results.py results/ --out merged/    # where to write (default: <folder>/merged)
  python tools/merge_results.py results/ --include-debug  # also keep your own ?debug=1 test runs
  python tools/merge_results.py results/ --version k1-0.2   # only that study_version

Writes <out>/<study_config>_merged.csv (UTF-8 with BOM, so Excel shows all characters) with one
row per participant and trial, in columns that don't depend on the list (left/right side,
left-to-right order, ...):

  video_rating  (Study 1)   one row per trial: utterance, condition, answer, likert_*, ...
  video_ranking (Study 2)   one row per trial AND version: setting, version, shown_position,
                            <ranking>_rank (1 = best) for every ranking
  video_pair    (Study 3)   one row per trial: pair, target_side, preferred (target/equal/other),
                            target/other files, answer, ...

Every row also gets attention_failed: how many of that participant's attention checks they
failed (empty when their file has no checks). Attention check screens themselves are not rows.

Skipped (and reported): debug runs, the same session uploaded twice, and with --version, other
versions. Prints a short summary per study.
"""
import argparse
import csv
import re
import sys
from collections import Counter, defaultdict
from pathlib import Path

COMMON = ["prolific_pid", "session_id", "study_config", "study_version", "list_index", "list", "device",
          "study_start", "study_duration_ms"]
RATING = ["position", "is_practice", "utterance", "block", "condition", "slot", "src", "question", "answers",
          "answer", "answer_label"]
TIMING = ["rt", "trial_duration", "plays", "replays", "interruptions", "video_errors"]


def read_csv(path):
    with open(path, encoding="utf-8-sig", newline="") as f:
        return list(csv.DictReader(f))


def first(rows, key):
    for r in rows:
        if r.get(key):
            return r[key]
    return ""


def merge_rating(rows):
    trials = [r for r in rows if r.get("task") == "video_rating"]
    likert = sorted({k for r in trials for k in r if k.startswith("likert_")})
    out = []
    for r in trials:
        row = {k: r.get(k, "") for k in COMMON + RATING}
        row.update({k: r.get(k, "") for k in likert})
        row.update({k: r.get(k, "") for k in TIMING})
        out.append(row)
    return out


def merge_ranking(rows):
    trials = [r for r in rows if r.get("task") == "video_ranking" and r.get("video1")]
    out = []
    for r in trials:
        ranking_ids = sorted({m.group(1) for k in r for m in [re.match(r"^(.+)_rank1$", k)] if m})
        shown = [r[k] for k in sorted((k for k in r if re.fullmatch(r"video\d+", k) and r[k]), key=lambda k: int(k[5:]))]
        for pos, version in enumerate(shown, start=1):
            row = {k: r.get(k, "") for k in COMMON}
            row.update({"position": r.get("position", ""), "setting": r.get("setting", ""), "group": r.get("group", ""),
                        "rotation": r.get("rotation", ""), "version": version, "shown_position": pos})
            for rid in ranking_ids:
                order = [r.get(f"{rid}_rank{i}", "") for i in range(1, len(shown) + 1)]
                row[f"{rid}_rank"] = order.index(version) + 1 if version in order else ""
            row.update({"playback": r.get("playback", "")})
            row.update({k: r.get(k, "") for k in TIMING})
            out.append(row)
    return out


def merge_pair(rows):
    trials = [r for r in rows if r.get("task") == "video_pair"]
    out = []
    for r in trials:
        target_left = r.get("left_role") == "target"
        t, o = ("left", "right") if target_left else ("right", "left")
        row = {k: r.get(k, "") for k in COMMON}
        row.update({
            "position": r.get("position", ""),
            "pair": r.get("pair", ""),
            "category": r.get("category", ""),
            "category_name": r.get("category_name", ""),
            "playback": r.get("playback", ""),
            "target_side": t,
            "preferred": r.get("preferred", ""),
            "answer": r.get("answer", ""),
            "answer_label": r.get("answer_label", ""),
            "target_video": r.get(f"{t}_video", ""),
            "target_audio": r.get(f"{t}_audio", ""),
            "other_video": r.get(f"{o}_video", ""),
            "other_audio": r.get(f"{o}_audio", ""),
            "plays_target": r.get(f"plays_{t}", ""),
            "plays_other": r.get(f"plays_{o}", ""),
            "replays": r.get("replays", ""),
            "replays_target": r.get(f"replays_{t}", ""),
            "replays_other": r.get(f"replays_{o}", ""),
        })
        row.update({k: r.get(k, "") for k in ["rt", "trial_duration", "interruptions", "video_errors"]})
        out.append(row)
    return out


MERGERS = {"video_rating": merge_rating, "video_ranking": merge_ranking, "video_pair": merge_pair}


def study_type(rows):
    tasks = {r.get("task") for r in rows}
    for t in MERGERS:
        if t in tasks:
            return t
    return None


def merge_folder(folder, out_dir=None, include_debug=False, version=None):
    """Return {study_config: {"type", "rows", "report"}}; files in out_dir are ignored."""
    folder = Path(folder)
    out_dir = Path(out_dir) if out_dir else folder / "merged"
    studies = defaultdict(lambda: {"type": None, "rows": [], "report": Counter(), "lists": Counter(),
                                   "versions": Counter(), "seen": set(), "failed": Counter(), "files": []})
    unreadable = []
    for path in sorted(folder.rglob("*.csv")):
        if out_dir in path.parents:
            continue
        try:
            rows = read_csv(path)
        except Exception as e:  # not a CSV we can read
            unreadable.append(f"{path.name}: {e}")
            continue
        kind = study_type(rows)
        if not kind:
            continue  # not a data file from this study system
        name = first(rows, "study_config") or "unknown"
        st = studies[name]
        st["type"] = st["type"] or kind
        ver = first(rows, "study_version")
        # every data file, with what happened to it (used by tools/report_results.py)
        entry = {"path": path, "rows": rows, "status": "used"}
        st["files"].append(entry)
        if first(rows, "debug") == "true" and not include_debug:
            entry["status"] = "skipped: debug run"
            st["report"]["skipped: debug run"] += 1
            continue
        if version and ver != version:
            entry["status"] = f"skipped: version {ver}"
            st["report"][f"skipped: version {ver}"] += 1
            continue
        key = (first(rows, "session_id"), first(rows, "prolific_pid"))
        if key in st["seen"]:
            entry["status"] = "skipped: same session uploaded twice"
            st["report"]["skipped: same session uploaded twice"] += 1
            continue
        st["seen"].add(key)
        merged = MERGERS[kind](rows)
        checks = [r for r in rows if r.get("task") == "attention_check"]
        failed = sum(1 for r in checks if r.get("attention_passed") != "true") if checks else ""
        st["failed"][failed] += 1
        for r in merged:
            r["attention_failed"] = failed
            r["source_file"] = path.name
        st["rows"].extend(merged)
        st["report"]["files used"] += 1
        st["lists"][first(rows, "list_index")] += 1
        st["versions"][ver] += 1
    return studies, out_dir, unreadable


def write_csv(path, rows):
    cols = []
    for r in rows:
        for k in r:
            if k not in cols:
                cols.append(k)
    with open(path, "w", encoding="utf-8-sig", newline="") as f:
        w = csv.DictWriter(f, fieldnames=cols)
        w.writeheader()
        w.writerows(rows)


def summarize(name, st):
    rows = st["rows"]
    print(f"\n=== {name} ({st['type']}) ===")
    for k, v in sorted(st["report"].items()):
        print(f"  {k}: {v}")
    if st["lists"]:
        print("  participants per list: " + ", ".join(f"list {k}: {v}" for k, v in sorted(st["lists"].items())))
    if any(k != "" for k in st["failed"]):
        print("  participants by attention checks failed: " +
              ", ".join(f"{k} failed: {v}" for k, v in sorted((k, v) for k, v in st["failed"].items() if k != "")) +
              (f" (no checks in {st['failed']['']} files)" if st["failed"][""] else ""))
    if len(st["versions"]) > 1:
        print("  WARNING: several study versions mixed: " + ", ".join(f"{k} ({v})" for k, v in st["versions"].items())
              + "  (use --version to keep one)")
    if not rows:
        print("  no rows to merge")
    elif st["type"] == "video_rating":
        real = [r for r in rows if r["is_practice"] != "true"]
        print("  real trials per condition: " + ", ".join(f"{k} {v}" for k, v in sorted(Counter(r["condition"] for r in real).items())))
    elif st["type"] == "video_ranking":
        rank_cols = [k for k in (rows[0] if rows else {}) if k.endswith("_rank")]
        for rc in rank_cols:
            by = defaultdict(list)
            for r in rows:
                if r[rc] != "":
                    by[r["version"]].append(int(r[rc]))
            print(f"  mean {rc} (1 = best): " + ", ".join(f"{v} {sum(x) / len(x):.2f}" for v, x in sorted(by.items())))
    elif st["type"] == "video_pair":
        by_cat = defaultdict(list)
        for r in rows:
            by_cat[r.get("category_name") or r.get("category") or "all"].append(r["preferred"])
        for cat, prefs in sorted(by_cat.items()):
            c = Counter(prefs)
            n = sum(c.values()) or 1
            print(f"  preferred ({cat}): " + ", ".join(f"{k} {v} ({v / n:.0%})" for k, v in sorted(c.items())))


def main(argv=None):
    p = argparse.ArgumentParser(description="Merge participants' CSV files into one table per study.")
    p.add_argument("folder", help="folder with the downloaded CSV files (searched recursively)")
    p.add_argument("--out", help="output folder (default: <folder>/merged)")
    p.add_argument("--include-debug", action="store_true", help="also keep ?debug=1 test runs")
    p.add_argument("--version", help="only keep files with this study_version")
    args = p.parse_args(argv)

    studies, out_dir, unreadable = merge_folder(args.folder, args.out, args.include_debug, args.version)
    for u in unreadable:
        print("could not read:", u)
    if not studies:
        sys.exit(f"No study data files found in {args.folder}")
    out_dir.mkdir(parents=True, exist_ok=True)
    for name, st in sorted(studies.items()):
        summarize(name, st)
        if st["rows"]:
            path = out_dir / f"{name}_merged.csv"
            write_csv(path, st["rows"])
            print(f"  wrote {path} ({len(st['rows'])} rows)")


if __name__ == "__main__":
    main()
