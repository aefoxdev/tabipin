#!/usr/bin/env python3
"""
TabiPin — Smart Travel Diary & Interactive Map Guide Server
Serves the mobile-first PWA from ./public and persists living trip data to ./data/trip.json.
"""

import http.server
import json
import os
import socketserver
import sys
import urllib.error
import urllib.request
from pathlib import Path
from urllib.parse import urlparse

ROOT_DIR = Path(__file__).resolve().parent
PUBLIC_DIR = ROOT_DIR / "public"
DATA_FILE = ROOT_DIR / "data" / "trip.json"
DEFAULT_PORT = int(os.environ.get("PORT", "8765"))


def read_trip_data():
    if not DATA_FILE.exists():
        return {"error": "trip.json not found"}
    with open(DATA_FILE, "r", encoding="utf-8") as f:
        return json.load(f)


def write_trip_data(payload):
    DATA_FILE.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = DATA_FILE.with_suffix(".tmp")
    with open(tmp_path, "w", encoding="utf-8") as f:
        json.dump(payload, f, ensure_ascii=False, indent=2)
    os.replace(tmp_path, DATA_FILE)
    public_data = PUBLIC_DIR / "data" / "trip.json"
    public_data.parent.mkdir(parents=True, exist_ok=True)
    with open(public_data, "w", encoding="utf-8") as f:
        json.dump(payload, f, ensure_ascii=False, indent=2)


class TabiPinHandler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(PUBLIC_DIR), **kwargs)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store, must-revalidate")
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, PUT, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        super().end_headers()

    def do_OPTIONS(self):
        self.send_response(204)
        self.end_headers()

    def _send_json(self, status, data):
        body = json.dumps(data, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        parsed = urlparse(self.path)
        if parsed.path == "/api/trip":
            try:
                data = read_trip_data()
                self._send_json(200, data)
            except Exception as e:
                self._send_json(500, {"error": str(e)})
            return

        if parsed.path == "/api/health":
            self._send_json(200, {"status": "ok", "app": "TabiPin"})
            return

        super().do_GET()

    def do_POST(self):
        parsed = urlparse(self.path)
        content_length = int(self.headers.get("Content-Length", 0))
        raw_body = self.rfile.read(content_length) if content_length > 0 else b"{}"

        if parsed.path == "/api/trip":
            try:
                payload = json.loads(raw_body.decode("utf-8"))
                if not isinstance(payload, dict) or "pins" not in payload:
                    self._send_json(400, {"error": "Invalid trip payload"})
                    return
                write_trip_data(payload)
                self._send_json(200, {"ok": True, "saved": True})
            except Exception as e:
                self._send_json(500, {"error": str(e)})
            return

        if parsed.path == "/api/gemini-parse":
            try:
                req_data = json.loads(raw_body.decode("utf-8"))
                api_key = req_data.get("apiKey") or os.environ.get("GEMINI_API_KEY", "")
                if not api_key:
                    self._send_json(400, {"error": "Gemini API anahtarı gerekli."})
                    return

                gemini_payload = req_data.get("payload")
                if not gemini_payload:
                    self._send_json(400, {"error": "Eksik istek verisi."})
                    return

                url = "https://generativelanguage.googleapis.com/v1/interactions"
                body_bytes = json.dumps(gemini_payload).encode("utf-8")
                req = urllib.request.Request(
                    url,
                    data=body_bytes,
                    headers={
                        "Content-Type": "application/json",
                        "x-goog-api-key": api_key,
                    },
                    method="POST",
                )
                with urllib.request.urlopen(req, timeout=60) as resp:
                    resp_body = resp.read().decode("utf-8")
                    self._send_json(200, json.loads(resp_body))
            except urllib.error.HTTPError as he:
                err_text = he.read().decode("utf-8", errors="replace")
                self._send_json(he.code, {"error": f"Gemini API hatası ({he.code})", "detail": err_text})
            except Exception as e:
                self._send_json(500, {"error": str(e)})
            return

        self._send_json(404, {"error": "Not found"})

    def log_message(self, format, *args):
        sys.stderr.write(f"[TabiPin] {self.address_string()} - {format % args}\n")


class ReusableTCPServer(socketserver.TCPServer):
    allow_reuse_address = True


def main():
    port = DEFAULT_PORT
    if len(sys.argv) > 1:
        try:
            port = int(sys.argv[1])
        except ValueError:
            pass

    with ReusableTCPServer(("0.0.0.0", port), TabiPinHandler) as httpd:
        print(f"TabiPin running at http://localhost:{port}")
        print(f"Data file: {DATA_FILE}")
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            print("\nTabiPin server stopped.")


if __name__ == "__main__":
    main()
