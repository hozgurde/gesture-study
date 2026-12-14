"""Serve the study site locally AND let simulate.html save the simulated data files to a folder.

Usage (from the repo root):
  python tools/serve_sim.py                     # http://localhost:8000/simulate.html -> results/sim/
  python tools/serve_sim.py --out results/sim2 --port 8001

Like `python -m http.server`, plus one thing: POST /__sim_save?name=<file>.csv writes the
request body to <out>/<file>.csv. simulate.html uses it when no folder was chosen (and falls
back to downloading when the site is served some other way). Listens on 127.0.0.1 only.
"""
import argparse
import functools
import re
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

ROOT = Path(__file__).resolve().parent.parent
SAFE_NAME = re.compile(r"^[A-Za-z0-9_.-]+\.csv$")
MAX_BYTES = 20 * 1024 * 1024


class Handler(SimpleHTTPRequestHandler):
    out_dir = None

    def do_POST(self):
        u = urlparse(self.path)
        if u.path != "/__sim_save":
            self.send_error(404)
            return
        name = (parse_qs(u.query).get("name") or [""])[0]
        length = int(self.headers.get("Content-Length") or 0)
        if not SAFE_NAME.match(name) or ".." in name or not 0 < length <= MAX_BYTES:
            self.send_error(400, "bad file name or size")
            return
        body = self.rfile.read(length)
        self.out_dir.mkdir(parents=True, exist_ok=True)
        (self.out_dir / name).write_bytes(body)
        self.send_response(200)
        self.send_header("Content-Type", "text/plain")
        self.end_headers()
        self.wfile.write(f"saved {name}".encode())

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")  # always the current study files
        super().end_headers()


def main(argv=None):
    p = argparse.ArgumentParser(description="Serve the site and save simulated data files.")
    p.add_argument("--port", type=int, default=8000)
    p.add_argument("--out", default="results/sim", help="folder for the data files (default: results/sim)")
    args = p.parse_args(argv)
    out = Path(args.out)
    Handler.out_dir = out if out.is_absolute() else ROOT / out
    handler = functools.partial(Handler, directory=str(ROOT))
    server = ThreadingHTTPServer(("127.0.0.1", args.port), handler)
    print(f"Open http://localhost:{args.port}/simulate.html  (data files -> {Handler.out_dir})")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
