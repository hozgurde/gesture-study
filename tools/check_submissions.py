"""Before approving on Prolific: check that every submission has a complete data file.

Usage:
  python tools/check_submissions.py prolific_export.csv results/ --study study1_k
  python tools/check_submissions.py ids.txt results/ --study study1_k   # IDs pasted from Prolific
  python tools/check_submissions.py prolific_export.csv results/ --study study1_k --trials 90

prolific_export.csv  the file from your study's submissions page on Prolific ("Download
                     demographic data"). Any text file with the participant IDs works too.
results/             the folder with the CSV files DataPipe saved (searched recursively).
--study              which study's data files to use (the "study_config" column).
--trials             real (non-practice) trials a full run has. Default: the most common count.

Each participant in the export gets one verdict:
  approve              a data file with all the trials
  no data              no data file. Don't approve yet: check your Prolific messages first,
                       because if the upload failed, the study asked them to send you the file.
  incomplete           a data file with fewer real trials than a full run
  failed checks        a complete data file, but 2 or more failed attention checks (Prolific
                       allows rejecting from 2 failed checks on, in studies of 5 minutes or more)
  not awaiting review  Prolific already lists them as approved, returned, ... (nothing to do)

Writes <export>_check.csv (one row per participant, with the time each one spent and their
attention checks) and
<export>_approve.txt (the IDs to approve, one per line), next to the export. Also lists the
data files whose participant is not in the export (test runs, returned participants, ...).
"""
import argparse
import csv
import io
import re
import sys
from collections import Counter, defaultdict
from pathlib import Path

TRIAL_TASKS = {"video_rating", "video_ranking", "video_pair"}
CHECK_TASK = "attention_check"  # not a real trial: counted separately
FAILED_CHECKS_LIMIT = 2         # this many failed checks or more -> verdict "failed checks"
PROLIFIC_ID = re.compile(r"\b[0-9a-fA-F]{24}\b")


def norm(s):
    return re.sub(r"[\s_-]+", " ", (s or "").strip().lower())


def find_col(cols, *names):
    by_name = {norm(c): c for c in cols}
    for n in names:
        if n in by_name:
            return by_name[n]
    return None


def first(rows, key):
    for r in rows:
        if r.get(key):
            return r[key]
    return ""


def num(s):
    try:
        return float(s)
    except (TypeError, ValueError):
        return None


def read_submissions(path):
    """Return ({participant_id: {"status", "code", "time_taken"}}, description of what was read)."""
    text = Path(path).read_text(encoding="utf-8-sig")
    reader = csv.DictReader(io.StringIO(text))
    cols = reader.fieldnames or []
    pid_col = find_col(cols, "participant id", "prolific pid", "prolific id", "participant")
    if pid_col:
        status_col = find_col(cols, "status")
        code_col = find_col(cols, "completion code", "entered code")
        time_col = find_col(cols, "time taken")
        subs = {}
        for r in reader:
            pid = (r.get(pid_col) or "").strip()
            if pid:
                subs[pid] = {
                    "status": (r.get(status_col) or "").strip() if status_col else "",
                    "code": (r.get(code_col) or "").strip() if code_col else "",
                    "time_taken": (r.get(time_col) or "").strip() if time_col else "",
                }
        used = ", ".join(c for c in [pid_col, status_col, code_col, time_col] if c)
        return subs, f"columns used: {used}"
    if len(cols) > 1:
        sys.exit(f"{path}: no participant ID column found (columns: {', '.join(cols)}). "
                 f"Expected one named like 'Participant id'.")
    ids = list(dict.fromkeys(PROLIFIC_ID.findall(text)))
    if not ids:
        sys.exit(f"{path}: no Prolific participant IDs found (24 characters, 0-9 and a-f).")
    return {pid: {"status": "", "code": "", "time_taken": ""} for pid in ids}, "plain list of IDs"


def read_data(folder, study=None):
    """Return ({prolific_pid: [file info]}, Counter of study_config over all non-debug data files)."""
    found = []
    for path in sorted(Path(folder).rglob("*.csv")):
        try:
            with open(path, encoding="utf-8-sig", newline="") as f:
                rows = list(csv.DictReader(f))
        except (OSError, UnicodeDecodeError, csv.Error) as e:
            print(f"could not read {path.name}: {e}")
            continue
        if not any(r.get("task") in TRIAL_TASKS for r in rows):
            continue  # not a data file from this study system (or a merged table)
        if first(rows, "debug") == "true":
            continue
        elapsed = [x for x in (num(r.get("time_elapsed")) for r in rows) if x is not None]
        checks = [r for r in rows if r.get("task") == CHECK_TASK]
        found.append((first(rows, "study_config"), first(rows, "prolific_pid"), {
            "file": path.name,
            "trials": sum(1 for r in rows if r.get("task") in TRIAL_TASKS and r.get("is_practice") != "true"),
            "minutes": round(max(elapsed) / 60000, 1) if elapsed else "",
            "checks": len(checks),
            "failed": sum(1 for r in checks if r.get("attention_passed") != "true"),
        }))
    configs = Counter(cfg for cfg, _, _ in found)
    by_pid = defaultdict(list)
    for cfg, pid, info in found:
        if study is None or cfg == study:
            by_pid[pid].append(info)
    return by_pid, configs


def expected_trials(by_pid):
    counts = Counter(info["trials"] for files in by_pid.values() for info in files)
    if not counts:
        return None
    top = max(counts.values())
    return max(n for n, c in counts.items() if c == top)


def check(subs, by_pid, full):
    """Return one report row per participant in the export."""
    out = []
    for pid, sub in subs.items():
        files = by_pid.get(pid, [])
        best = max(files, key=lambda i: i["trials"]) if files else None
        if sub["status"] and norm(sub["status"]) != "awaiting review":
            verdict = "not awaiting review"
        elif not best:
            verdict = "no data"
        elif full is not None and best["trials"] < full:
            verdict = "incomplete"
        elif best["failed"] >= FAILED_CHECKS_LIMIT:
            verdict = "failed checks"
        else:
            verdict = "approve"
        out.append({
            "participant_id": pid,
            "verdict": verdict,
            "prolific_status": sub["status"],
            "completion_code": sub["code"],
            "prolific_time_taken": sub["time_taken"],
            "data_files": len(files),
            "real_trials": best["trials"] if best else "",
            "attention_checks": best["checks"] if best else "",
            "attention_failed": best["failed"] if best else "",
            "minutes_in_study": best["minutes"] if best else "",
            "file": best["file"] if best else "",
        })
    return out


def main(argv=None):
    p = argparse.ArgumentParser(description="Check Prolific submissions against the saved data files.")
    p.add_argument("export", help="Prolific submissions export (CSV), or a text file of participant IDs")
    p.add_argument("results", help="folder with the CSV files from DataPipe (searched recursively)")
    p.add_argument("--study", help="study_config of this Prolific study, e.g. study1_k")
    p.add_argument("--trials", type=int, help="real trials in a full run (default: the most common count)")
    args = p.parse_args(argv)

    subs, how = read_submissions(args.export)
    by_pid, configs = read_data(args.results, args.study)
    if args.study is None and len(configs) > 1:
        sys.exit("The data folder has files from several studies (" +
                 ", ".join(f"{k}: {v}" for k, v in sorted(configs.items())) + "). Choose one with --study.")
    if args.study is not None and args.study not in configs:
        print(f"WARNING: no data files for study {args.study!r}" +
              (f" (found: {', '.join(sorted(configs))})" if configs else ""))
    full = args.trials if args.trials is not None else expected_trials(by_pid)

    rows = check(subs, by_pid, full)
    n_files = sum(len(f) for f in by_pid.values())
    print(f"Prolific export: {len(subs)} participants ({how})")
    print(f"Data: {n_files} files" + (f" for {args.study}" if args.study else "") +
          (f", a full run has {full} real trials" + ("" if args.trials is not None else " (most common count; set with --trials)")
           if full is not None else ""))
    verdicts = Counter(r["verdict"] for r in rows)
    for v in ["approve", "no data", "incomplete", "failed checks", "not awaiting review"]:
        if verdicts[v]:
            print(f"  {v}: {verdicts[v]}")
    for r in rows:
        if r["verdict"] in ("no data", "incomplete", "failed checks"):
            extra = (f" ({r['real_trials']} trials, {r['file']})" if r["verdict"] == "incomplete"
                     else f" ({r['attention_failed']} of {r['attention_checks']} checks failed, {r['file']})"
                     if r["verdict"] == "failed checks" else "")
            print(f"    {r['verdict']}: {r['participant_id']}{extra}")
    if verdicts["no data"]:
        print("  -> before rejecting 'no data': check your Prolific messages for a data file they sent you.")
    for r in rows:
        if r["data_files"] > 1:
            print(f"  note: {r['participant_id']} has {r['data_files']} data files (used the most complete one)")

    extra = sorted((pid, i["file"]) for pid, files in by_pid.items() if pid not in subs for i in files)
    if extra:
        print(f"Data files whose participant is not in the export: {len(extra)} (test runs, returned, ...)")
        for pid, f in extra:
            print(f"    {pid}  {f}")

    export = Path(args.export)
    report = export.with_name(export.stem + "_check.csv")
    approve = export.with_name(export.stem + "_approve.txt")
    with open(report, "w", encoding="utf-8-sig", newline="") as f:
        w = csv.DictWriter(f, fieldnames=list(rows[0].keys()) if rows else ["participant_id", "verdict"])
        w.writeheader()
        w.writerows(rows)
    approve.write_text("".join(r["participant_id"] + "\n" for r in rows if r["verdict"] == "approve"), encoding="utf-8")
    print(f"Wrote {report} and {approve}")


if __name__ == "__main__":
    main()
