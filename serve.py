#!/usr/bin/env python3
"""Lokaler Entwicklungsserver mit den richtigen MIME-Typen für Module/WASM.

Service Worker brauchen http(s); localhost gilt als sicherer Kontext.
"""
import argparse
import functools
import http.server
import pathlib

class Handler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {
        **http.server.SimpleHTTPRequestHandler.extensions_map,
        ".js": "text/javascript",
        ".mjs": "text/javascript",
        ".webmanifest": "application/manifest+json",
        ".wasm": "application/wasm",
        ".bin": "application/octet-stream",
    }

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=8080)
    args = parser.parse_args()
    root = pathlib.Path(__file__).resolve().parent
    handler = functools.partial(Handler, directory=str(root))
    with http.server.ThreadingHTTPServer(("127.0.0.1", args.port), handler) as server:
        print(f"Handy Web: http://localhost:{args.port}")
        server.serve_forever()

if __name__ == "__main__":
    main()
