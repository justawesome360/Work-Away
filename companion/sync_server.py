#!/usr/bin/env python3
"""Work & Away history sync for a single user."""
import argparse
import hashlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import re
import secrets
import sqlite3

MAX_BYTES = 32 * 1024 * 1024
DEVICE_LIMIT = 32
DEVICE_PATH = re.compile(r"/sync/([a-z0-9-]{1,64})", re.ASCII)
TOKEN_PATTERN = re.compile(r"[!-~]{24,256}", re.ASCII)


def create_server(host, port, database, token):
    if not TOKEN_PATTERN.fullmatch(token):
        raise ValueError("Set WORK_AND_AWAY_SYNC_TOKEN to a random token of at least 24 characters.")
    with sqlite3.connect(database) as db:
        db.execute("PRAGMA journal_mode=WAL")
        db.execute("CREATE TABLE IF NOT EXISTS devices (id TEXT PRIMARY KEY, revision TEXT, body BLOB)")

    class Handler(BaseHTTPRequestHandler):
        def setup(self):
            self.request.settimeout(25)
            super().setup()

        def authorized(self):
            presented = self.headers.get("Authorization", "").encode("utf-8")
            valid = secrets.compare_digest(presented, ("Bearer " + token).encode("ascii"))
            if not valid:
                self.send_error(401)
            return valid

        def reply(self, status, body=b"", revision=None):
            self.send_response(status)
            self.send_header("Content-Type", "application/json")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(len(body)))
            if revision:
                self.send_header("ETag", f'"{revision}"')
            self.end_headers()
            if body:
                self.wfile.write(body)

        def do_GET(self):
            if not self.authorized():
                return
            with sqlite3.connect(database) as db:
                if self.path == "/sync":
                    records = db.execute("SELECT id, revision FROM devices ORDER BY id").fetchall()
                    index = {"devices": [{"id": key, "revision": revision} for key, revision in records]}
                    self.reply(200, json.dumps(index).encode("utf-8"))
                    return
                match = DEVICE_PATH.fullmatch(self.path)
                row = db.execute("SELECT revision, body FROM devices WHERE id = ?", (match[1],)).fetchone() if match else None
            if row:
                revision, body = row
                self.reply(200, body, revision)
            else:
                self.send_error(404)

        def do_PUT(self):
            if not self.authorized():
                return
            match = DEVICE_PATH.fullmatch(self.path)
            if not match:
                self.send_error(404)
                return
            sizes = self.headers.get_all("Content-Length", [])
            size = int(sizes[0]) if len(sizes) == 1 and re.fullmatch(r"[0-9]{1,9}", sizes[0]) else 0
            if not 0 < size <= MAX_BYTES:
                self.send_error(413)
                return
            if self.headers.get_content_type() != "application/json" or self.headers.get("Transfer-Encoding"):
                self.send_error(415)
                return
            try:
                body = self.rfile.read(size)
                if len(body) != size:
                    raise ValueError("Incomplete request")
                snapshot = json.loads(body)
                if not isinstance(snapshot, dict) or snapshot.get("format") != "five-minute-web-timer" or snapshot.get("version") != 3:
                    raise ValueError("Unsupported snapshot")
                if not all(isinstance(snapshot.get(key), list) for key in ("sessions", "edits", "categories", "notes")):
                    raise ValueError("Incomplete snapshot")
            except (ValueError, RecursionError, OSError):
                self.send_error(400)
                return
            revision = hashlib.sha256(body).hexdigest()
            with sqlite3.connect(database, timeout=15) as db:
                db.execute("BEGIN IMMEDIATE")
                existing = db.execute("SELECT revision FROM devices WHERE id = ?", (match[1],)).fetchone()
                if not existing and db.execute("SELECT count(*) FROM devices").fetchone()[0] >= DEVICE_LIMIT:
                    self.send_error(409, "Device limit reached")
                    return
                if not existing or existing[0] != revision:
                    db.execute("INSERT OR REPLACE INTO devices VALUES (?, ?, ?)", (match[1], revision, body))
            self.reply(204, revision=revision)

        def log_request(self, code="-", size="-"):
            # Avoid putting device identifiers or history in access logs.
            return

    return ThreadingHTTPServer((host, port), Handler)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--listen", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8765)
    parser.add_argument("--database", type=Path, default=Path("work-away-sync.sqlite3"))
    args = parser.parse_args()
    os.umask(0o077)
    with create_server(args.listen, args.port, args.database, os.environ.get("WORK_AND_AWAY_SYNC_TOKEN", "")) as server:
        print(f"Work & Away sync listening on {args.listen}:{server.server_port}", flush=True)
        server.serve_forever()


if __name__ == "__main__":
    main()
