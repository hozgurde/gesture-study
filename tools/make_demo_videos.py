"""Make placeholder videos so you can test a study before the real videos are hosted.

Two modes:

  python tools/make_demo_videos.py
      Side-by-side demo (old pairwise template): raw_videos/<system>__<clip>.mp4,
      3 systems x 4 clips, with the system/clip name printed on each frame.
      That file-name pattern (system__clip.mp4) is what prepare_stimuli.py expects.

  python tools/make_demo_videos.py --pattern "kyle_{utterance}_{condition}.mp4" \
      --ids 1-30 --conditions unguided A B --out raw_videos/demo_k --audio
      One clip per utterance x condition, named like the real videos, with the utterance and
      condition printed on it (and, with --audio, a different tone per condition).
      Then open  http://localhost:8000/?debug=1&videos=raw_videos/demo_k/

Needs ffmpeg on your PATH.
"""
import argparse
import os
import re
import subprocess
from pathlib import Path

# Some ffmpeg builds (e.g. the Windows ones) have no fontconfig, so drawtext crashes
# without an explicit font. Use the first font found; otherwise leave it to ffmpeg.
# Set DEMO_FONT=/path/to/font.ttf to override.
FONT_CANDIDATES = [
    os.environ.get("DEMO_FONT", ""),
    os.path.join(os.environ.get("WINDIR", "C:/Windows"), "Fonts", "arial.ttf"),  # Windows
    "/System/Library/Fonts/Supplemental/Arial.ttf",                             # macOS
    "/Library/Fonts/Arial.ttf",                                                 # macOS (older)
    "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",                          # Debian/Ubuntu
    "/usr/share/fonts/dejavu/DejaVuSans.ttf",                                   # Fedora
    "/usr/share/fonts/TTF/DejaVuSans.ttf",                                      # Arch
]


def font_option():
    for f in FONT_CANDIDATES:
        if f and Path(f).is_file():
            # ffmpeg filter syntax: forward slashes, and escape ':' (e.g. a drive letter).
            return "fontfile='" + Path(f).as_posix().replace(":", "\\:") + "':"
    return ""


FONT = font_option()
COLORS = ["0x2d4a3e", "0x3e2d4a", "0x4a3e2d", "0x2d3e4a", "0x4a2d3e", "0x3e4a2d"]
TONES_HZ = [330, 440, 554, 660, 784, 880]


def safe_label(text):
    """drawtext needs escaping for many characters; keep labels to plain ones."""
    return re.sub(r"[^A-Za-z0-9 _.-]", "_", text)


def parse_ids(text):
    """'1-30' or '1,2,5-9' -> list of ints."""
    ids = []
    for part in text.split(","):
        part = part.strip()
        if not part:
            continue
        if "-" in part:
            a, b = part.split("-", 1)
            ids.extend(range(int(a), int(b) + 1))
        else:
            ids.append(int(part))
    return ids


def run(cmd):
    subprocess.run(cmd, check=True)


def make_pairwise_demo(out):
    systems = {"GT": "0x2d4a3e", "ModelA": "0x3e2d4a", "ModelB": "0x4a3e2d"}
    clips = ["clip01", "clip02", "clip03", "clip04"]
    seconds = 4
    out.mkdir(parents=True, exist_ok=True)
    for system, color in systems.items():
        for i, clip in enumerate(clips):
            speed = 80 + 40 * i
            vf = (
                f"drawbox=x='240+150*sin(t*{speed}/60)':y='180+90*cos(t*{speed}/45)':w=30:h=30:color=white:t=fill,"
                f"drawtext={FONT}text='{system}  {clip}':fontcolor=white:fontsize=34:x=20:y=20,"
                f"drawtext={FONT}text='%{{pts\\:hms}}':fontcolor=white@0.7:fontsize=24:x=20:y=320"
            )
            dst = out / f"{system}__{clip}.mp4"
            run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-y",
                 "-f", "lavfi", "-i", f"color=c={color}:s=640x480:r=30:d={seconds}",
                 "-vf", vf, "-c:v", "libx264", "-pix_fmt", "yuv420p", str(dst)])
            print("wrote", dst)


def make_pattern_demo(pattern, ids, conditions, out, seconds, audio):
    if "{utterance}" not in pattern or "{condition}" not in pattern:
        raise SystemExit("--pattern must contain {utterance} and {condition}")
    out.mkdir(parents=True, exist_ok=True)
    for ci, cond in enumerate(conditions):
        for u in ids:
            dst = out / pattern.replace("{utterance}", str(u)).replace("{condition}", cond)
            label = safe_label(f"utterance {u}   {cond}")
            vf = (
                f"drawbox=x='300+200*sin(t*2)':y='240+100*cos(t*3)':w=30:h=30:color=white:t=fill,"
                f"drawtext={FONT}text='{label}':fontcolor=white:fontsize=40:x=(w-text_w)/2:y=40,"
                f"drawtext={FONT}text='%{{pts\\:hms}}':fontcolor=white@0.7:fontsize=24:x=20:y=h-50"
            )
            cmd = ["ffmpeg", "-hide_banner", "-loglevel", "error", "-y",
                   "-f", "lavfi", "-i", f"color=c={COLORS[ci % len(COLORS)]}:s=640x480:r=30:d={seconds}"]
            if audio:
                cmd += ["-f", "lavfi", "-i", f"sine=frequency={TONES_HZ[ci % len(TONES_HZ)]}:duration={seconds}"]
            cmd += ["-vf", vf, "-c:v", "libx264", "-pix_fmt", "yuv420p", "-movflags", "+faststart"]
            cmd += ["-c:a", "aac", "-b:a", "96k", "-af", "volume=0.2", "-shortest"] if audio else ["-an"]
            run(cmd + [str(dst)])
    print(f"wrote {len(ids) * len(conditions)} clips to {out.as_posix()}/")


def main():
    p = argparse.ArgumentParser(description="Make placeholder videos for testing.")
    p.add_argument("--pattern", help='file name with {utterance} and {condition}, e.g. "kyle_{utterance}_{condition}.mp4"')
    p.add_argument("--ids", default="1-30", help="utterance numbers, e.g. 1-30 or 1,2,5-9 (with --pattern)")
    p.add_argument("--conditions", nargs="+", default=["unguided", "A", "B"], help="condition names (with --pattern)")
    p.add_argument("--out", help="output folder (default: raw_videos, or raw_videos/demo with --pattern)")
    p.add_argument("--seconds", type=float, default=4, help="clip length (with --pattern)")
    p.add_argument("--audio", action="store_true", help="add a quiet tone, one pitch per condition (with --pattern)")
    args = p.parse_args()

    if args.pattern:
        make_pattern_demo(args.pattern, parse_ids(args.ids), args.conditions,
                          Path(args.out or "raw_videos/demo"), args.seconds, args.audio)
    else:
        make_pairwise_demo(Path(args.out or "raw_videos"))


if __name__ == "__main__":
    main()
