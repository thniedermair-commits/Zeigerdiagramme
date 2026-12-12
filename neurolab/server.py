"""NeuroLab – lokaler Server.

Start:  python server.py   (öffnet automatisch http://127.0.0.1:8765)
Nur Python-Standardbibliothek + PyTorch, keine Web-Frameworks nötig.
"""
import argparse
import json
import os
import sys
import threading
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

# Fehlende Metal-Operationen automatisch auf der CPU ausführen statt abzubrechen
os.environ.setdefault("PYTORCH_ENABLE_MPS_FALLBACK", "1")

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from trainer import Trainer  # noqa: E402

STATIC = os.path.join(HERE, "static")
TYPES = {".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8",
         ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml"}
trainer: Trainer = None


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):  # Konsole ruhig halten
        pass

    def _json(self, obj, code=200):
        body = json.dumps(obj, separators=(",", ":")).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def _body(self):
        n = int(self.headers.get("Content-Length") or 0)
        return json.loads(self.rfile.read(n) or b"{}")

    def do_GET(self):
        url = urlparse(self.path)
        if url.path == "/api/state":
            known = int(parse_qs(url.query).get("viz", ["-1"])[0])
            return self._json(trainer.public_state(known))
        if url.path == "/api/info":
            return self._json(trainer.info())
        name = "index.html" if url.path in ("/", "") else url.path.lstrip("/").removeprefix("static/")
        path = os.path.normpath(os.path.join(STATIC, name))
        if not path.startswith(STATIC) or not os.path.isfile(path):
            return self._json({"error": "nicht gefunden"}, 404)
        with open(path, "rb") as f:
            body = f.read()
        self.send_response(200)
        self.send_header("Content-Type", TYPES.get(os.path.splitext(path)[1], "application/octet-stream"))
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self):
        try:
            route = urlparse(self.path).path
            if route == "/api/start":
                trainer.start(self._body())
                return self._json({"ok": True})
            if route == "/api/stop":
                trainer.stop()
                return self._json({"ok": True})
            if route == "/api/pause":
                return self._json({"paused": trainer.toggle_pause()})
            if route == "/api/save":
                return self._json({"file": trainer.save()})
            if route == "/api/predict":
                return self._json(trainer.predict(self._body()))
            return self._json({"error": "unbekannt"}, 404)
        except Exception as e:
            return self._json({"error": str(e)}, 400)


def main():
    global trainer
    ap = argparse.ArgumentParser(description="NeuroLab – neuronale Netze live trainieren und verstehen")
    ap.add_argument("--port", type=int, default=8765)
    ap.add_argument("--no-browser", action="store_true")
    args = ap.parse_args()
    trainer = Trainer(HERE)
    srv = ThreadingHTTPServer(("127.0.0.1", args.port), Handler)
    url = f"http://127.0.0.1:{args.port}"
    print(f"NeuroLab läuft auf {url}  |  Rechengerät: {trainer.device_name}  |  Beenden mit Strg+C")
    if not args.no_browser:
        threading.Timer(0.8, lambda: webbrowser.open(url)).start()
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        print("\nBeendet.")
        trainer.stop()


if __name__ == "__main__":
    main()
