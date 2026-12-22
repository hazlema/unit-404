#!/usr/bin/env python3
"""Serve the app: python3 tools/serve.py [port]. Like python3 -m http.server, plus three headers and the projects.

The first two headers let a page use more than one thread (the browser calls it "cross-origin isolated"), which makes the
Kokoro voices about three times as fast. The third makes the browser ask for changes instead of showing old files.

Projects are files, projects/<name>.u404.json (any other .json in there counts too), and the page (src/shows.js) reads and writes them here:

  GET    /api/projects           { folder, projects: [{ name, changed }] }; `changed` is another text whenever the file is another
  GET    /api/projects/<name>    the file, with `changed` as its ETag
  PUT    /api/projects/<name>    writes it: { changed }
         ...?was=<old name>      the same, and it had this name before: that file goes once the new one is there
  DELETE /api/projects/<name>    removes it

  If-None-Match: *               only when no file has that name yet
  If-Match: "<changed>"          only when the file (with ?was: the old one) is still that one. If not, both answer 412

The profiles (a host and a voice under one name) are one file, projects/profiles.json, that src/cast.js reads and writes:

  GET    /api/profiles           { format, version, profiles: [...] }, with its ETag
  PUT    /api/profiles           writes all of it, with If-Match or If-None-Match as above

And for an agent that makes shows (newsroom.py has the details):

  GET    /api/guide              everything it has to know, as text
  POST   /api/shows              { name, clips: [{ host, text }] } becomes a project, always a new one:
                                 201 { name, open, clips, seconds, notes }, or 400 { error, problems } and nothing is saved

All of that is for this computer. Other computers and other websites get a 403.
"""

import errno
import io
import json
import os
import re
import secrets
import sys
import threading
import unicodedata
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from ipaddress import ip_address
from pathlib import Path
from urllib.parse import parse_qs, quote, unquote

sys.dont_write_bytecode = True  # no __pycache__ beside the tools
import newsroom  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
FOLDER = ROOT / "projects"
ENDING = ".u404.json"
PROFILES = "profiles.json"  # in the same folder, and no project
LIMIT = 64 * 1024 * 1024
ONE_AT_A_TIME = threading.Lock()


class Refused(Exception):
    """An answer that is not the file: status, what to say, and more for the answer."""

    def __init__(self, status, text, **more):
        super().__init__(status, text)
        self.status, self.data = status, {"error": text, **more}


def changed(stat):
    return f"{stat.st_mtime_ns}-{stat.st_size}"


def files():
    """Name -> (path, changed) of every project. What is not in here cannot be read, changed or removed, whatever is asked for."""
    found = {}
    # Ours first. File managers know only the last ending: a copy is "News.u404 (Copy).json", and a new name "Morning.json".
    for file in sorted(os.listdir(FOLDER), key=lambda f: (not f.endswith(ENDING), f)) if FOLDER.is_dir() else []:
        path = FOLDER / file
        try:
            file.encode()  # a name that is no text at all cannot be sent
            if file.lower().endswith(".json") and not file.startswith(".") and file != PROFILES and path.is_file():
                title = file[: -len(ENDING)] if file.endswith(ENDING) else re.sub(r"\.u404(?=\W|$)", "", file[: -len(".json")], flags=re.I)
                title = name = unicodedata.normalize("NFC", title).strip() or "Project"
                n = 2
                while name in found:
                    name, n = f"{title} {n}", n + 1
                found[name] = (path, changed(path.stat()))
        except (UnicodeEncodeError, FileNotFoundError):
            continue
    return found


def check_name(name):
    """For new files. cleanName() in src/project.js makes names that pass."""
    odd = any(c in '/\\:*?"<>|' or unicodedata.category(c) in ("Cc", "Cs") for c in name)
    if odd or not 0 < len(name) <= 60 or name != name.strip() or name[0] == "." or name[-1] == ".":
        raise Refused(400, "A project cannot have that name.")


def write(name, body, was=None, new=False, expected=None):
    known = files()
    old, state = known.get(was or name, (None, None))
    if (new or was) and any(n.lower() == name.lower() and n != was for n in known):
        raise Refused(412, "There is a file with that name.")
    if expected is not None and state != expected:
        raise Refused(412, "The file is not the one it was.")
    if was and not old:
        raise Refused(404, "There is no project with that name.")
    path = known.get(name, (None,))[0]
    if not path:
        check_name(name)
        path = FOLDER / (name + ENDING)
    now = replace(path, body)
    if was and old != path and old.exists():
        if old.samefile(path):  # only capitals differ, and to this file system that is one file: it kept the old spelling
            draft = FOLDER / f".{secrets.token_hex(8)}.tmp"
            os.rename(old, draft)
            os.rename(draft, path)
        else:
            old.unlink()
    return now


def replace(path, body):
    """All of it or nothing."""
    FOLDER.mkdir(parents=True, exist_ok=True)
    draft = FOLDER / f".{secrets.token_hex(8)}.tmp"
    try:
        draft.write_bytes(body)
        now = changed(draft.stat())
        os.replace(draft, path)
    finally:
        draft.unlink(missing_ok=True)
    return now


def studio():
    """What an agent can work with now."""
    shows = sorted((int(state.partition("-")[0]), path) for path, state in files().values())
    cast = newsroom.load(FOLDER / PROFILES, {})
    cast = cast.get("profiles") if isinstance(cast, dict) else None
    return newsroom.Studio(ROOT, cast if isinstance(cast, list) else [], [path for _, path in shows])


class Handler(SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cross-Origin-Opener-Policy", "same-origin")
        self.send_header("Cross-Origin-Embedder-Policy", "credentialless")
        self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    # The files of the app
    def send_head(self):
        if self.path.startswith("/api/"):
            return self.api()
        if self.is_private():
            self.send_error(404, "File not found")
            return None
        return super().send_head()

    def is_private(self):
        """Does this address lead into the projects or the API, however it is spelled?"""
        path = Path(self.translate_path(self.path))
        if path != ROOT and path.relative_to(ROOT).parts[0].lower() == "api":
            return True
        return FOLDER.is_dir() and any(os.path.exists(p) and os.path.samefile(p, FOLDER) for p in (path, *path.parents))

    # The projects
    def do_PUT(self):
        self.send_body(self.api())

    def do_POST(self):
        self.send_body(self.api())

    def do_DELETE(self):
        self.send_body(self.api())

    def send_body(self, answer):
        self.copyfile(answer, self.wfile)

    def api(self):
        try:
            return self.reply(*self.answer())
        except Refused as e:
            return self.reply(e.status, e.data)
        except OSError as e:
            return self.reply(500, {"error": f"The projects folder does not work: {e.strerror}."})

    def log_request(self, code="-", size="-"):
        if self.command == "GET" and self.path == "/api/projects" and str(getattr(code, "value", code)) == "200":
            return  # an open page asks every few seconds
        super().log_request(code, size)

    def reply(self, status, data, etag=None, kind="application/json"):
        body = data if isinstance(data, bytes) else json.dumps(data).encode()
        self.send_response(status)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(body)))
        if etag:
            self.send_header("ETag", f'"{etag}"')
        self.end_headers()
        return io.BytesIO(body)

    def answer(self):
        ours = self.is_ours()
        body = self.read_body(LIMIT if ours else 0)  # first: who is still sending does not hear the answer
        if not ours:
            raise Refused(403, "Projects are only for the app itself, on the computer it runs on.")
        path, _, query = self.path.partition("?")
        reads = self.command in ("GET", "HEAD")
        if path == "/api/guide" and reads:
            return 200, newsroom.guide(studio(), self.address()).encode(), None, "text/markdown; charset=utf-8"
        if path == "/api/shows" and self.command == "POST":
            return self.new_show(body)
        if path == "/api/profiles" and (reads or self.command == "PUT"):
            return self.profiles(body)
        if self.command == "POST" or path == "/api/shows":
            raise Refused(405, f"To make a show, POST it to /api/shows. {self.address()}/api/guide explains how.")
        return self.projects(path, query, body)

    def address(self):
        return f"http://localhost:{self.server.server_port}"  # not 127.0.0.1: to a browser that is another site, with other settings

    def new_show(self, body):
        """An agent's show becomes a project. It never takes the place of another one."""
        try:
            show = json.loads(body if body is not None else "")
        except (ValueError, RecursionError) as e:
            raise Refused(400, "Nothing was saved: that is not JSON.", problems=[str(e)])
        with ONE_AT_A_TIME:
            try:
                project, notes = newsroom.make(show, studio())
            except newsroom.Mistakes as e:
                n = len(e.args[0])
                raise Refused(400, f"Nothing was saved: there {'is 1 thing' if n == 1 else f'are {n} things'} to fix. {self.address()}/api/guide explains it all.", problems=e.args[0])
            project["name"] = name = newsroom.free_name(project["name"], files())
            write(name, json.dumps(project, ensure_ascii=False, indent=1).encode(), new=True)
        lines = [newsroom.seconds(c["text"]) for c in project["clips"]]
        return 201, {"name": name, "open": f"{self.address()}/?show={quote(name)}", "clips": len(lines), "seconds": round(sum(lines) + 0.45 * len(lines)), "notes": notes}

    def profiles(self, body):
        file = FOLDER / PROFILES
        with ONE_AT_A_TIME:
            state = changed(file.stat()) if file.is_file() else None
            if self.command != "PUT":
                return (200, file.read_bytes(), state) if state else (200, {"format": "unit404-profiles", "version": 1, "profiles": []})
            expected = self.headers.get("If-Match")
            if (self.headers.get("If-None-Match") == "*" and state) or (expected and expected.strip('"') != state):
                raise Refused(412, "The file is not the one it was.")
            data = newsroom.parse(body)
            if not isinstance(data, dict) or data.get("format") != "unit404-profiles" or not isinstance(data.get("profiles"), list):
                raise Refused(400, "Those are not Unit 404 profiles.")
            return 200, {"changed": replace(file, body)}

    def projects(self, path, query, body):
        if path == "/api/projects" and self.command in ("GET", "HEAD"):
            return 200, {"folder": str(FOLDER), "projects": [{"name": n, "changed": c} for n, (_, c) in files().items()]}
        if not path.startswith("/api/projects/"):
            raise Refused(404 if self.command in ("GET", "HEAD") else 405, "There is nothing here.")
        try:
            name = unicodedata.normalize("NFC", unquote(path[len("/api/projects/"):], errors="strict"))
            was = parse_qs(query, errors="strict").get("was", [None])[0]
        except ValueError:
            raise Refused(400, "A project cannot have that name.")
        was = was and unicodedata.normalize("NFC", was)
        expected = self.headers.get("If-Match")
        expected = expected and expected.strip('"')
        with ONE_AT_A_TIME:
            if self.command == "PUT":
                self.check_project(body)
                return 200, {"changed": write(name, body, was if was != name else None, self.headers.get("If-None-Match") == "*", expected)}
            file, state = files().get(name, (None, None))
            if not file:
                raise Refused(404, "There is no project with that name.")
            if self.command == "DELETE":
                if expected is not None and state != expected:
                    raise Refused(412, "The file is not the one it was.")
                file.unlink()
                return 200, {}
        with open(file, "rb") as f:
            return 200, f.read(), changed(os.fstat(f.fileno()))

    def is_ours(self):
        """Is it the app that asks, on this computer? A name in Host that is not ours is a website pointing its own name at us."""
        ip = ip_address(self.client_address[0].partition("%")[0])
        host = self.headers.get("Host", "")
        return ((getattr(ip, "ipv4_mapped", None) or ip).is_loopback
                and bool(re.fullmatch(r"(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])(:\d+)?", host, re.I))
                and self.headers.get("Origin", f"http://{host}").lower() == f"http://{host}".lower())

    def read_body(self, limit):
        """The body, or None when it is too long: then it is only taken off the line."""
        length = self.headers.get("Content-Length", "0")
        left = int(length) if length.isdecimal() else 0
        keep, parts = left <= limit, []
        while left > 0 and (part := self.rfile.read(min(left, 1 << 16))):
            left -= len(part)
            if keep:
                parts.append(part)
        return b"".join(parts) if keep and not left else None

    def check_project(self, body):
        if body is None:
            raise Refused(413, "A project can be up to 64 MB.")
        project = newsroom.parse(body)
        if not isinstance(project, dict) or project.get("format") != "unit404-project":
            raise Refused(400, "That is not a Unit 404 project.")


if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8404
    try:
        server = ThreadingHTTPServer(("", port), partial(Handler, directory=str(ROOT)))
    except OSError as e:
        if e.errno != errno.EADDRINUSE:
            raise
        sys.exit(f"Port {port} is taken, most likely by this app, started before. Stop that one first (Ctrl+C in its window), then start again.")
    print(f"Unit 404 broadcast is at http://localhost:{server.server_port} (Ctrl+C stops it)", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print()
