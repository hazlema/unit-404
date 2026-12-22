"""For an agent that writes shows. serve.py answers GET /api/guide with guide(): who and what there is, and how a good line is
written. POST /api/shows brings a show in the simple form explained there, and make() turns it into a project of the app.

The person has the last word: they open the show, work on the timing and export it. So an agent only ever adds shows.
"""

import json
import random
import re
import unicodedata
from collections import Counter
from difflib import get_close_matches
from pathlib import Path

FACTS = json.loads((Path(__file__).parent / "facts.json").read_text(encoding="utf-8"))  # made from src/ by facts.mjs
TAG = re.compile(r"<\s*(/?)\s*([a-z]+(?:[ _-][a-z]+)?)(?:\s*[:=]?\s*(\d+))?\s*/?>", re.I)  # as in src/inflect.js
LONGEST, MOST = 2000, 200  # characters in a line (the script box takes no more), clips in a show
SHOW = {"name": str, "clips": list, "host": str, "background": str, "palette": str, "glitch": (int, float)}
CLIP = {"text": str, "host": str, "voice": str, "background": str, "palette": str, "glitch": (int, float)}
MEANT = {"shout": "loud", "yell": "loud", "scream": "loud", "quiet": "soft", "break": "short pause", "beat": "short pause", "silence": "long pause",
         "deadpan": "flat", "question": "rise", "emphasis": "loud", "singing": "bounce", "murmur": "whisper", "camera": "zoom"}


class Mistakes(Exception):
    """What has to be fixed before this can be a show: a list of sentences."""


def fold(name):
    return re.sub(r"[\W_]+", "", unicodedata.normalize("NFKC", str(name)).lower())


def parse(text, other=None):
    try:
        return json.loads(text)
    except (TypeError, ValueError, RecursionError):
        return other


def load(path, other):
    try:
        return parse(path.read_bytes(), other)
    except OSError:
        return other


def about_background(path):
    """What it looks like: the comment under the title of the file, when there is one."""
    lines = []
    try:
        for line in path.read_text(encoding="utf-8", errors="replace").splitlines()[1:]:
            if not line.startswith("//") or len(lines) == 3:
                break
            lines.append(line[2:].strip().replace("|", "/"))
    except OSError:
        pass
    return " ".join(lines)[:300]


def did_you_mean(word, names):
    near = get_close_matches(str(word).lower(), [n.lower() for n in names], 1, 0.6)
    return next((f" Did you mean {n!r}?" for n in names if near and n.lower() == near[0]), "")


class Studio:
    """What there is to work with, at this moment. `shows`: the project files, the oldest first."""

    def __init__(self, root, profiles, shows):
        self.hosts = [h for h in load(root / "avatars" / "index.json", []) if isinstance(h, dict) and "file" in h and "name" in h]
        self.backgrounds = {p.name: about_background(p) for p in sorted((root / "backgrounds").glob("*.glsl"))}  # file -> what it looks like
        self.voices = {}  # id -> { name, group }
        for engine in FACTS["engines"]:
            folder = root / "voice" / engine["dir"]
            names = load(folder / "config.json" if engine["dir"] else folder / "assets" / "config.json", {}).get("voices", [])
            for name in names:
                sex = {"f_": ", women", "m_": ", men"}.get(name[1:3], "")
                self.voices[engine["prefix"] + name] = {"name": self.title(name), "group": engine["label"] + sex}
        for name in FACTS["sam"]:
            self.voices[name] = {"name": name, "group": "SAM, a talking computer from 1982"}
        self.profiles = [p for p in profiles if isinstance(p, dict) and all(isinstance(p.get(k), str) and p[k].strip() for k in ("name", "avatar", "voice"))]
        self.usual = self.habits(shows)

    @staticmethod
    def title(name):
        name = re.sub(r"^[a-z]{2}_", "", name)
        return name.capitalize() if len(name) > 2 else name

    @staticmethod
    def habits(shows):
        """Host file -> the voice it has in the newest show it is in (when there are several: mostly), with the sliders it had last."""
        usual = {}
        for show in (load(path, {}) for path in shows):
            count, last = {}, {}
            for clip in show.get("clips", []) if isinstance(show, dict) and isinstance(show.get("clips"), list) else []:
                look = clip.get("look") if isinstance(clip, dict) else None
                if isinstance(look, dict) and isinstance(look.get("avatar"), str) and isinstance(look.get("voice"), str):
                    count.setdefault(look["avatar"], Counter())[look["voice"]] += 1
                    last[look["avatar"], look["voice"]] = look
            usual |= {host: last[host, voices.most_common(1)[0][0]] for host, voices in count.items()}
        return usual

    # finding things by name

    def host(self, name):
        """A profile, or else a drawing: (profile or None, file). None when there is no such thing."""
        want = fold(name)
        for p in self.profiles:
            if fold(p["name"]) == want:
                return p, p["avatar"]
        for h in self.hosts:
            if want in (fold(h["name"]), fold(re.sub(r"\(.*?\)", "", h["name"])), fold(Path(h["file"]).stem), fold(h["file"])):
                return None, h["file"]
        return None

    def host_names(self):
        return [p["name"] for p in self.profiles] + [self.short(h) for h in self.hosts]

    @staticmethod
    def short(host):
        return re.sub(r"\s*\(.*?\)", "", host["name"])

    def usual_look(self, file):
        """Whose voice a drawing has when nobody says: a profile's with that drawing, or the one it mostly had so far."""
        same = next((h.get("as") for h in self.hosts if h["file"] == file), None)  # Anna with paper is Anna
        for f in filter(None, (file, same)):
            found = next((p for p in self.profiles if p["avatar"] == f), None) or self.usual.get(f)
            if found and self.speaks(found["voice"]):
                return found
        return None

    def speaks(self, voice):
        return voice in self.voices or voice == "Custom"  # SAM with sliders of its own

    def voice_name(self, voice):
        return self.voices[voice]["name"] if voice in self.voices else "SAM" if self.speaks(voice) else "SAM, as its own is not installed"

    def voice(self, name):
        want = fold(name)
        return next((i for i, v in self.voices.items() if want in (fold(v["name"]), fold(i), fold(i.partition(":")[2]))), None)


def settings(voice, look):
    """The part of a look that is the voice: its id and its sliders. Those of `look` when it has that voice, or else the usual ones."""
    own = look if look and look.get("voice") == voice else {}
    number = lambda v, other: v if isinstance(v, (int, float)) and not isinstance(v, bool) else other
    engine = next((e for e in FACTS["engines"] if voice.startswith(e["prefix"])), None)
    if engine:
        sliders = own.get("neural") if isinstance(own.get("neural"), dict) else {}
        return {"voice": voice, "neural": {k: number(sliders.get(k), v) for k, v in engine["defaults"].items()}}
    return {"voice": voice, **{k: number(own.get(k), v) for k, v in FACTS["sam"].get(voice, FACTS["sam"]["Stock SAM"]).items()}}


# ---------------- a line ----------------

def check_text(text):
    """What is wrong with a line, and which of its tags need a neural voice."""
    wrong, voiced, open_tags = [], [], Counter()
    for match in TAG.finditer(text):
        closes, written, number = match[1], match[2], match[3]
        plain = re.sub("[_-]", " ", written.lower())
        name = FACTS["aliases"].get(plain, plain)
        if name == "zoom" and (closes or number in FACTS["zooms"]):
            pass
        elif name == "zoom":
            wrong.append(f"{match[0]} is no zoom: they go from <zoom:1> (all the way out) to <zoom:{max(FACTS['zooms'])}> (a close-up).")
        elif number or not (name == "read" or name in FACTS["pauses"] or name in FACTS["tags"]):
            near = MEANT.get(plain) or next(iter(get_close_matches(plain, [*FACTS["pauses"], "read", *FACTS["tags"]], 1, 0.6)), None)
            wrong.append(f"there is no {match[0]}." + (f" Did you mean <{'/' if closes else ''}{near}>?" if near else ""))
        elif closes and name in FACTS["pauses"]:
            wrong.append(f"{match[0]}: a pause stands on its own and has no end.")
        if name in FACTS["tags"]:
            voiced.append(f"<{name}>")
        if name == "zoom" or name == "read" or name in FACTS["tags"]:
            if closes and not open_tags[name] and not any(match[0] in w for w in wrong):
                wrong.append(f"{match[0]} closes a tag that is not open.")
            open_tags[name] = max(0, open_tags[name] + (-1 if closes else 1))
    bare = TAG.sub(" ", text)
    stray = re.search(r"<[^>]*>?|>", bare)
    if stray:
        wrong.append(f"{stray[0][:40]!r} is no tag, and would be read out.")
    if bare.count("*") % 2:
        wrong.append("there is a * without its partner: emphasis goes *around the words*.")
    if not re.search(r"\w", bare):
        wrong.append("there is nothing to say in it.")
    return wrong, voiced


def seconds(text):
    """About how long it takes to say, going by the shows made so far."""
    names = [FACTS["aliases"].get(p, p) for p in (re.sub("[_-]", " ", m[2].lower()) for m in TAG.finditer(text))]
    bare = TAG.sub(" ", text)
    return 0.9 + 0.32 * len(bare.split()) + 0.7 * len(re.findall(r"[.!?]+", bare)) + sum(FACTS["pauses"][n]["sec"] for n in names if n in FACTS["pauses"])


# ---------------- a show ----------------

def clean_name(name):
    """cleanName() of src/project.js: a name that can be a file name on every system."""
    name = re.sub(r"[\x00-\x1f\x7f-\x9f\s]+", " ", str(name))
    name = re.sub(r"[/\\:|]", "-", re.sub(r" *[:|] +", " - ", name))
    name = unicodedata.normalize("NFC", re.sub(r'[*?"<>\ud800-\udfff]', "", name))
    return re.sub(r"^[ .]+", "", name)[:60].rstrip(" .") or "Untitled show"


def free_name(name, taken):
    used, free, n = {t.lower() for t in taken}, name, 2
    while free.lower() in used:
        free, n = f"{name[: 59 - len(str(n))].rstrip()} {n}", n + 1
    return free


def fields(what, given, known, wrong):
    """The fields of `given` that can be used. Says what is wrong with the others."""
    good = {}
    for key, value in given.items():
        kind = known.get(key)
        if not kind:
            wrong.append(f"{what}there is no field {key!r}.{did_you_mean(key, known)} There are: {', '.join(known)}.")
        elif value is None:
            continue
        elif not isinstance(value, kind) or isinstance(value, bool):
            wrong.append(f"{what}{key!r} has to be {'a list' if kind is list else 'a text' if kind is str else 'a number'}.")
        else:
            good[key] = value
    return good


def make(show, studio):
    """The show as an agent sends it -> (project, remarks). Raises Mistakes with all there is to fix, not only the first thing."""
    if not isinstance(show, dict):
        raise Mistakes(['a show looks like {"name": "...", "clips": [{"host": "...", "text": "..."}]}.'])
    wrong, notes, clips = [], [], []
    top = fields("", show, SHOW, wrong)
    wrong += [f"the show needs {what}." for key, what in (("name", "a name"), ("clips", "clips")) if show.get(key) in (None, "", [])]
    given = top.get("clips", [])
    if len(given) > MOST:
        raise Mistakes([f"that is {len(given)} clips. A show can have {MOST}."])
    for n, raw in enumerate(given, 1):
        at = f"clip {n}: "
        if not isinstance(raw, dict):
            wrong.append(f'{at}it has to look like {{"host": "...", "text": "..."}}.')
            continue
        clip = {**{k: top[k] for k in ("host", "background", "palette", "glitch") if k in top}, **fields(at, raw, CLIP, wrong)}
        text = clip.get("text", "").strip()
        problems, voiced = check_text(text) if text else (["it has no text."] if "text" not in raw or isinstance(raw["text"], str) else [], [])
        if len(text) > LONGEST:
            problems.append(f"its text is {len(text)} characters long, and {LONGEST} is the most. Make it two clips.")
        wrong += [at + p for p in problems]

        # who
        found = studio.host(clip["host"]) if clip.get("host") else None
        if not clip.get("host"):
            if "host" not in raw or raw["host"] in (None, ""):
                wrong.append(f"{at}who says it? It needs a host: {', '.join(studio.host_names())}.")
        elif not found:
            wrong.append(f"{at}there is no host {clip['host']!r}.{did_you_mean(clip['host'], studio.host_names())} There are: {', '.join(studio.host_names())}.")
        profile, file = found or (None, None)
        usual = profile or (studio.usual_look(file) if file else None)
        voice = studio.voice(clip["voice"]) if clip.get("voice") else usual and usual["voice"]
        if clip.get("voice") and not voice:
            names = [v["name"] for v in studio.voices.values()]
            wrong.append(f"{at}there is no voice {clip['voice']!r}.{did_you_mean(clip['voice'], names)} There are: {', '.join(names)}.")
        elif found and not voice:
            wrong.append(f"{at}{clip['host']} has not spoken before, so say with which voice: \"voice\": \"...\".")
        elif voice and not studio.speaks(voice):
            notes.append(f"{at}the voice of {clip['host']} is not installed here, so SAM stands in.")
        if voice and voiced and not any(voice.startswith(e["prefix"]) for e in FACTS["engines"]):
            notes.append(f"{at}{' '.join(dict.fromkeys(voiced))} will do nothing: SAM only knows the pauses, the zooms and <read>.")

        # in front of what
        look = {**settings(voice, usual)} if voice else {}
        pattern = palette = "auto"
        if fold(clip.get("background", "auto")) != "auto":
            pattern = next((b for b in studio.backgrounds if fold(clip["background"]) in (fold(Path(b).stem), fold(b))), None)
            if not pattern:
                names = [Path(b).stem for b in studio.backgrounds]
                wrong.append(f"{at}there is no background {clip['background']!r}.{did_you_mean(clip['background'], names)} There are: auto, {', '.join(names)}.")
        if fold(clip.get("palette", "auto")) != "auto":
            palette = next((str(i) for i, p in enumerate(FACTS["palettes"]) if fold(p) == fold(clip["palette"])), None)
            if not palette:
                wrong.append(f"{at}there is no palette {clip['palette']!r}.{did_you_mean(clip['palette'], FACTS['palettes'])} There are: auto, {', '.join(FACTS['palettes'])}.")
        glitch = clip.get("glitch", usual.get("glitch", 20) if usual else 20)
        if not isinstance(glitch, (int, float)) or not 0 <= glitch <= 100:
            wrong.append(f"{at}'glitch' goes from 0 to 100.")
        look.update(glitch=glitch, stepped=True, zoom=True, pattern=pattern, palette=palette, avatar=file)
        if profile and file == "__custom" and isinstance(profile.get("svg"), str):
            look["svg"] = profile["svg"]
        clips.append({"text": text, "seed": random.randrange(10**9), "look": look, "dur": 0, "thumb": ""})
    if any("there is no <" in w for w in wrong):
        wrong.append("The tags are: " + " ".join(f"<{t}>" for t in [*FACTS["pauses"], *(f"zoom:{n}" for n in FACTS["zooms"]), "read", *FACTS["tags"]]))
    if wrong:
        raise Mistakes(list(dict.fromkeys(wrong)))
    return {"format": "unit404-project", "version": 1, "name": clean_name(top["name"]), "clips": clips}, notes


# ---------------- the guide ----------------

def guide(studio, address):
    """How to make a show, for an agent that has never heard of this."""
    names = lambda items: ", ".join(items)
    who = []
    for p in studio.profiles:
        who.append(f"| {p['name']} | {studio.voice_name(p['voice'])} | a character of this show, with a voice tuned for it |")
    taken = {fold(p["name"]) for p in studio.profiles}
    for h in studio.hosts:
        usual, about = studio.usual_look(h["file"]), h.get("about") or next(iter(re.findall(r"\((.*?)\)", h["name"])), "")
        if fold(studio.short(h)) not in taken:
            who.append(f"| {studio.short(h)} | {studio.voice_name(usual['voice']) if usual else '**say which**'} | {about} |")
    groups = {}
    for v in studio.voices.values():
        groups.setdefault(v["group"], []).append(v["name"])
    first = next((n for n in studio.host_names() if "paper" in n.lower()), studio.host_names()[0] if studio.hosts or studio.profiles else "Anna")
    voices = [v["name"] for v in studio.voices.values()]
    example = {"name": "AI News 1", "background": "Dial-Tone" if "Dial-Tone.glsl" in studio.backgrounds else "auto", "clips": [
        {"host": first, "voice": "Jessica" if "Jessica" in voices else voices[0], "text": "Today on X <short pause> somebody finally explained AI <long pause> with a *burrito*"},
        {"host": first, "voice": "Jessica" if "Jessica" in voices else voices[0],
         "text": "<read>When they invented the microwave <short pause> did the way it was heated make you not want to eat it?</read> <long pause> <zoom:3>Engineers everywhere are <flat>furious</flat> <long pause> <zoom:5><low>mostly because the middle is <stretch>still</stretch> frozen</low><zoom:1>"}]}
    rows = lambda pairs: "\n".join(f"| `{a}` | {b} |" for a, b in pairs)
    return f"""# Unit 404 broadcast: how to make a show

You write a show; the hosts read it out loud on a glitchy 80s TV. A person opens what you made, works on the comedic timing and
exports the video. You cannot see or hear it yourself, so write it well and tell them what to look at.

## Send it

    curl -s -X POST {address}/api/shows -H 'Content-Type: application/json' --data-binary @show.json

show.json, a whole example:

```json
{json.dumps(example, indent=1, ensure_ascii=False)}
```

- **201**: it is in. The answer has its `name`, the number of `clips`, its length in `seconds` (about), and `open`: the address that opens it. Give that to the person. `notes` is mostly empty. It has remarks such as "clip 2: <low> will do nothing", for a voice that cannot do that: tell the person, there is nothing to send again.
- **400**: nothing was saved. `problems` lists everything to fix, clip by clip. Fix it and send the whole show again.

Shows are only ever added. One with a name that is taken becomes "AI News 1 2", and a show that is in cannot be changed from here: from then on it is the person's.

## A clip

One clip is one host saying one line, alone on the screen; half a second of static separates it from the next. A new clip for a new speaker, a new story or another background. 5 to 20 seconds is good, and a host who only interrupts can do with 2.

| field | |
|---|---|
| `text` | what is said, with tags. Up to {LONGEST} characters |
| `host` | who says it, from the list below |
| `voice` | leave it out, and the host sounds as always. Only needed where the list says **say which** |
| `background` | one from the list below, for the whole clip. Or `auto`, which it is without this field: another one after every `.`, `?` and `!`, and at every `*word*` |
| `palette` | the two colors, for the backgrounds that do not bring their own: {names(FACTS['palettes'])}. Or `auto`, which it is without this field: they change at the same moments |
| `glitch` | 0 (behaves) to 100 (falls apart). 10 to 30 keeps every word clear. Without it: as this host was set up, or 20 |

Only `text` and `host` are needed. `host`, `background`, `palette` and `glitch` can also stand beside `clips`, for all clips that do not have their own. The `name` of the show can be 60 characters; what cannot be in a file name is taken out.

## Hosts

| host | voice | |
|---|---|---|
{chr(10).join(who)}

## Voices

{chr(10).join(f"- **{group}:** {names(v)}" for group, v in groups.items())}

## Backgrounds

{chr(10).join(f"- **{Path(b).stem}**{': ' + about if about else ''}" for b, about in studio.backgrounds.items())}

## Tags

They go in the text and are never read out. Nothing else in angle brackets is known, and there is no other markup.

| pauses, camera, paper: any voice | |
|---|---|
{rows([*((f'<{n}>', f'silence: {p["does"]}, {p["sec"]} s') for n, p in FACTS['pauses'].items()), ('<zoom:1> ... <zoom:5>', 'the camera: 1 is all the way out, 5 a close-up. It jumps there, and stays until the next zoom or the end of the clip. Every clip starts at 1'), ('<read>...</read>', FACTS['read'] + '. For quotes: posts, letters, headlines. Any host can do it; "Anna with paper" has a sheet in her hands'), ('*word*', 'emphasis: the voice goes up, the camera jumps in unless there is a zoom tag in the clip, and what is on `auto` changes. Also *several words*. Once or twice in a clip'), ('~word', 'stutters on that word')])}

| the voice: not with SAM | |
|---|---|
{rows((f'<{n}>...</{n}>', does) for n, does in FACTS['tags'].items())}

A voice tag that is not closed works on the next word only. They can be nested: `<low><stretch>die</stretch></low>`.

## Writing for these hosts

- **Pauses are tags, not punctuation.** Leave out the full stops where you can: a line that runs on between `<short pause>` and `<long pause>` sounds like one person talking, and a lot of full stops and one-word sentences sounds chopped up. Keep the `?` of a question.
- **The pause makes the joke.** Set it up, `<long pause>`, then the punch line. Go closer right before it, with `<zoom:3>` or `<zoom:5>`, and stay there. A `<zoom:1>` after the last word pulls back just before the static.
- **Say the punch line plainly.** `<flat>` or `<low>` is funnier than `<loud>`. `<stretch>` on the one word it is all about.
- **Let them be themselves.** The best jokes are short, and only this host could make them. In small steps, closer every time: `I was not invited <long pause> <zoom:3>I would have cried <long pause> <zoom:5><flat>in bullet points</flat>`, said by an AI.
- **Quotes go in `<read>`,** with a reaction after it, looking up: `</read> <long pause> Well <short pause> that is certainly an opinion`.
- **Few tags go a long way.** Two or three per clip, and not the same trick in every clip.
- **Write how it sounds.** Numbers, names and abbreviations as they should be spoken, no links, hashtags or emoji: "three thousand", "at robot dad" for @r0b0tdad. AI and X are fine as they are.
- **A show:** a cold open straight to the camera, the stories from quick to long, now and then a second host who interrupts or disagrees, and a short sign-off.
- **How long:** about 130 words make a minute, with the usual pauses in it.
- **The jokes are the hosts' own, the news is not.** Use the news the person gave you or asked you to find, and do not make up quotes or facts about real people.
"""
