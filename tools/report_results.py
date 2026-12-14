"""Make one HTML page that shows the collected data: every data file with its problems, and the
merged results per study, as charts and tables. Open the page in any browser (works offline).

Usage:
  python tools/report_results.py results/                    # writes results/report.html
  python tools/report_results.py results/sim --include-debug # also use ?debug=1 runs
  python tools/report_results.py results/ --study study1_k --version k1-0.2 --out report.html

Uses the same rules as merge_results.py (it calls its merge_folder): debug runs, other versions
and sessions uploaded twice are left out of the results, and listed with the reason.
Standard library only. The page contains participant IDs and comments: keep it out of git
(results/ is gitignored).
"""
import argparse
import html
import json
import math
import re
import statistics
import sys
from collections import Counter, defaultdict
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import merge_results as mr  # noqa: E402

TRIAL_TASKS = {"video_rating", "video_ranking", "video_pair"}
FAILED_CHECKS_LIMIT = 2   # same as check_submissions.py
FAST_RT_MS = 1500         # median answer time below this: flagged as "fast"
# Okabe-Ito: colorblind-safe, one color per condition / version, the same in every chart
CAT_COLORS = ["#0072B2", "#E69F00", "#009E73", "#CC79A7", "#56B4E9", "#D55E00", "#F0E442", "#000000", "#999999"]
# 7-point diverging scale (disagree -> agree)
LIKERT_COLORS = ["#b2182b", "#d6604d", "#f4a582", "#d9d9d9", "#92c5de", "#4393c3", "#2166ac"]

esc = lambda s: html.escape("" if s is None else str(s))  # noqa: E731


def natural(s):
    return [int(t) if t.isdigit() else t for t in re.split(r"(\d+)", str(s))]


def num(s):
    try:
        return float(s)
    except (TypeError, ValueError):
        return None


def mean_ci(values):
    """Mean and 95% CI half-width (normal approximation); half-width 0 for n < 2."""
    n = len(values)
    if n == 0:
        return None, 0, 0
    m = sum(values) / n
    if n < 2:
        return m, 0, n
    return m, 1.96 * statistics.stdev(values) / math.sqrt(n), n


def wilson(k, n, z=1.96):
    """95% Wilson interval for k successes out of n (good for 0/1 data and small n)."""
    if n == 0:
        return None, None
    p = k / n
    d = 1 + z * z / n
    c = (p + z * z / (2 * n)) / d
    h = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / d
    return max(0.0, c - h), min(1.0, c + h)


def sd(values):
    return statistics.stdev(values) if len(values) >= 2 else 0.0


# ---- per-file diagnostics ----------------------------------------------------------------
def feedback(rows):
    for r in rows:
        if r.get("task") == "feedback" and r.get("response"):
            try:
                return json.loads(r["response"])
            except ValueError:
                return {}
    return {}


def file_info(entry):
    rows = entry["rows"]
    trials = [r for r in rows if r.get("task") in TRIAL_TASKS]
    real = [r for r in trials if r.get("is_practice") != "true"]
    checks = [r for r in rows if r.get("task") == "attention_check"]
    shown = trials + checks
    elapsed = [x for x in (num(r.get("time_elapsed")) for r in rows) if x is not None]
    rts = [x for x in (num(r.get("rt")) for r in real) if x is not None]
    likert_cols = sorted({k for r in real for k in r if k.startswith("likert_")})
    likert_vals = {r[k] for r in real for k in likert_cols if r.get(k)}
    fb = feedback(rows)
    total = lambda k: int(sum(num(r.get(k)) or 0 for r in shown))  # noqa: E731
    return {
        "file": entry["path"].name,
        "status": entry["status"],
        "pid": mr.first(rows, "prolific_pid"),
        "simulated": mr.first(rows, "simulated"),
        "version": mr.first(rows, "study_version"),
        "list": mr.first(rows, "list_index"),
        "device": mr.first(rows, "device"),
        "debug": mr.first(rows, "debug") == "true",
        "minutes": round(max(elapsed) / 60000, 1) if elapsed else None,
        "real": len(real),
        "practice": len(trials) - len(real),
        "checks": len(checks),
        "failed": sum(1 for r in checks if r.get("attention_passed") != "true"),
        "video_errors": total("video_errors"),
        "interruptions": total("interruptions"),
        "replays": total("replays"),
        "median_rt": round(statistics.median(rts)) if rts else None,
        "straightline": len(real) >= 3 and len(likert_vals) == 1,
        "same_answer": len(real) >= 3 and len({r.get("answer") for r in real}) == 1,
        "playback_problems": fb.get("playback_problems", ""),
        "comments": fb.get("comments", ""),
    }


def add_flags(infos):
    used = [i for i in infos if i["status"] == "used"]
    counts = Counter(i["real"] for i in used)
    full = max(counts, key=lambda n: (counts[n], n)) if counts else None
    for i in infos:
        f = []
        if i["status"] != "used":
            f.append(i["status"])
        elif i["debug"]:
            f.append("debug run")
        if full is not None and i["real"] < full:
            f.append(f"incomplete ({i['real']} of {full})")
        if i["failed"] >= FAILED_CHECKS_LIMIT:
            f.append(f"failed {i['failed']} of {i['checks']} checks")
        elif i["failed"]:
            f.append(f"failed {i['failed']} check")
        if i["video_errors"]:
            f.append(f"{i['video_errors']} video errors")
        if i["playback_problems"] == "yes":
            f.append("reported playback problems")
        if i["straightline"]:
            f.append("straight-lining (one likert value for everything)")
        if i.get("same_answer"):
            f.append("always the same answer")
        if i["median_rt"] is not None and i["median_rt"] < FAST_RT_MS:
            f.append(f"fast (median rt {i['median_rt']} ms)")
        i["flags"] = f
        i["severe"] = any(x.startswith(("incomplete", "straight")) for x in f) or i["failed"] >= FAILED_CHECKS_LIMIT
    return full


# ---- SVG charts ---------------------------------------------------------------------------
def svg(w, h, body, title):
    return (f'<figure><figcaption>{esc(title)}</figcaption>'
            f'<svg viewBox="0 0 {w} {h}" width="{w}" height="{h}" role="img" aria-label="{esc(title)}">{body}</svg></figure>')


def text(x, y, s, anchor="start", size=12, color="#333", weight="normal"):
    return (f'<text x="{x:.1f}" y="{y:.1f}" text-anchor="{anchor}" font-size="{size}" fill="{color}" '
            f'font-weight="{weight}">{esc(s)}</text>')


def legend(items, x, y):
    out, cx = [], x
    for label, color in items:
        out.append(f'<rect x="{cx}" y="{y - 9}" width="10" height="10" fill="{color}"/>')
        out.append(text(cx + 14, y, label, size=11))
        cx += 24 + 7 * len(str(label))
    return "".join(out)


def bar_chart(items, title, color="#0072B2", unit=""):
    """Horizontal bars: items = [(label, value)]."""
    if not items:
        return ""
    lw, bw, rh = 120, 320, 22
    mx = max(v for _, v in items) or 1
    body = []
    for i, (label, v) in enumerate(items):
        y = 8 + i * rh
        w = bw * v / mx
        body.append(text(lw - 6, y + 14, label, "end"))
        body.append(f'<rect x="{lw}" y="{y + 3}" width="{w:.1f}" height="{rh - 8}" fill="{color}"><title>{esc(label)}: {v}{unit}</title></rect>')
        body.append(text(lw + w + 4, y + 14, f"{v}{unit}", size=11))
    return svg(lw + bw + 60, 16 + rh * len(items), "".join(body), title)


def dot_ci_chart(groups, conds, colors, title, lo=1, hi=7, ticks=None):
    """groups = [(group label, {cond: (mean, halfwidth, n)})]; one row per group x condition."""
    lw, pw, rh = 150, 360, 18
    rows = [(g, c) for g, d in groups for c in conds if d.get(c) and d[c][0] is not None]
    if not rows:
        return ""
    h = 30 + rh * len(rows) + 10 * len(groups) + 20
    X = lambda v: lw + pw * (v - lo) / (hi - lo)  # noqa: E731
    body = []
    for v in ticks if ticks is not None else range(lo, hi + 1):
        body.append(f'<line x1="{X(v):.1f}" x2="{X(v):.1f}" y1="20" y2="{h - 22}" stroke="#e5e5e5"/>')
        body.append(text(X(v), h - 8, v, "middle", 11, "#666"))
    y = 24
    for g, d in groups:
        body.append(text(8, y + 11, g, weight="bold"))
        for c in conds:
            if not d.get(c) or d[c][0] is None:
                continue
            m, hw, n = d[c]
            col = colors[c]
            body.append(text(lw - 8, y + 12, c, "end", 11))
            body.append(f'<line x1="{X(max(lo, m - hw)):.1f}" x2="{X(min(hi, m + hw)):.1f}" y1="{y + 8}" y2="{y + 8}" stroke="{col}" stroke-width="2"/>')
            body.append(f'<circle cx="{X(m):.1f}" cy="{y + 8}" r="5" fill="{col}"><title>{esc(g)} · {esc(c)}: mean {m:.2f} ± {hw:.2f} (n = {n})</title></circle>')
            body.append(text(lw + pw + 8, y + 12, f"{m:.2f} ± {hw:.2f} (n={n})", size=11, color="#555"))
            y += rh
        y += 10
    return svg(lw + pw + 130, h, "".join(body), title)


def stacked_chart(rows, levels, colors, title, level_labels=None):
    """100% stacked bars: rows = [(label, Counter by level)]."""
    lw, bw, rh = 150, 380, 24
    body = []
    for i, (label, cnt) in enumerate(rows):
        y = 8 + i * rh
        n = sum(cnt[l] for l in levels) or 1
        x = lw
        body.append(text(lw - 6, y + 15, label, "end", 11))
        for l, col in zip(levels, colors):
            w = bw * cnt[l] / n
            if w > 0:
                name = level_labels[levels.index(l)] if level_labels else l
                body.append(f'<rect x="{x:.1f}" y="{y + 3}" width="{w:.1f}" height="{rh - 7}" fill="{col}">'
                            f'<title>{esc(label)} · {esc(name)}: {cnt[l]} ({cnt[l] / n:.0%})</title></rect>')
                if w > 22:
                    body.append(text(x + w / 2, y + 15, f"{cnt[l] / n:.0%}", "middle", 10, "#111"))
            x += w
        body.append(text(lw + bw + 6, y + 15, f"n={n}", size=10, color="#666"))
    leg = legend([((level_labels[i] if level_labels else l), c) for i, (l, c) in enumerate(zip(levels, colors))], 8, 22 + rh * len(rows))
    return svg(lw + bw + 60, 34 + rh * len(rows), "".join(body) + leg, title)


def likert_color(v, lo=1, hi=7):
    t = (v - lo) / (hi - lo) * (len(LIKERT_COLORS) - 1)
    i = max(0, min(len(LIKERT_COLORS) - 2, int(t)))
    f = t - i
    a, b = LIKERT_COLORS[i], LIKERT_COLORS[i + 1]
    mix = [round(int(a[k:k + 2], 16) * (1 - f) + int(b[k:k + 2], 16) * f) for k in (1, 3, 5)]
    return "#%02x%02x%02x" % tuple(mix)


def share_color(p):
    """0 -> white, 1 -> blue."""
    c = [round(255 - (255 - x) * p) for x in (0x21, 0x66, 0xAC)]
    return "#%02x%02x%02x" % tuple(c)


def heat_table(row_labels, cols, cell, title, note=""):
    """cell(row, col) -> (display text, background color or None, tooltip)."""
    out = [f'<figure><figcaption>{esc(title)}</figcaption>']
    if note:
        out.append(f'<p class="note">{note}</p>')
    out.append('<table class="heat"><tr><th></th>' + "".join(f"<th>{esc(c)}</th>" for c in cols) + "</tr>")
    for r in row_labels:
        out.append(f"<tr><th>{esc(r)}</th>")
        for c in cols:
            txt, bg, tip = cell(r, c)
            style = f' style="background:{bg}"' if bg else ""
            out.append(f'<td{style} title="{esc(tip)}">{esc(txt)}</td>')
        out.append("</tr>")
    out.append("</table></figure>")
    return "".join(out)


# ---- sections -------------------------------------------------------------------------------
def files_table(infos):
    head = ["file", "participant", "profile", "list", "device", "min", "real", "practice", "checks failed",
            "video errors", "interr.", "replays", "median rt (ms)", "playback problems", "comments", "flags"]
    out = ['<div class="scroll"><table class="data"><tr>' + "".join(f"<th>{h}</th>" for h in head) + "</tr>"]
    for i in sorted(infos, key=lambda i: (i["status"] != "used", not i["severe"], i["pid"])):
        cls = "skipped" if i["status"] != "used" else "bad" if i["severe"] else "warn" if i["flags"] else ""
        bad = lambda cond: ' class="hl"' if cond else ""  # noqa: E731
        out.append(
            f'<tr class="{cls}"><td>{esc(i["file"])}</td><td>{esc(i["pid"])}</td><td>{esc(i["simulated"])}</td>'
            f'<td>{esc(i["list"])}</td><td>{esc(i["device"])}</td><td>{esc(i["minutes"])}</td>'
            f'<td{bad(any(f.startswith("incomplete") for f in i["flags"]))}>{i["real"]}</td><td>{i["practice"]}</td>'
            f'<td{bad(i["failed"] >= FAILED_CHECKS_LIMIT)}>{i["failed"]} / {i["checks"]}</td>'
            f'<td{bad(i["video_errors"])}>{i["video_errors"]}</td><td>{i["interruptions"]}</td><td>{i["replays"]}</td>'
            f'<td{bad(i["median_rt"] is not None and i["median_rt"] < FAST_RT_MS)}>{esc(i["median_rt"])}</td>'
            f'<td{bad(i["playback_problems"] == "yes")}>{esc(i["playback_problems"])}</td>'
            f'<td class="comment">{esc(i["comments"])}</td><td>{esc("; ".join(i["flags"]))}</td></tr>')
    out.append("</table></div>")
    return "".join(out)


def answer_section(real, conds, colors, title_suffix="", summary=None):
    """Answer choice coded 0 = first answer as written in the config, 1 = second.
    Study 1 design: A's gesture points to answer 0, B's to answer 1, unguided is the baseline.
    summary (a list) gets one row per question / block / study x condition, for the CSV."""
    coded = [r for r in real if (r.get("answer") or "").isdigit()]
    if not coded:
        return ""
    code = lambda r: int(r["answer"])  # noqa: E731
    effect = "A" in conds and "B" in conds
    add = summary.append if summary is not None else (lambda row: None)
    out = [f"<h4>Answer choice{esc(title_suffix)}</h4>",
           '<p class="note">Coded 0 = first answer as written in the study config, 1 = second, so a mean is the share '
           "choosing the second answer. Expected: A low (its gesture points to answer 0), B high, unguided = baseline. "
           "B − A = how far the gesture moves the answer. SD of a 0/1 code follows from the mean (√(p(1−p))), so the "
           "95% CI is the more useful number. Descriptive only: not a mixed model.</p>"]

    # per question
    info = {}
    for r in coded:
        try:
            labels = json.loads(r["answers"])
        except (ValueError, KeyError, TypeError):
            labels = []
        info.setdefault(r["utterance"], (r.get("block", ""), r.get("question", ""), labels))
    utts = sorted(info, key=lambda u: (natural(info[u][0]), natural(u)))
    blocks = list(dict.fromkeys(info[u][0] for u in utts))
    head = ["block", "utterance", "question", "answer 0", "answer 1"] + [f"{c}: mean ± SD [95% CI] (n)" for c in conds]
    head += ["B − A"] if effect else []
    t = ['<div class="scroll"><table class="data"><tr>' + "".join(f"<th>{esc(h)}</th>" for h in head) + "</tr>"]
    for u in utts:
        block, question, labels = info[u]
        cells = [esc(block), esc(u), esc(question), esc(labels[0] if labels else ""), esc(labels[1] if len(labels) > 1 else "")]
        means = {}
        for c in conds:
            v = [code(r) for r in coded if r["utterance"] == u and r["condition"] == c]
            if not v:
                cells.append("")
                continue
            m = sum(v) / len(v)
            means[c] = m
            lo, hi = wilson(sum(1 for x in v if x == 1), len(v))
            add({"level": "question", "id": u, "condition": c, "n_trials": len(v), "n_participants": len({r["prolific_pid"] for r in coded if r["utterance"] == u and r["condition"] == c}),
                 "mean": round(m, 4), "sd": round(sd(v), 4), "ci_low": round(lo, 4), "ci_high": round(hi, 4)})
            cells.append(f'<span style="background:{share_color(m)};padding:1px 4px">{m:.2f}</span> ± {sd(v):.2f} [{lo:.2f}, {hi:.2f}] ({len(v)})')
        if effect:
            cells.append(f"{means['B'] - means['A']:+.2f}" if "A" in means and "B" in means else "")
        t.append("<tr>" + "".join(f"<td>{x}</td>" for x in cells) + "</tr>")
    t.append("</table></div>")
    out.append(f"<figure><figcaption>Per question{esc(title_suffix)}</figcaption>{''.join(t)}"
               '<p class="note">CI per question: Wilson interval over the trials.</p></figure>')

    # per block, and the whole study
    groups, rows_html = [], []
    for label, sel in [(b, lambda r, b=b: r.get("block", "") == b) for b in blocks] + [("all blocks", lambda r: True)]:
        d, cells, means = {}, [esc(label)], {}
        for c in conds:
            rs = [r for r in coded if sel(r) and r["condition"] == c]
            if not rs:
                cells.append("")
                continue
            v = [code(r) for r in rs]
            per = defaultdict(list)
            for r in rs:
                per[r["prolific_pid"]].append(code(r))
            pm, hw, npart = mean_ci([sum(x) / len(x) for x in per.values()])
            d[c] = (pm, hw, npart)
            m = sum(v) / len(v)
            means[c] = m
            add({"level": "study" if label == "all blocks" else "block", "id": label, "condition": c, "n_trials": len(v),
                 "n_participants": npart, "mean": round(m, 4), "sd": round(sd(v), 4),
                 "ci_low": round(max(0, pm - hw), 4), "ci_high": round(min(1, pm + hw), 4)})
            cells.append(f'<span style="background:{share_color(m)};padding:1px 4px">{m:.2f}</span> ± {sd(v):.2f} '
                         f"[{max(0, pm - hw):.2f}, {min(1, pm + hw):.2f}] ({len(v)} trials, {npart} people)")
        if effect:
            cells.append(f"{means['B'] - means['A']:+.2f}" if "A" in means and "B" in means else "")
        rows_html.append("<tr>" + "".join(f"<td>{x}</td>" for x in cells) + "</tr>")
        groups.append((label, d))
    head = ["block"] + [f"{c}: mean ± SD [95% CI]" for c in conds] + (["B − A"] if effect else [])
    out.append(f"<figure><figcaption>Per block and for the whole study{esc(title_suffix)}</figcaption>"
               '<div class="scroll"><table class="data"><tr>' + "".join(f"<th>{esc(h)}</th>" for h in head) + "</tr>" +
               "".join(rows_html) + "</table></div>"
               '<p class="note">Mean and SD over trials; CI over participants (each person\'s mean in that block and condition).</p></figure>')
    out.append(dot_ci_chart(groups, conds, colors, f"Mean answer code (0 = first, 1 = second) per block{title_suffix}",
                            0, 1, ticks=[0, 0.25, 0.5, 0.75, 1]))
    return "".join(out)


def rating_results(rows, title_suffix="", summary=None):
    real = [r for r in rows if r.get("is_practice") != "true"]
    if not real:
        return "<p>No real trials.</p>"
    conds = sorted({r["condition"] for r in real}, key=natural)
    colors = {c: CAT_COLORS[i % len(CAT_COLORS)] for i, c in enumerate(conds)}
    likert = [k for k in real[0] if k.startswith("likert_")]
    pids = sorted({r["prolific_pid"] for r in real}, key=natural)
    out = []

    # 1. mean per condition, CI across participants (each participant's mean per condition)
    groups = []
    for k in likert:
        per = defaultdict(lambda: defaultdict(list))
        for r in real:
            v = num(r.get(k))
            if v is not None:
                per[r["condition"]][r["prolific_pid"]].append(v)
        groups.append((k[len("likert_"):], {c: mean_ci([sum(v) / len(v) for v in per[c].values()]) for c in conds}))
    out.append(dot_ci_chart(groups, conds, colors, f"Mean rating per condition, 95% CI across participants{title_suffix}"))
    out.append('<p class="note">Each participant\'s mean per condition, then the mean and 95% CI over participants '
               '(n = participants). Descriptive only: not a mixed model.</p>')

    # 2. distribution of the scale per condition
    levels = list(range(1, 8))
    dist_rows = []
    for k in likert:
        for c in conds:
            cnt = Counter(int(num(r[k])) for r in real if r["condition"] == c and num(r.get(k)) is not None)
            dist_rows.append((f"{k[len('likert_'):]} · {c}", cnt))
    out.append(stacked_chart(dist_rows, levels, LIKERT_COLORS, f"Rating distribution per condition{title_suffix}",
                             [str(l) for l in levels]))

    # 3. utterance x condition heatmap, one per statement
    utts = sorted({r["utterance"] for r in real}, key=natural)
    for k in likert:
        cellv = defaultdict(list)
        for r in real:
            v = num(r.get(k))
            if v is not None:
                cellv[(r["utterance"], r["condition"])].append(v)

        def cell(u, c, cellv=cellv):
            v = cellv.get((u, c))
            if not v:
                return "", None, "no data"
            m = sum(v) / len(v)
            return f"{m:.1f} ({len(v)})", likert_color(m), f"utterance {u} · {c}: mean {m:.2f}, n = {len(v)}"
        out.append(heat_table(utts, conds, cell, f"Mean {k[len('likert_'):]} per utterance and condition{title_suffix}",
                              "Cell: mean (number of ratings). Red = disagree, blue = agree. "
                              "A row far from the others may be a broken or odd video."))

    # 4. answer choice: 0 = first answer as written, 1 = second
    out.append(answer_section(real, conds, colors, title_suffix, summary))

    # 5. counterbalancing: trials per participant x condition
    cov = Counter((r["prolific_pid"], r["condition"]) for r in real)
    lists = {r["prolific_pid"]: r.get("list_index", "") for r in real}
    out.append(heat_table(pids, conds + ["list"], lambda p, c: (lists[p], None, "") if c == "list" else
                          (cov[(p, c)], None, f"{p}: {cov[(p, c)]} real trials in {c}"),
                          f"Counterbalancing: real trials per participant and condition{title_suffix}",
                          "Every participant on the same list should have the same counts; across lists, "
                          "the conditions should even out."))

    # 6. timing and playback per condition
    trs = ["<figure><figcaption>Timing and playback per condition" + esc(title_suffix) + "</figcaption>"
           '<table class="data"><tr><th>condition</th><th>trials</th><th>median rt (ms)</th><th>median trial (s)</th>'
           "<th>mean plays</th><th>replays</th><th>interruptions</th><th>video errors</th></tr>"]
    for c in conds:
        rs = [r for r in real if r["condition"] == c]
        rt = [num(r["rt"]) for r in rs if num(r.get("rt")) is not None]
        td = [num(r["trial_duration"]) for r in rs if num(r.get("trial_duration")) is not None]
        pl = [num(r["plays"]) for r in rs if num(r.get("plays")) is not None]
        s = lambda k: int(sum(num(r.get(k)) or 0 for r in rs))  # noqa: E731
        cells = [f'<span class="sw" style="background:{colors[c]}"></span>{esc(c)}', len(rs),
                 round(statistics.median(rt)) if rt else "",
                 f"{statistics.median(td) / 1000:.1f}" if td else "",
                 f"{sum(pl) / len(pl):.2f}" if pl else "",
                 s("replays"), s("interruptions"), s("video_errors")]
        trs.append("<tr>" + "".join(f"<td>{x}</td>" for x in cells) + "</tr>")
    trs.append("</table></figure>")
    out.append("".join(trs))
    return "".join(out)


def ranking_results(rows, title_suffix="", summary=None):
    rank_cols = [k for k in (rows[0] if rows else {}) if k.endswith("_rank")]
    versions = sorted({r["version"] for r in rows}, key=natural)
    colors = {v: CAT_COLORS[i % len(CAT_COLORS)] for i, v in enumerate(versions)}
    out = []
    groups = []
    for rc in rank_cols:
        by = defaultdict(list)
        for r in rows:
            if r[rc] != "":
                by[r["version"]].append(float(r[rc]))
        groups.append((rc, {v: mean_ci(by[v]) for v in versions}))
    n = max((int(r[rc]) for r in rows for rc in rank_cols if r[rc] != ""), default=3)
    out.append(dot_ci_chart(groups, versions, colors, "Mean rank per version (1 = best)", 1, n))
    pos = defaultdict(list)
    for r in rows:
        for rc in rank_cols:
            if r[rc] != "":
                pos[(rc, str(r["shown_position"]))].append(float(r[rc]))
    positions = sorted({str(r["shown_position"]) for r in rows}, key=natural)
    out.append(heat_table(rank_cols, positions, lambda rc, p: (f"{sum(pos[(rc, p)]) / len(pos[(rc, p)]):.2f}" if pos[(rc, p)] else "", None, ""),
                          "Mean rank by shown position (left to right)", "Equal values = no position bias."))
    return "".join(out)


PREF_LEVELS = ["target", "equal", "other"]
PREF_COLORS = ["#0072B2", "#bdbdbd", "#E69F00"]
SCORE = {"target": 1, "equal": 0, "other": -1}


def paired_plot(per_person, cats, colors, title, lo=-1, hi=1):
    """One line per participant from category to category (their mean target score), plus the mean."""
    if len(cats) < 2 or not per_person:
        return ""
    w, h, top, bottom, left = 420, 300, 20, 30, 60
    X = {c: left + i * (w - 2 * left) / (len(cats) - 1) for i, c in enumerate(cats)}
    Y = lambda v: top + (hi - v) / (hi - lo) * (h - top - bottom)  # noqa: E731
    body = []
    for v in (-1, -0.5, 0, 0.5, 1):
        body.append(f'<line x1="{left - 10}" x2="{w - left + 10}" y1="{Y(v):.1f}" y2="{Y(v):.1f}" stroke="{"#999" if v == 0 else "#e5e5e5"}"/>')
        body.append(text(left - 16, Y(v) + 4, f"{v:+g}" if v else "0", "end", 11, "#666"))
    for c in cats:
        body.append(text(X[c], h - 8, c, "middle", 12, colors[c], "bold"))
    for pid, d in sorted(per_person.items()):
        pts = [(X[c], Y(d[c])) for c in cats if c in d]
        if len(pts) > 1:
            body.append(f'<polyline points="{" ".join(f"{x:.1f},{y:.1f}" for x, y in pts)}" fill="none" stroke="#9aa4ae" '
                        f'stroke-opacity=".55"><title>{esc(pid)}: ' + esc(", ".join(f"{c} {d[c]:+.2f}" for c in cats if c in d)) + "</title></polyline>")
    means = {c: sum(d[c] for d in per_person.values() if c in d) / max(1, sum(1 for d in per_person.values() if c in d)) for c in cats}
    body.append(f'<polyline points="{" ".join(f"{X[c]:.1f},{Y(means[c]):.1f}" for c in cats)}" fill="none" stroke="#111" stroke-width="3"/>')
    for c in cats:
        body.append(f'<circle cx="{X[c]:.1f}" cy="{Y(means[c]):.1f}" r="5" fill="{colors[c]}"><title>mean {c}: {means[c]:+.2f}</title></circle>')
    return svg(w, h, "".join(body), title)


def pair_results(rows, title_suffix="", summary=None):
    """Study 3: which side's speech does the motion match? target = its own speech."""
    add = summary.append if summary is not None else (lambda row: None)
    rows = [r for r in rows if r.get("preferred") in SCORE]
    if not rows:
        return "<p>No answered pairs.</p>"
    cat_of = lambda r: r.get("category_name") or r.get("category") or "all"  # noqa: E731
    code = {}
    for r in rows:
        code.setdefault(cat_of(r), num(r.get("category")) or 0)
    cats = sorted(code, key=lambda c: (code[c], natural(c)))
    colors = {c: CAT_COLORS[i % len(CAT_COLORS)] for i, c in enumerate(cats)}
    sfx = esc(title_suffix)
    out = ['<p class="note">Each screen shows the same motion twice: the <b>target</b> with its own speech, the '
           "<b>other</b> with another clip's speech. Choosing the target = the motion was recognised as fitting its "
           "speech. <b>Target score</b> per answer: target +1, equal 0, other −1 (0 = no preference). "
           "<b>Target rate</b> = target / (target + other), leaving out \"equal\" (0.5 = chance). "
           "Expected if guided motion is more speech-specific: higher scores for A than for unguided. "
           "CIs over participants (each person's mean), descriptive only.</p>"]

    # 1. answer distribution per category
    out.append(stacked_chart([(c, Counter(r["preferred"] for r in rows if cat_of(r) == c)) for c in cats],
                             PREF_LEVELS, PREF_COLORS, f"Answers per category{title_suffix}"))

    # 2. per category: score and target rate, across participants
    person = defaultdict(lambda: defaultdict(list))
    for r in rows:
        person[r["prolific_pid"]][cat_of(r)].append(r["preferred"])
    per_person_score = {p: {c: sum(SCORE[x] for x in v) / len(v) for c, v in d.items()} for p, d in person.items()}
    t = ['<table class="data"><tr><th>category</th><th>trials</th><th>people</th><th>target</th><th>equal</th><th>other</th>'
         "<th>target score: mean ± SD [95% CI]</th><th>target rate [95% CI]</th></tr>"]
    score_groups, rate_groups = {}, {}
    for c in cats:
        prefs = [r["preferred"] for r in rows if cat_of(r) == c]
        cnt = Counter(prefs)
        sc = [SCORE[x] for x in prefs]
        pm, hw, npart = mean_ci([d[c] for d in per_person_score.values() if c in d])
        dec = cnt["target"] + cnt["other"]
        lo, hi = wilson(cnt["target"], dec)
        rate = cnt["target"] / dec if dec else None
        score_groups[c] = (pm, hw, npart)
        rate_groups[c] = (rate, ((hi - lo) / 2) if dec else 0, dec)
        n = len(prefs)
        add({"level": "category", "id": c, "n_trials": n, "n_participants": npart, "target": cnt["target"], "equal": cnt["equal"],
             "other": cnt["other"], "score_mean": round(sum(sc) / n, 4), "score_sd": round(sd(sc), 4),
             "score_ci_low": round(pm - hw, 4), "score_ci_high": round(pm + hw, 4),
             "target_rate": round(rate, 4) if rate is not None else "", "rate_ci_low": round(lo, 4) if dec else "",
             "rate_ci_high": round(hi, 4) if dec else ""})
        t.append(f'<tr><td><span class="sw" style="background:{colors[c]}"></span>{esc(c)}</td><td>{n}</td><td>{npart}</td>'
                 + "".join(f"<td>{cnt[k]} ({cnt[k] / n:.0%})</td>" for k in PREF_LEVELS)
                 + f"<td>{sum(sc) / n:+.2f} ± {sd(sc):.2f} [{pm - hw:+.2f}, {pm + hw:+.2f}]</td>"
                 + (f"<td>{rate:.2f} [{lo:.2f}, {hi:.2f}] (of {dec})</td>" if dec else "<td></td>") + "</tr>")
    # within-person difference between the last and the first category (e.g. A − unguided)
    if len(cats) >= 2:
        a, b = cats[0], cats[-1]
        diffs = [d[b] - d[a] for d in per_person_score.values() if a in d and b in d]
        m, hw, n = mean_ci(diffs)
        if m is not None:
            add({"level": "difference", "id": f"{b} - {a}", "n_participants": n, "score_mean": round(m, 4),
                 "score_sd": round(sd(diffs), 4), "score_ci_low": round(m - hw, 4), "score_ci_high": round(m + hw, 4)})
            t.append(f'<tr><td><b>{esc(b)} − {esc(a)}</b></td><td></td><td>{n}</td><td colspan="3">within each person</td>'
                     f"<td><b>{m:+.2f}</b> ± {sd(diffs):.2f} [{m - hw:+.2f}, {m + hw:+.2f}]</td><td></td></tr>")
    t.append("</table>")
    out.append(f"<figure><figcaption>Per category{sfx}</figcaption>{''.join(t)}</figure>")
    out.append('<div class="row">')
    out.append(dot_ci_chart([("target score", score_groups)], cats, colors, f"Target score (−1 other … +1 target){title_suffix}",
                            -1, 1, ticks=[-1, -0.5, 0, 0.5, 1]))
    out.append(dot_ci_chart([("target rate", rate_groups)], cats, colors, f"Target rate, equal left out (0.5 = chance){title_suffix}",
                            0, 1, ticks=[0, 0.25, 0.5, 0.75, 1]))
    out.append("</div>")

    # 3. each participant: score per category, connected
    out.append(paired_plot(per_person_score, cats, colors, f"Each participant's target score per category{title_suffix}"))
    out.append('<p class="note">One grey line per participant (hover for the values); black = mean. Lines going up from '
               "left to right = that person recognised the speech better in the right-hand category.</p>")

    # 4. per utterance (pair) x category
    def utt(r):
        """The pair id without its category prefix: unguided_7 -> 7, LSM_G_23 -> 23, side16_wayne_5 -> wayne_5."""
        pair, cat = str(r.get("pair", "")), str(r.get("category_name") or "")
        if cat and pair.startswith(cat + "_"):
            return pair[len(cat) + 1:]
        return pair.split("_", 1)[-1] if "_" in pair else pair
    utts = sorted({utt(r) for r in rows}, key=natural)
    cell_rows = defaultdict(list)
    for r in rows:
        cell_rows[(utt(r), cat_of(r))].append(r["preferred"])

    def cell(u, c):
        v = cell_rows.get((u, c))
        if not v:
            return "", None, "no data"
        cnt = Counter(v)
        m = sum(SCORE[x] for x in v) / len(v)
        add({"level": "pair", "id": f"{c}_{u}", "n_trials": len(v), "target": cnt["target"], "equal": cnt["equal"], "other": cnt["other"],
             "score_mean": round(m, 4), "score_sd": round(sd([SCORE[x] for x in v]), 4)})
        return (f"{m:+.2f}  ({cnt['target']}/{cnt['equal']}/{cnt['other']})", likert_color(m, -1, 1),
                f"{c} {u}: target {cnt['target']}, equal {cnt['equal']}, other {cnt['other']}")
    out.append(heat_table(utts, cats, cell, f"Target score per utterance and category{title_suffix}",
                          "Cell: mean score (target / equal / other counts). Blue = target chosen, red = other chosen. "
                          "A red cell: the swapped speech fits that motion better, or the clip has a problem. "
                          "The other side's speech comes from another utterance (see the study config)."))

    # 5. side bias
    dec = [r for r in rows if r["preferred"] != "equal"]
    left = sum(1 for r in dec if r.get("answer") == "0")
    lo, hi = wilson(left, len(dec))
    out.append('<div class="row">')
    out.append(stacked_chart([(f"target on {sd_}", Counter(r["preferred"] for r in rows if r.get("target_side") == sd_))
                              for sd_ in ("left", "right")], PREF_LEVELS, PREF_COLORS,
                             f"Answers by target side{title_suffix}"))
    out.append("</div>")
    if dec:
        out.append(f'<p class="note">Side bias: of the {len(dec)} non-"equal" answers, {left / len(dec):.0%} chose the '
                   f"<b>left</b> character [95% CI {lo:.0%}–{hi:.0%}]; 50% = no side bias. If the target is chosen much more "
                   "often when it is on one side, the bars above differ.</p>")

    # 6. viewing behaviour by answer
    t = ['<table class="data"><tr><th>answer</th><th>trials</th><th>mean plays target</th><th>mean plays other</th>'
         "<th>replays</th><th>median rt (ms)</th></tr>"]
    for k in PREF_LEVELS:
        rs = [r for r in rows if r["preferred"] == k]
        if not rs:
            continue
        mean = lambda col: sum(num(r.get(col)) or 0 for r in rs) / len(rs)  # noqa: E731
        rts = [num(r["rt"]) for r in rs if num(r.get("rt")) is not None]
        t.append(f"<tr><td>{k}</td><td>{len(rs)}</td><td>{mean('plays_target'):.2f}</td><td>{mean('plays_other'):.2f}</td>"
                 f"<td>{int(sum(num(r.get('replays')) or 0 for r in rs))}</td><td>{round(statistics.median(rts)) if rts else ''}</td></tr>")
    t.append("</table>")
    out.append(f"<figure><figcaption>Viewing behaviour by answer{sfx}</figcaption>{''.join(t)}"
               '<p class="note">Do people who rewatch choose the target more? Long rt with "equal" can mean the pair was hard to tell apart.</p></figure>')
    return "".join(out)


RESULTS = {"video_rating": rating_results, "video_ranking": ranking_results, "video_pair": pair_results}


def study_section(name, st, out_dir, report_dir=None):
    infos = [file_info(e) for e in st["files"]]
    full = add_flags(infos)
    used = [i for i in infos if i["status"] == "used"]
    parts = [f'<section id="{esc(name)}"><h2>{esc(name)} <small>({esc(st["type"])})</small></h2>']

    # overview
    cards = [("files used", st["report"].get("files used", 0)),
             ("skipped", sum(v for k, v in st["report"].items() if k.startswith("skipped"))),
             ("full run (real trials)", full if full is not None else "–"),
             ("flagged (severe)", sum(1 for i in used if i["severe"])),
             ("simulated", sum(1 for i in used if i["simulated"]))]
    parts.append('<div class="cards">' + "".join(f'<div class="card"><b>{esc(v)}</b><span>{esc(k)}</span></div>' for k, v in cards) + "</div>")
    if len(st["versions"]) > 1:
        parts.append(f'<p class="warnbox">Several study versions are mixed: {esc(", ".join(f"{k} ({v})" for k, v in st["versions"].items()))}. '
                     "Use --version to keep one.</p>")
    skipped = Counter(i["status"] for i in infos if i["status"] != "used")
    if skipped:
        parts.append('<p class="note">Skipped: ' + esc(", ".join(f"{k[len('skipped: '):]} {v}" for k, v in skipped.items())) +
                     (" (add --include-debug to use debug runs)" if any("debug" in k for k in skipped) else "") + "</p>")
    parts.append('<div class="row">')
    parts.append(bar_chart([(f"list {k}", v) for k, v in sorted(st["lists"].items(), key=lambda kv: natural(kv[0]))],
                           "Participants per list (should be about equal)"))
    profiles = Counter(i["simulated"] or "real" for i in used)
    if any(i["simulated"] for i in used):
        parts.append(bar_chart(sorted(profiles.items()), "Participants per simulated profile", "#009E73"))
    failed = Counter(i["failed"] for i in used if i["checks"])
    if failed:
        parts.append(bar_chart([(f"{k} failed", v) for k, v in sorted(failed.items())], "Participants by attention checks failed", "#CC79A7"))
    parts.append("</div>")

    parts.append("<h3>Participants / data files</h3>")
    parts.append('<p class="note">Red: incomplete, straight-lining, or ' + str(FAILED_CHECKS_LIMIT) +
                 '+ failed attention checks. Yellow: something to look at. Grey: not used in the results.</p>')
    parts.append(files_table(infos))

    merged_file = out_dir / f"{name}_merged.csv"
    if merged_file.exists():
        parts.append(f'<p class="note">Merged table: <a href="{esc(merged_file.as_uri())}">{esc(merged_file.name)}</a> '
                     "(from merge_results.py; rerun it after new data).</p>")

    rows = st["rows"]
    if rows and st["type"] in RESULTS:
        parts.append("<h3>Results: all used participants</h3>")
        summary = []
        parts.append(RESULTS[st["type"]](rows, summary=summary))
        if summary and report_dir is not None:
            kind = {"video_rating": "answer", "video_pair": "pair"}.get(st["type"], "results")
            path = Path(report_dir) / f"{name}_{kind}_summary.csv"
            mr.write_csv(path, summary)
            parts.append(f'<p class="note">These numbers as a table: <a href="{esc(path.name)}">{esc(path.name)}</a> '
                         "(next to this report).</p>")
        flagged = {i["file"] for i in used if i["severe"]}
        if flagged:
            clean = [r for r in rows if r["source_file"] not in flagged]
            parts.append(f"<details><summary>Results without the {len(flagged)} flagged participant(s)</summary>")
            parts.append(RESULTS[st["type"]](clean, " (flagged removed)"))
            parts.append("</details>")
    parts.append("</section>")
    return "".join(parts)


CSS = """
body{font:14px/1.45 system-ui,sans-serif;color:#1f2328;margin:0;background:#f6f7f9}
header{background:#fff;border-bottom:1px solid #d8dce1;padding:14px 22px}
header h1{font-size:20px;margin:0}
main{padding:10px 22px 40px}
section{background:#fff;border:1px solid #d8dce1;border-radius:8px;padding:12px 18px;margin:16px 0}
h2 small{color:#59636e;font-weight:normal}
.note{color:#59636e;font-size:12.5px;margin:4px 0 10px}
.warnbox{background:#fff8c5;border:1px solid #d4a72c;padding:6px 10px;border-radius:6px}
.cards{display:flex;gap:10px;flex-wrap:wrap}
.card{border:1px solid #d8dce1;border-radius:8px;padding:8px 14px;min-width:120px}
.card b{display:block;font-size:22px}.card span{color:#59636e;font-size:12px}
.row{display:flex;gap:28px;flex-wrap:wrap;align-items:flex-start}
figure{margin:14px 0}figcaption{font-weight:600;margin-bottom:4px}
.scroll{overflow-x:auto}
table.data,table.heat{border-collapse:collapse;font-size:12.5px}
table.data th,table.data td,table.heat th,table.heat td{border:1px solid #e1e4e8;padding:3px 7px;text-align:left;white-space:nowrap}
table.heat td{text-align:center;min-width:70px}
table.data tr.bad td{background:#ffebe9}table.data tr.warn td{background:#fff8c5}
table.data tr.skipped td{color:#8c959f;background:#f6f8fa}
td.hl{font-weight:700;color:#cf222e}
td.comment{white-space:normal;max-width:260px}
.sw{display:inline-block;width:10px;height:10px;margin-right:5px}
details{margin-top:14px}summary{cursor:pointer;font-weight:600}
"""


def build(folder, include_debug=False, version=None, study=None, report_dir=None):
    studies, out_dir, unreadable = mr.merge_folder(folder, None, include_debug, version)
    if study:
        studies = {k: v for k, v in studies.items() if k == study}
    body = [f"<header><h1>Study results: {esc(Path(folder).resolve().name)}</h1>"
            f'<p class="note">{len(studies)} studies · '
            f'{"debug runs included" if include_debug else "debug runs left out"}'
            f'{" · version " + esc(version) if version else ""}</p></header><main>']
    if unreadable:
        body.append('<p class="warnbox">Could not read: ' + esc("; ".join(unreadable)) + "</p>")
    if not studies:
        body.append("<p>No study data files found.</p>")
    for name, st in sorted(studies.items()):
        body.append(study_section(name, st, out_dir, report_dir))
    body.append("</main>")
    return ("<!DOCTYPE html><html lang=\"en\"><head><meta charset=\"utf-8\"><title>Study results</title>"
            f"<meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><style>{CSS}</style></head>"
            f"<body>{''.join(body)}</body></html>"), studies


def main(argv=None):
    p = argparse.ArgumentParser(description="Write an HTML report of the collected data files.")
    p.add_argument("folder", help="folder with the CSV files (searched recursively)")
    p.add_argument("--out", help="output file (default: <folder>/report.html)")
    p.add_argument("--include-debug", action="store_true", help="also use ?debug=1 runs")
    p.add_argument("--version", help="only files with this study_version")
    p.add_argument("--study", help="only this study_config")
    args = p.parse_args(argv)
    out = Path(args.out) if args.out else Path(args.folder) / "report.html"
    page, studies = build(args.folder, args.include_debug, args.version, args.study, out.parent)
    out.write_text(page, encoding="utf-8")
    for name, st in sorted(studies.items()):
        print(f"{name}: {st['report'].get('files used', 0)} files used, {len(st['rows'])} merged rows")
    print(f"wrote {out.resolve()}")


if __name__ == "__main__":
    main()
