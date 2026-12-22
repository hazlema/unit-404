# Unit 404 broadcast

Make a news show with hosts that are not quite all there. You type the script and pick who reads it. They read it out loud on a glitchy 80s TV, and you export the whole thing as a video.

**▶ Watch a sample clip: [Unit 404: Test Pilot](https://www.youtube.com/watch?v=3sxGULi_3pc)** (YouTube)

![The app with a four-clip show open: the script on the left, Anna on air in the middle, her profile on the right, the timeline along the bottom](docs/screenshot.webp)

*The picture has the optional [Kokoro voices](#better-voices-optional) installed. Without them the hosts speak with a 1982 robot voice, which suits most of them.*

**[Get started](#get-started)** · **[Your first show](#your-first-show)** · **[Characters](#characters)** · **[Voices](#voices)** · **[Directing the host](#directing-the-host)** · **[Backgrounds](#backgrounds)** · **[Let an AI write it](#let-an-ai-write-it)** · **[Exporting](#exporting)** · **[Your shows](#your-shows)** · **[Something is off](#something-is-off)** · **[HTTP interface](#the-http-interface)**

## What it does

- **Talking hosts.** Ten come with it: robots, a news anchor, an owl, Santa. Their lips, eyes and heads move along with the words.
- **Your own characters.** Draw a face as an SVG, drop it in, and it talks.
- **Scripts with stage directions.** Write `<whisper>`, `<long pause>` or `<zoom:5>` in the text, and that is how it is performed.
- **Glitches on a dial.** From "Factory fresh" to "Total meltdown".
- **80s backgrounds.** 15 of them, and you can add your own.
- **A timeline.** Build a show out of clips, each with its own host, voice and background.
- **An address for AI agents.** Let one write the whole show, then edit it for timing.
- **Video export.** One file, ready to post.

It runs on your own computer, in your browser. The text you write is not sent anywhere.

## Get started

You need [Python 3](https://www.python.org/downloads/) and a browser. Chrome, Edge or Brave are the best choice; it is tested in Brave. There is nothing to install.

```sh
git clone https://github.com/hazlema/unit-404.git
cd unit-404
sh start.sh
```

Then open **http://localhost:8404**. No git? Use **Code → Download ZIP** at the top of this page instead.

Leave the terminal window open while you work, and press Ctrl+C in it to stop. On Windows, `python tools/serve.py` should do the same as `sh start.sh`, but nobody has tried that yet. You need to be online, as the robot voice and the fonts are loaded from the web.

## Your first show

1. **Write a line** in the box on the left, or pick one under **Sample lines…**
2. **Press Transmit** (or Enter) to hear it. Shift+Enter starts a new line in the box.
3. **Pick the look on the right:** the **Host**, **Voice** and **Background** tabs, and the **Glitch level** above them. Transmit again until you like it.
4. **Press + Add to timeline.** The line is now a clip at the bottom, with the host, voice, background and glitch level you gave it.
5. **Do the same for the next line,** with another host if you like.
6. **Press ▶ Play all** to watch the show, with a burst of static between the clips.
7. **Press ● Export video,** and the show lands in your downloads.

Everything is saved as you go. To give the show a name, press **⋯** at the top, then **Rename**.

### Changing a clip

**Click a clip** and its line and settings are back in the panels. Change anything, then press **Update clip**. Click the clip again to go back to your own line.

| You want to | Do this |
|---|---|
| Move a clip | Drag it, or use Alt+← and Alt+→ |
| Put a clip in between | Click the **+** at that spot, then add the clip |
| Plan the show first | **+ Empty clip** adds one without a line, with the look of the clip before it. Fill it in later; it is skipped until then |
| Hear only this clip | **Play clip** |
| Keep the line, but get other glitches and moves | **New take** |
| Copy or remove a clip | **Duplicate** and **Delete**, above the timeline |
| Take anything back | **Undo**, at the top |

Every line you transmit is also listed in the **Takes** tab, until you reload the page. If the third try was the best one, press **+ Timeline** on that one.

## Characters

A character is a **host** (the drawing) and a **voice**. Save the two as a **profile**, and you can switch characters with one click.

### Make a profile

1. In the **Profile** tab, press **+ New…**
2. Give it a name, and pick a host and a voice.
3. Move the voice sliders and press **▶ Hear it** until it sounds right.
4. Press **Save**.

From now on it is in the Profile tab: click it, and the host and the voice are set. You can still change either one for a single line in the Host and Voice tabs; **Reset** on the profile undoes that. The clips you already have stay as they are when you edit or delete a profile.

### Draw your own host

A host is an ordinary SVG drawing. The app knows what to move by the names of the layers:

| Layer | What it does |
|---|---|
| `head` | turns, nods and tilts, with everything in it |
| `eye-l`, `eye-r` | blink and look around |
| `mouth` | opens and closes with the words. Draw it open |
| `body` | stays still |

1. **Draw it** in Inkscape, Illustrator, Figma or anything else that saves SVG, about 600 × 700, with the head in the upper two thirds.
2. **Drop the file on the monitor,** or press **Load SVG…** in the Host tab.
3. **Look at Rig check** in the Host tab. It says which parts it found. It guesses the ones you did not name.
4. **Wrong guess?** Press **Fix rig** and click the parts it asks for. **Save rigged SVG** gives you the drawing with the names in it.
5. **Make a profile with it.** The profile keeps the drawing.

**[docs/RIGGING.md](docs/RIGGING.md) has the whole format:** every layer name, a separate mouth shape for each sound, eyebrows, wobbly antennas, and depth for when the head turns.

**Can't draw?** Give that file to an AI chatbot and ask for a host. ChatGPT drew Hootie, and Claude drew Claude.

**To have it in the Host menu for good,** put the file in `avatars/` and add a line to `avatars/index.json`:

```json
{ "file": "my-host.svg", "name": "My Host" }
```

## Voices

The voice you get is **SAM**, the talking computer from 1982. He comes in five moods (Stock SAM, Little robot, Rusty, Overclocked and Alien anchor), and with the sliders in the **Voice** tab you can make more: Pitch, Tempo, Throat and Mouth.

Like what you made? Type a name under **Save as** and press **Save**. It is in the Voice menu from then on.

### Better voices (optional)

The app can also speak with neural voices, which sound like people. They run on your own computer too.

- **tiny-voca** has two voices and is a small, quick setup. You can also train a voice of your own with it.
- **Kokoro** adds 20 American voices, sounds best, and follows [all the tags](#how-a-word-is-said). Its setup needs Docker and an 8 GB download, once.

**[docs/VOICES.md](docs/VOICES.md)** has the steps: a few commands to copy.

## Directing the host

You direct with small marks in the script. The buttons under the box put them in for you: at the cursor, or around the words you selected. They are never read out loud.

```
Good evening. <zoom:3>The toaster has declared *independence*. <long pause> <zoom:1>More at eleven.
```

### Works with every voice

| Write | What happens |
|---|---|
| `*word*` or `*a few words*` | emphasis: the voice lifts, the brows go up, the camera and the background cut |
| `~word` | stutters on that word |
| `...` | a pause |
| `<short pause>` | a beat (0.35 s) |
| `<long pause>` | a dramatic one (1 s) |
| `<zoom:1>` | all the way out, the normal picture |
| `<zoom:2>` | a little closer (1.2×) |
| `<zoom:3>` | closer (1.4×) |
| `<zoom:4>` | close (1.7×) |
| `<zoom:5>` | a close-up (2.1×) |
| `<read>` | looks down and reads from the paper, until `</read>` |

The camera stays where you put it until the next zoom or the end of the line. For just a few words, close the tag: `I think <zoom:5>it's behind you</zoom>, Dave.`

Without zoom tags the camera moves by itself, on shouts, whispers and emphasis. Turn that off with **Jerky zoom** in the Host tab.

### Reading something out

For things other people wrote, pick the host **Anna with paper** and put the text between `<read>` and `</read>`:

```
One user writes: <read>I asked the AI to fix one bug, and now my toaster has a login page.</read> <long pause> Good for them.
```

She looks down at the paper for the part in the middle, and back at the camera for the punchline. For a glance up halfway, close the tag after a sentence and open it again. Stay at `<zoom:1>` or `<zoom:2>` to show the paper; closer than that it slides out of the picture.

The tag works with every host; the others just have no paper. [Here is how to give yours one](docs/RIGGING.md#something-in-their-hands).

### How a word is said

These need a [Kokoro voice](#better-voices-optional), or one you trained yourself. The other voices skip them, and the app tells you so.

| Tag | What it does | Try |
|---|---|---|
| `<rise>` | slides up: a question, disbelief | `<rise>Really?` |
| `<fall>` | slides down: final, disappointed | `Oh <fall>no.` |
| `<high>` | higher | `<high>Who, me?</high>` |
| `<low>` | lower | `<low>This is the basement.</low>` |
| `<flat>` | no melody, deadpan | `<flat>I am so excited.</flat>` |
| `<bounce>` | up and down on every word, sing-song | `<bounce>I know something you don't.</bounce>` |
| `<slow>` | slower | `Read my <slow>lips.` |
| `<fast>` | faster | `<fast>Terms and conditions apply.</fast>` |
| `<stretch>` | holds the vowel | `That is <stretch>so good.` |
| `<loud>` | louder; the camera punches in | `<loud>Ho ho ho!</loud>` |
| `<soft>` | quieter | `<soft>Good night.</soft>` |
| `<whisper>` | whispered; the camera creeps closer | `<whisper>It was the toaster.</whisper>` |

- **A tag works on the next word.** For more words, close it: `<whisper>everything in here</whisper>`.
- **Stack them:** `<slow><low>Good evening.</low></slow>`.
- **Other spellings work too:** `<pause>` is `<short pause>`, `<whispers>` and `<whispering>` are `<whisper>`, `<slowly>` is `<slow>`, `<quickly>` is `<fast>`.
- **There is no `<laugh>` or `<sigh>`.** Write it out instead: `Ha ha ha!`

### How broken the host is

**Glitch level** sets how often a word stutters, buzzes or powers down, and how badly the picture tears. At 0 the host behaves. Every line keeps its own dice roll, so if you like a take but it is too broken, turn the dial down and press **Replay** in the Takes tab: same take, less smoke.

For smooth head movement instead of the 1985 kind, turn off **Stepped motion** in the Host tab.

## Backgrounds

Pick a **Pattern** and a **Palette** in the **Background** tab. On **Auto-cycle** they change by themselves, at the end of a sentence and on emphasis.

**To add one,** put a `.glsl` file in the `backgrounds/` folder and reload the page. `My-Rainy-Window.glsl` shows up as My Rainy Window. This is a complete one:

```glsl
// p: place on the screen, y from -1 to 1    t: time    lvl: how loud the voice is    a, b: the two palette colors
vec3 bg(vec2 p, float t, float lvl, vec3 a, vec3 b) {
  return mix(a, b, line(length(p) * 6. - t * 2., .08));
}
```

You can use `line(value, width)`, `rot(angle)` and `hash(vec2)` in there. The files in the folder are good examples to start from. If yours has a mistake in it, the Background tab says in which line.

**Just trying something?** Pick **Custom GLSL…** in the Pattern menu, write it there and press **Compile**.

## Let an AI write it

An AI agent on your computer, such as Claude Code or Codex, can put a whole show on your timeline. Keep the app running, give the agent your news, and tell it where to look:

```
Read http://localhost:8404/api/guide and make a funny news show from this:
(your news, posts, or links)
```

The guide tells it who your characters are, which tags they can do and how to write lines that sound good. A few seconds after it is done, the app says **A new show came in**. Press **Open it**, and it is a show like any other: move the pauses, change a word, switch a host, export.

- **Your profiles are in the guide by name.** Ask for "Frosty the Anchor", and it knows the drawing and the voice.
- **It can only add shows.** It cannot change or delete the ones you have.
- **It has to run on this computer.** A chatbot on a website cannot reach the address, and neither can other computers.
- **No agent, but a script of your own?** Anything that can send a web request will do: see [The HTTP interface](#the-http-interface).

## Exporting

**The whole show:** press **● Export video**. You get one file with the name of the show, 1280 × 720.

- **It records live,** so a two-minute show takes two minutes.
- **Keep the tab in front** while it records. Browsers stop drawing a tab you cannot see.
- **The clock in the corner** shows the real time. In the **Background** tab you can give it a time of its own, or take it off.
- **It is an MP4** where the browser can make one, and a WebM where it cannot.
- **Your video editor does not open it?** Convert it with [ffmpeg](https://ffmpeg.org): `ffmpeg -i my-show.mp4 -c:v libx264 -pix_fmt yuv420p -c:a aac my-show-converted.mp4`

**One line:** press **● Transmit + record**. The video is in the **Takes** tab, with a button to save it. **Record clip** there does the same for a line you sent before.

**For a game or an animation:** **Export timeline** in the Takes tab saves the sound as a WAV and every mouth shape, head move and glitch as JSON, so that Godot or Blender can play the same performance. The format is in **[docs/PERFORMANCE.md](docs/PERFORMANCE.md)**.

## Your shows

Every show is a file in the `projects/` folder, named after the show. There is no save button: changes to the show are saved right away.

- **Open…** lists your shows, **Close** puts the current one away, and **+ New** starts another.
- **⋯** has Rename, Duplicate, Download a copy and Delete.
- **Back up or move your shows** by copying the files. The app notices when you add, rename or remove one.
- **Send one to somebody** with **Download a copy**. They open it with **Open… → From another folder…**

Your own host drawings and Custom GLSL travel inside the file. Backgrounds you added to the folder and neural voices do not, so send the `.glsl` along; where a voice is missing, SAM stands in.

**Your profiles** are in there too, in `profiles.json`. **Saved voices are kept in your browser:** another browser, or clearing this site's data, means starting over with those. Your clips keep their hosts and voices either way.

## Something is off

| | |
|---|---|
| **The page stays on "Warming up the tubes"** | Open it as `http://localhost:8404`. Double-clicking `index.html` does not work |
| **"Port 8404 is taken"** | It is probably running already: just open the page. If not, `python3 tools/serve.py 8500` uses another port |
| **Saved voices are gone** | Use the same browser and the same address as before. `localhost:8404`, `127.0.0.1:8404` and another port each have their own |
| **The tags do nothing** | SAM and the two tiny-voca voices only do the pauses, the zooms and `<read>`. For the rest, pick a [Kokoro voice](#better-voices-optional) |
| **The video stands still in places** | The tab was hidden while it recorded. Export it again |
| **A background is not in the menu** | It has a mistake in it. The Background tab says what and where |
| **Misspelled words are not underlined** | Click in the box first. If that does not help, turn on spell check in your browser's language settings |
| **The top bar says shows are kept in the browser** | You are not using `start.sh`. The app works, but without the `projects/` folder |

## The HTTP interface

While the app runs, other programs on the same computer can send it shows. There are two addresses:

| | |
|---|---|
| `GET /api/guide` | everything there is to know, as text: your characters, the voices, backgrounds and tags, and how to write a good line. Made for AI agents, and just as handy for you |
| `POST /api/shows` | adds a show |

A show is a name and a list of clips, and a clip needs only a host and a text:

```sh
curl -X POST http://localhost:8404/api/shows -H 'Content-Type: application/json' -d '{
  "name": "Toaster News",
  "clips": [
    { "host": "Anna", "voice": "Little robot", "text": "A local toaster has declared independence" },
    { "host": "Unit 404", "voice": "Rusty", "text": "The bread <long pause> <zoom:4>is not cooperating" }
  ]
}'
```

- **It worked:** you get the name, the length in seconds, and a link that opens the show.
- **Something is wrong:** nothing is saved, and you get a list of everything to fix, clip by clip.
- **Leave out the `voice`** for your own profiles, and for a host that has spoken in one of your shows. They sound the way they did.
- **`background`, `palette` and `glitch`** can be set for a clip or for the whole show.
- **Only new shows, only from this computer.** Nothing you have can be changed this way, and other computers and websites are refused.

## More to read

- **[docs/RIGGING.md](docs/RIGGING.md)**: the SVG format for hosts
- **[docs/VOICES.md](docs/VOICES.md)**: setting up the neural voices
- **[docs/PERFORMANCE.md](docs/PERFORMANCE.md)**: the exported JSON, for Godot, Blender and others
- **[docs/DEVELOPING.md](docs/DEVELOPING.md)**: how the code is laid out, if you want to change the app

## Credits

- **SAM:** the original by Don't Ask Software (1982). The JavaScript port is [sam-js](https://github.com/discordier/sam) by Christian Schiffler; see its repository for licensing.
- **Kokoro:** [by hexgrad](https://github.com/hexgrad/kokoro), Apache-2.0. `tools/export_kokoro.py` follows its `KModel`.
- **tiny-voca:** [by Muhammed Nazeem](https://github.com/n4ze3m/tiny-voca), Apache-2.0. `src/voice-worker.js` is adapted from its web demo.
