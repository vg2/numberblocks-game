#!/usr/bin/env python3
"""Tiny static server for Magic Mirror Numbers.

Binds to 0.0.0.0:8765 by default so the tablet can reach it over the local
network or a tailnet. Sends no-store headers so a refresh always picks up the
latest game files (offline support is handled separately by sw.js).
"""
import argparse
import functools
import http.server
import os


class GameRequestHandler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-store, max-age=0")
        self.send_header("Pragma", "no-cache")
        self.send_header("Expires", "0")
        super().end_headers()


class GameServer(http.server.ThreadingHTTPServer):
    allow_reuse_address = True
    daemon_threads = True


def main():
    parser = argparse.ArgumentParser(description="Serve Magic Mirror Numbers.")
    parser.add_argument("--port", type=int, default=8765, help="port to listen on (default: 8765)")
    parser.add_argument("--bind", default="0.0.0.0", help="address to bind (default: 0.0.0.0)")
    args = parser.parse_args()

    root = os.path.dirname(os.path.abspath(__file__))
    handler = functools.partial(GameRequestHandler, directory=root)
    with GameServer((args.bind, args.port), handler) as httpd:
        print(f"Serving Magic Mirror Numbers on http://{args.bind}:{args.port}", flush=True)
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
