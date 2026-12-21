#!/usr/bin/env python3
"""Serve the app: python3 tools/serve.py [port]. Like python3 -m http.server, plus three headers.

The first two let a page use more than one thread (the browser calls it "cross-origin isolated"), which makes the
Kokoro voices about three times as fast. The third makes the browser ask for changes instead of showing old files.
"""

import sys
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer, test
from pathlib import Path


class Handler(SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cross-Origin-Opener-Policy", "same-origin")
        self.send_header("Cross-Origin-Embedder-Policy", "credentialless")
        self.send_header("Cache-Control", "no-cache")
        super().end_headers()


if __name__ == "__main__":
    root = str(Path(__file__).resolve().parent.parent)
    test(partial(Handler, directory=root), ThreadingHTTPServer, port=int(sys.argv[1]) if len(sys.argv) > 1 else 8404)
