"""Serve the site and keep its forecast fresh: python pipeline/serve.py [port]

Runs forecast.py at startup if the forecast is over three hours old, then every three hours. If a run
fails (a feed is down), the last forecast stays up and it tries again in 15 minutes.
Listens on this computer only unless HOST is set, for example HOST=0.0.0.0 on a web host.
"""
import functools, http.server, os, subprocess, sys, threading, time
from pathlib import Path
ROOT = Path(__file__).resolve().parent.parent; FILE = ROOT / "web" / "data" / "forecast.json"; EVERY, RETRY = 3 * 3600, 900

class Site(http.server.SimpleHTTPRequestHandler):
    def end_headers(self): self.send_header("Cache-Control", "no-cache"); super().end_headers()
    def log_message(self, *a): pass

class Server(http.server.ThreadingHTTPServer): request_queue_size = 128  # the default of 5 drops files when a few people load the page at once

def refresh():
    while True:
        age = time.time() - FILE.stat().st_mtime if FILE.exists() else EVERY
        if age < EVERY: time.sleep(EVERY - age); continue
        for job in ("satellite.py", "forecast.py"):  # the forecast goes last: its result decides whether to retry
          try: ok = subprocess.run([sys.executable, str(ROOT / "pipeline" / job)], timeout=600).returncode == 0
          except subprocess.TimeoutExpired: ok = False
        print("forecast updated" if ok else "forecast failed; trying again in 15 minutes", flush=True)
        if not ok: time.sleep(RETRY)

if __name__ == "__main__":
    port = int(sys.argv[1] if len(sys.argv) > 1 else os.environ.get("PORT", 8123)); host = os.environ.get("HOST", "127.0.0.1")
    threading.Thread(target=refresh, daemon=True).start(); print(f"http://localhost:{port}", flush=True)
    Server((host, port), functools.partial(Site, directory=str(ROOT / "web"))).serve_forever()
