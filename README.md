<div align="center">

<img src="assets/logo.svg" width="132" alt="Fulato Studio logo">

# Fulato Studio

**The free, open-source video editor that your own AI can use.**<br>
Ask Claude Code, Codex, Cursor, Antigravity or Gemini for a video. Watch it being edited on a real timeline, then change anything by hand.

[![License: MIT](https://img.shields.io/badge/license-MIT-f2a93b.svg)](LICENSE)
![Runs on your computer](https://img.shields.io/badge/runs-on%20your%20computer-14b8a6.svg)
[![MCP: 48 tools](https://img.shields.io/badge/MCP-48%20tools-6366f1.svg)](docs/tools.md)
![No account](https://img.shields.io/badge/account-not%20needed-ec4899.svg)

[![Studios used per day](https://img.shields.io/endpoint?url=https%3A%2F%2Fraw.githubusercontent.com%2Fmahbub9179%2Ffulato-studio%2Fnumbers%2Fused.json)](docs/privacy.md#how-we-know-how-many-people-use-it)
[![Downloads](https://img.shields.io/endpoint?url=https%3A%2F%2Fraw.githubusercontent.com%2Fmahbub9179%2Ffulato-studio%2Fnumbers%2Fdownloads.json)](https://github.com/mahbub9179/fulato-studio/releases)
[![Newest version](https://img.shields.io/github/v/release/mahbub9179/fulato-studio?label=version&color=8b5cf6)](https://github.com/mahbub9179/fulato-studio/releases/latest)
[![Stars](https://img.shields.io/github/stars/mahbub9179/fulato-studio?label=stars&color=eab308&style=flat)](https://github.com/mahbub9179/fulato-studio/stargazers)

[**Quick start**](#quick-start) · [Connect your AI](#connect-your-ai) · [Why](#why-fulato-studio) · [Compare](#compare) · [Catalog](#catalog) · [Docs](#documentation) · [Website](https://fulato.com/studio)

https://github.com/user-attachments/assets/c384a103-f062-4b73-b835-d9815b31c31e

<sub>Fulato Studio in 90 seconds. Press play, then the speaker for sound. Every picture was drawn by the studio's own render engine. Also on <a href="https://fulato.com/studio">fulato.com/studio</a>.</sub>

</div>

Fulato Studio is a complete video editor that runs on your computer, with a door for AI apps. Your AI looks at your clips, reads what is said, cuts, writes captions, picks music and checks real frames of its own work. You see every step on the timeline, and every step can be undone.

No account, no watermark, no paid plan.

## Four ways to use it

| | Best for | Start with |
| --- | --- | --- |
| **Ask your AI** | Getting from raw clips to a finished film by describing it | [Connect your AI](#connect-your-ai) |
| **Edit by hand** | Full control, with or without an AI | [The editor](#simple-first-everything-when-you-want-it) |
| **Fill in a template or graphic** | Titles, name cards, charts and maps without drawing them | [Catalog](#catalog) |
| **Write video as code** | Animated scenes in HTML or React, next to real footage | [Video from code](#video-from-code) |

They all work on the same project. Let the AI make the first cut, grade it yourself, then ask for three versions of the title.

## How it works

![You ask your AI app in plain words. It edits in Fulato Studio with 48 tools and gets real frames, words and the timeline back. You watch, change, undo and export in the same studio.](assets/how-it-works.svg)

1. **You ask.** "Make a 30 second vertical video from the clips in this folder. Cut the pauses, add captions and quiet music."
2. **Your AI edits.** It works on the timeline with the same clips, titles and effects you would use, and looks at the result before it says it is done.
3. **You watch and decide.** The edit appears live at `http://localhost:8770`. Press **Stop** at any moment, write a note on a frame, change it by hand, or press Undo.

![The editor while an AI app works: the flower sits on the clip it is changing and says what it does, and a small bar at the top has a button to stop the AI](assets/ai.webp)

## What you can make

| You have | Say something like |
| --- | --- |
| Phone clips | "Make a 30 second vertical video, start with the funniest moment, big captions." |
| A long talk or podcast | "Cut the pauses and false starts, add captions and names, then make three shorts from it." |
| Several cameras | "Line these up and cut to whoever is speaking." |
| A website or product | "Make a 20 second launch film from this page, in its own colors." |
| Numbers | "Turn this table into an animated chart with a voice-over." |
| A finished film | "Give me the same film with French captions, and a square one for the feed." |
| Nothing yet | "Explain how tides work in 45 seconds, with drawings, a voice and quiet music." |

## Quick start

**With an installer.** Take the one for your computer from the [newest release](https://github.com/mahbub9179/fulato-studio/releases/latest):

| | File | What it does |
| --- | --- | --- |
| **Windows 10, 11** | `Fulato-Studio-…-Setup.exe` | Start Menu, desktop shortcut, uninstaller. No administrator needed |
| **macOS 15 or newer, Apple silicon** | `Fulato-Studio-…-arm64.dmg` | Drag it to Applications. Needs [Homebrew](https://brew.sh) for FFmpeg and Node.js |
| **Linux, 64-bit Intel or AMD** | `Fulato-Studio-…-x86_64.AppImage` | Make it executable and open it, or use the line below |

```bash
curl -fsSL https://raw.githubusercontent.com/mahbub9179/fulato-studio/main/packaging/unix/get.sh | sh
```

The installers are not signed with a paid certificate, so Windows and macOS ask once whether you trust them. The [install guide](docs/install.md#installers) shows what to press.

The first start downloads about 0.6 GB. Speech recognition, speaking voices and the large AI models load only when you use them. The guide has every detail, updates, removal and fixes.

**With Git.** Everything is installed inside the folder you clone, except Node.js, FFmpeg and uv, which you may already have.

### Windows

Windows 10 or 11. Setup asks before it installs a program that is missing.

```powershell
git clone https://github.com/mahbub9179/fulato-studio
cd fulato-studio
.\Install.bat
.\Start.bat
```

### macOS

A Mac with Apple silicon and macOS 15 or newer, with [Homebrew](https://brew.sh).

```bash
brew install git uv node ffmpeg-full
git clone https://github.com/mahbub9179/fulato-studio
cd fulato-studio
./install.sh
./start.sh
```

### Linux

A 64-bit Intel or AMD computer. On Ubuntu 26.04:

```bash
sudo apt install git curl ffmpeg nodejs npm libportaudio2
curl -LsSf https://astral.sh/uv/install.sh | sh
```

Open a new terminal, then:

```bash
git clone https://github.com/mahbub9179/fulato-studio
cd fulato-studio
./install.sh
./start.sh
```

Ubuntu 24.04 and Debian 13 bring a Node.js that is too old, and some systems need a few more packages. Setup names them, and the [guide](docs/install.md#linux) shows what to do.

> [!NOTE]
> Fulato Studio is made on Windows 11. On macOS and Linux it is set up and tried on fresh rented computers, from the first command to a finished film, but few people have worked with it there. If you do, [tell us how it went](https://github.com/mahbub9179/fulato-studio/issues/new/choose).

To see what setup would do without changing anything, add `--plan`: `.\Install.bat --plan` or `./install.sh --plan`.

## Connect your AI

Start the studio, open **Connect AI**, press **Connect** beside your app, and restart that app. Or do it yourself:

| App | How |
| --- | --- |
| Claude Code | `claude plugin marketplace add mahbub9179/fulato-studio` then `claude plugin install fulato-studio@fulato-studio` |
| Codex | `codex plugin marketplace add mahbub9179/fulato-studio` then `codex plugin add fulato-studio@fulato-studio` |
| Gemini CLI | `gemini extensions install https://github.com/mahbub9179/fulato-studio` |
| Antigravity | `agy plugin install <the fulato-studio folder>` |
| Cursor, Windsurf, VS Code, Claude desktop | Connect AI in the studio |
| Any other app with MCP | command `node`, argument `<the fulato-studio folder>/connect/bridge.mjs` |

The plugin brings the tools and a skill that teaches the AI how to cut well, with a plan for eleven kinds of film: vlog, reel, podcast, ad, explainer, gaming, news, trailer, wedding, sport and faith. When the studio is not running, the connection starts it.

Your first request:

> Make a short vertical video from talk.mp4 in my Downloads folder. Cut the pauses, add captions, a title and quiet music. Show it to me when it is done.

More in the [connection guide](docs/connect.md).

## Why Fulato Studio?

- **A real editor, not only commands.** What the AI makes is clips, titles, keyframes and color on a timeline. You can take over at any point, and nothing is baked into a file until you export.
- **Bring the AI you already use.** No built-in chat to pay for and no key to paste. Any app that speaks MCP can edit.
- **The AI checks its work.** It sees real frames, reads transcripts, and looks for text over faces, words outside the picture and black or frozen frames before it exports. Every finished file is checked once more, and each problem is listed with its time.
- **The parts that AI video tools often leave out.** A color page with wheels, curves and scopes, a mixer, 121 effect nodes, a photo page and professional export formats, next to motion graphics and scenes from code. Save a look once and use it in every project, take one of the 50 LUTs, or match your clips to a reference picture.
- **Beautiful words in any language.** 131 moving text designs, for titles and for captions, in every script your fonts cover.
- **It thinks ahead with you.** Turn a topic or a script into a storyboard and build the timeline from it, cut to the beat of the music, keep the person in the frame in every shape, and get a finished thumbnail.
- **Nothing is locked in.** The cut goes to other editors as FCPXML, EDL or OpenTimelineIO, with one click on the Deliver page.
- **Yours.** MIT license. It works on your computer, your originals are never changed, and the studio sends no usage statistics ([one note about a library in it](docs/privacy.md)).

## Compare

Most video tools force a trade-off: **code-only renderers** (HyperFrames, Remotion) for programmable motion graphics, or **manual commercial NLEs** (DaVinci Resolve, Premiere Pro, CapCut) for real footage. Fulato Studio brings real-footage editing, a built-in HTML/React Code Studio, pro color/VFX/audio post-production, and **48 native MCP tools** into one free, MIT-licensed desktop studio.

![Positioning map comparing Fulato Studio with HyperFrames, Remotion, DaVinci Resolve + MCP, Premiere Pro + MCP, CapCut / VectCutAPI, MakeMyClip, Cloud Video APIs, and FFmpeg MCP](assets/compare-map.svg)

### Side-by-side at a glance

<sub>Legend: ✅ Native · ◐ Partial / Paid / Add-on · — Not built in</sub>

| Capability | **Fulato Studio** | **HyperFrames** | **Remotion** | **MakeMyClip** | **Resolve + MCP** | **Premiere + MCP** | **CapCut / VectCut** | **FFmpeg MCP** |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **License & Cost** | ✅ MIT Free | ◐ Free CLI / Cloud | ◐ Free (≤3) / Paid | ✅ MIT Free | ◐ Free / $295 AI | ◐ Paid CC Sub | ◐ Freemium / Pro | ✅ OSS |
| **Native MCP Server** | ✅ 48 Tools | ◐ CLI / Skills | — Code API | ✅ Built-in | ◐ Studio ($295) | ◐ Community bridge | ◐ Draft JSON | ✅ CLI ops |
| **Built-In Code Studio** | ✅ `film.json` + HTML/React | ✅ File tree + lint | ◐ External IDE | — No | — No | — No | — No | — No |
| **Layers & Canvas Grips** | ✅ Unlimited + Drag/Rotate | ✅ DOM + Inspector | ◐ Code JSX | ◐ Basic | ✅ Pro NLE | ✅ Pro NLE | ✅ Multi-track | — None |
| **Real Footage & GPU 4K** | ✅ FFmpeg + Browserless FX | ◐ Browser cap | ◐ Browser cap | ✅ FFmpeg | ✅ Native GPU | ✅ Native GPU | ✅ Native | ✅ FFmpeg |
| **Color, VFX & Audio** | ✅ Wheels, 50 LUTs, 121 Nodes, Mixer | — CSS only | — CSS / Three.js | — None | ✅ Best-in-class | ✅ Lumetri / FX | ◐ Presets | ◐ CLI |
| **Creator AI & QA** | ✅ Storyboard, Beat-Sync, Reframe, QA | ◐ Lint only | ◐ TS check | ◐ Cuts | ◐ Paid AI | ◐ Partial | ◐ Cloud Pro | — No |
| **NLE Handoff & Batch** | ✅ FCPXML/EDL/OTIO + Table Batch | ✅ CLI | ✅ Lambda | ✅ NLE XML | ◐ Python API | — No | — No | ✅ CLI |

### 3-year cost (AI-enabled single creator / small studio)

| **Fulato Studio** | **DaVinci Resolve Studio** | **Premiere Pro CC** | **Remotion (Co.) / Cloud APIs** |
| :---: | :---: | :---: | :---: |
| **$0** | **$295** | **$828+** | **$1,800+** |
| MIT forever · Local GPU · All 48 MCP tools free | One-time Studio license required for AI & MCP | ~$22.99/mo × 36 mo (single app) + bridge | Company license (>3 people) or per-min cloud fees |

### When to choose another tool

- **Choose [HyperFrames](https://github.com/search?q=HyperFrames&type=repositories)** if you want a dedicated pure-HTML web-ad file-tree workflow.
- **Choose [Remotion](https://www.remotion.dev)** if you need an embeddable React `<Player>` inside a SaaS product or serverless AWS Lambda render farms at scale.
- **Choose [DaVinci Resolve](https://www.blackmagicdesign.com/products/davinciresolve)** for cinema color science, Fairlight audio post-production, or multi-editor cloud collaboration.
- **Choose [Premiere Pro](https://github.com/hetpatel-11/Adobe_Premiere_Pro_MCP)** if your team already runs on After Effects Dynamic Link and Frame.io.
- **Choose [MakeMyClip Editor](https://github.com/MakeMyClip/editor)** or **[FFmpeg MCP](https://github.com/misbahsy/video-audio-mcp)** if you only want a tiny footprint for quick rough cuts or single CLI commands.

See the **[full 9-platform × 16-capability comparison and head-to-head deep dives](docs/compare.md)** for complete details, verified stress-test numbers (20-min Full HD at 5.3 GB peak RAM), and our honest trade-offs.

*Checked in December 2026. Something out of date? Please [open an issue](https://github.com/mahbub9179/fulato-studio/issues/new/choose).*

## Catalog

Everything here is ready to use, by you in the editor or by your AI by name.

| | How many | For example |
| --- | --- | --- |
| **Text designs** | 131 in 18 groups | Gold foil, Paper tape, Level up, Breaking news, Neon sign, Karaoke |
| **Motion graphics** | 82 | Titles, name cards, charts, maps, phones, logos, 3D, backgrounds |
| **Transitions** | 222 | Slides, wipes, shapes, camera moves, light, glitch |
| **Clip effects** | 532 in 16 groups | Weather, lens, retro, party, film, body |
| **Effect nodes** | 121 in 12 groups | Glow, relight, chroma keyer, particles, 3D scene, your own shader |
| **LUTs** | 50 in 6 groups | Cinema, film, vintage, clean, places, black and white |
| **Filters** | 302 | Portrait, film, night, food, landscape, black and white |
| **Animations** | 112 | Ways in, ways out, loops and full moves |
| **Music** | 448 tracks in 14 moods | Vlog, funny, lo-fi, epic, love, kids |
| **Sound effects** | 288 in 9 groups | Whooshes, hits, clicks, cartoon, nature |
| **Templates** | 23 | Intro, end screen, quote, recipe, before and after |

Music and sound effects are composed on your computer, so there is nobody to credit. For recorded music, pictures and clips, the studio and your AI can search Openverse and Wikimedia Commons, and the license and the maker's name are kept for your description.

![Nine of the 131 text designs over real footage: a gold title beside a road, handwriting on the sea, clean white words above the clouds, a wedding title, chrome, and more](assets/text-designs.webp)

Say "I don't like this caption style" and the AI writes a new one in CSS. The caption stays normal text, so you can still retype it.

Titles can also belong to the scene: behind the rider, behind the dune, behind the sail. Each one below is a small see-through [scene](#video-from-code) of its own, laid over the clip.

![Six titles that belong to the scene: RIDE stands behind a motorcycle rider, SAHARA goes down behind a dune, SLOW DOWN is behind a turtle, a road runs through The long way home, Set sail is behind a boat, and Together is behind a couple on a beach](assets/scene-titles.webp)

![The library of motion graphics, with moving previews](assets/motion.webp)

More looks, LUTs, text designs and scenes come as packs: a file, or a repository on GitHub. Press **Import Pack** under Creator > Add-on Packs, or type `fulato pack install`. The [guide to packs](docs/packs.md) also shows how to make one.

See [every name in the catalog](docs/catalog.md).

## Simple first, everything when you want it

The editor opens in **Creator Mode**: the picture, the timeline, and four tabs for media, text, look and sound. Undo, notes for your AI and the export are always there. One switch at the top, **Pro**, brings all eight pages, and the studio remembers your choice. It is the same project in both, so nothing is lost when you change over.

![Creator Mode: four tabs on the left, a big picture, and a short row of buttons above the timeline](assets/creator.webp)

### The eight pages of Pro Mode

| Media | Photo |
| --- | --- |
| ![Media page: bins, search and file details](assets/media.webp) | ![Photo page: a picture before and after, with sliders and scopes](assets/photo.webp) |
| Sort, search and look at your files | Edit and rate photos |
| **Cut** | **Edit** |
| ![Cut page: the whole film as a strip above the timeline](assets/cut.webp) | ![Edit page: media, viewer, inspector and timeline](assets/editor.webp) |
| A fast first cut | The full timeline, titles and keyframes |
| **Effects** | **Color** |
| ![Effects page: nodes for glow and particles with two viewers](assets/effects.webp) | ![Color page: wheels, curves and scopes](assets/color.webp) |
| Node-based effects, tracking and 3D | Wheels, curves, scopes, LUTs |
| **Audio** | **Deliver** |
| ![Audio page: mixer, meters and sound library](assets/audio.webp) | ![Deliver page: presets, formats and the render queue](assets/deliver.webp) |
| Mixer, meters, voice clean-up | Presets, batch export, professional formats |

Exports: MP4, MOV, MKV, WebM, MXF, GIF and picture sequences, with H.264, HEVC, AV1, VP9, ProRes, DNxHR, PNG, TIFF, EXR and DPX. NVIDIA, Intel, AMD and Apple hardware encodes when it is there, and the processor when it is not. An export that was interrupted goes on where it stopped. While it renders you see how hard your graphics card and processor work. If you know Premiere Pro, Final Cut or Avid, choose their keyboard shortcuts in the settings.

## Video from code

A scene is a web page that moves with time. Write HTML with a timeline, or a React component that is drawn for every frame:

```tsx
import { useCurrentFrame, useVideoConfig, spring, AbsoluteFill } from "fulato"

export default function Scene() {
  const frame = useCurrentFrame(), { fps } = useVideoConfig()
  return <AbsoluteFill style={{ background: "#0f1115", alignItems: "center", justifyContent: "center" }}>
    <h1 style={{ color: "#fff", fontSize: 140, scale: spring({ frame, fps }) }}>Hello</h1>
  </AbsoluteFill>
}
```

The scene becomes a clip on the timeline, or a see-through layer over your footage. Change its words on the **Scenes** page, make one version for each name or language, or ask the AI for another take, which replaces the old one. A change in the code shows in the viewer at once, and mistakes such as a missing font, a word outside the picture or a gap are found before the export, with file and line. The [scenes guide](docs/scenes.md) shows both ways step by step.

The `fulato` command does the same without the editor, for one film or for a whole table of names:

```bash
fulato preview my-scene
fulato lint my-scene
fulato batch "Name tag" --data people.csv --out-dir films
fulato pack install github.com/someone/their-looks
```

## The Fulato Studio stack

| Piece | What it does | Where |
| --- | --- | --- |
| **Editor** | The pages you see, in React | [`app/`](app) |
| **Engine** | Projects, media, analysis and export, in Python | [`fulato_studio/`](fulato_studio) |
| **AI tools** | The 48 tools and their rules | [`ai_tools.py`](fulato_studio/ai_tools.py) |
| **Bridge** | Connects any MCP app and starts the studio when needed | [`connect/`](connect) |
| **Skill and plugins** | Teach the AI to edit well, for five AI apps | [`skills/`](skills/fulato-studio) |
| **Render engine** | Our own: it draws every frame exactly, in several browser tabs at once, and [FFmpeg](https://ffmpeg.org) writes the file | [`fulato_studio/engine/`](fulato_studio/engine) |
| **Listening and speaking** | [faster-whisper](https://github.com/SYSTRAN/faster-whisper) for captions, [Kokoro](https://github.com/thewh1teagle/kokoro-onnx) for voices | on your computer |
| **Seeing** | [MediaPipe](https://github.com/google-ai-edge/mediapipe) and [OpenCV](https://opencv.org) for faces, framing and tracking | on your computer |

## Documentation

| Guide | What is in it |
| --- | --- |
| [Install](docs/install.md) | Windows, macOS and Linux, updating, removing, common problems |
| [Connect your AI](docs/connect.md) | Every app, keys, pausing, your own rules, good requests |
| [The 48 tools](docs/tools.md) | What the AI can call, one line each |
| [Catalog](docs/catalog.md) | Names of the designs, nodes, sounds and more |
| [Video from code](docs/scenes.md) | Scenes in HTML and in React |
| [Packs](docs/packs.md) | Looks, LUTs, text designs and scenes from others, and how to make your own |
| [Command line](docs/command.md) | Look at, check and render films without the editor, or many from a table |
| [Notes and approval](docs/review.md) | Write notes on the film, or let somebody else look at a draft |
| [Comparison](docs/compare.md) | Fulato Studio beside other editors and MCP servers |
| [Privacy and internet use](docs/privacy.md) | What stays on your computer, and each time the studio goes online |

## Safety

- The studio answers only this computer. Other devices are off until you turn them on, and each one needs a pairing code.
- Each AI connection has its own key. Remove one, pause all AI editing, or switch it off in **Connect AI**.
- The AI can't delete or overwrite your original files. It can read only media you imported or named, and the folders you put in My Libraries.
- Every AI change is one step of Undo.
- Updates come only from finished releases, are compared with their checksum, and go in when nobody works with the studio. You can go back to the version before, or switch them off.
- While an AI works on the open film, the page is locked so that you don't get in each other's way. Open another film and you can go on there. The flower shows where it works, and **Stop** at the top opens the page at once.

## Questions

<details>
<summary><b>Is it really free?</b></summary>

Yes. The code is MIT, there is no paid plan, and exports have no watermark. The AI app you connect may have its own price or limits.
</details>

<details>
<summary><b>Do my videos go to the cloud?</b></summary>

The studio works on your computer. The AI app you connect receives what it asks the studio for, such as a transcript or still frames, and handles that under its own terms. [Privacy and internet use](docs/privacy.md) lists every case.
</details>

<details>
<summary><b>Can I use it without AI?</b></summary>

Yes. It is a complete editor.
</details>

<details>
<summary><b>Do I need an NVIDIA card?</b></summary>

No. The studio uses the encoder it finds: NVIDIA, Intel Quick Sync, AMD or Apple VideoToolbox. Without one, the processor does it. The export says which one was used.
</details>

<details>
<summary><b>Which languages work?</b></summary>

Text can be written in any language your fonts cover. Letters for Latin, Greek and Cyrillic languages are included; every other script uses the fonts of your computer, or a font you add. Captions listen to the languages Whisper knows. Voices speak English, Spanish, French, Hindi, Italian and Portuguese on your computer. With a key of your own, voices of ElevenLabs or OpenAI can be used too.
</details>

<details>
<summary><b>Can I use the videos commercially?</b></summary>

The studio puts no limits on your videos. Free media you download has its own license, which the studio shows and keeps for you.
</details>

## How far it is

This is a young project. It is made and tested on Windows 11 with an NVIDIA card.

- **Works and is tested:** editing by hand and by AI, captions, text designs, scenes from code, color, sound, export, the `fulato` command and notes from a reviewer in your own network.
- **Not tried enough yet:** the encoders of AMD and Apple (NVIDIA, Intel and the processor are tested on real hardware), voices of ElevenLabs and OpenAI with a real account, the installers on computers that people use every day, a fresh install of the optional large AI packages (`--ai`: background removal, smooth slow motion, voice and music separation, AI remove, upscaling; the tools themselves are tested with packages that were already here), an update from one release to the next on macOS and Linux (1.1.0 to 1.2.0 and back was tried on Windows), downloads of free media, the repair tools when an AI app starts them, a second device, the phone layout, Windows 10, and long work on macOS and Linux.

## Community

Fulato Studio is new, so your first report or idea really counts.

- **Something is broken, or missing?** [Open an issue](https://github.com/mahbub9179/fulato-studio/issues/new/choose). Reports from macOS and Linux help most.
- **You want to change something?** [CONTRIBUTING.md](CONTRIBUTING.md) explains how.
- **You found a security problem?** Please read [SECURITY.md](SECURITY.md) first.
- **You made a film with it?** Show it in an issue. With your permission we link it here.
- **It is useful to you?** A star helps other people find it.

## Development notes

After a change to the page, build it and reload the browser. After a change to the engine, start the studio again.

```bash
cd app
npm run check
npm run build
```

Run the tests from the main folder. They need no running studio:

```powershell
.venv\Scripts\python -m unittest discover -s tests -t .
```

On macOS and Linux it is `.venv/bin/python`. No Git LFS and no submodules are needed. [CONTRIBUTING.md](CONTRIBUTING.md) has the map of the code.

## Built with

[FFmpeg](https://ffmpeg.org), [Chrome for Testing](https://googlechromelabs.github.io/chrome-for-testing/), [React](https://react.dev), [three.js](https://threejs.org), [FastAPI](https://fastapi.tiangolo.com), [faster-whisper](https://github.com/SYSTRAN/faster-whisper), [Kokoro](https://github.com/thewh1teagle/kokoro-onnx), [MediaPipe](https://github.com/google-ai-edge/mediapipe) and [OpenCV](https://opencv.org). Thank you to everyone who makes them. The full list with licenses is in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## License

[MIT](LICENSE)
