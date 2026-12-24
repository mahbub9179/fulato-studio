<div align="center">

<img src="assets/logo.svg" width="132" alt="Fulato Studio logo">

# Fulato Studio

**The free, open-source video editor that your own AI can use.**<br>
Ask Claude Code, Codex, Cursor, Antigravity or Gemini for a video. Watch it being edited on a real timeline, then change anything by hand.

[![License: MIT](https://img.shields.io/badge/license-MIT-f2a93b.svg)](LICENSE)
![Runs on your computer](https://img.shields.io/badge/runs-on%20your%20computer-14b8a6.svg)
[![MCP: 42 tools](https://img.shields.io/badge/MCP-42%20tools-6366f1.svg)](docs/tools.md)
![No account](https://img.shields.io/badge/account-not%20needed-ec4899.svg)

[**Quick start**](#quick-start) · [Connect your AI](#connect-your-ai) · [Why](#why-fulato-studio) · [Compare](#compare) · [Catalog](#catalog) · [Docs](#documentation) · [Website](https://fulato.com/studio)

<a href="https://github.com/mahbub9179/fulato-studio/raw/main/assets/intro.mp4"><img src="assets/intro.webp" width="860" alt="Fulato Studio in 50 seconds: a pile of clips and one request, the edit appearing on the timeline, text designs, the color page, the mixer, effect nodes, motion graphics and the finished film"></a>

<sub>Scenes written in HTML, put together and exported in Fulato Studio. Click for the version with sound.</sub>

</div>

Fulato Studio is a complete video editor that runs on your computer, with a door for AI apps. Your AI looks at your clips, reads what is said, cuts, writes captions, picks music and checks real frames of its own work. You see every step on the timeline, and every step can be undone.

No account, no watermark, no paid plan.

## Four ways to use it

| | Best for | Start with |
| --- | --- | --- |
| **Ask your AI** | Getting from raw clips to a finished film by describing it | [Connect your AI](#connect-your-ai) |
| **Edit by hand** | Full control, with or without an AI | [The eight pages](#eight-pages-one-project) |
| **Fill in a template or graphic** | Titles, name cards, charts and maps without drawing them | [Catalog](#catalog) |
| **Write video as code** | Animated scenes in HTML or React, next to real footage | [Video from code](#video-from-code) |

They all work on the same project. Let the AI make the first cut, grade it yourself, then ask for three versions of the title.

## How it works

```mermaid
flowchart LR
  You([You]) -- "ask in plain words" --> AI["Your AI app"]
  AI -- "42 tools over MCP" --> S["Fulato Studio<br>on your computer"]
  S -- "real frames, transcripts, the timeline" --> AI
  You <-- "watch, edit, undo, leave notes" --> S
  S --> F([Finished film])
```

1. **You ask.** "Make a 30 second vertical video from the clips in this folder. Cut the pauses, add captions and quiet music."
2. **Your AI edits.** It works on the timeline with the same clips, titles and effects you would use, and looks at the result before it says it is done.
3. **You watch and decide.** The edit appears live at `http://localhost:8770`. Press **Stop the AI** at any moment, write a note on a frame, change it by hand, or press Undo.

![The editor while an AI app works: the page is held, the new title is lit up on the timeline, and there is a button to stop the AI](assets/ai.webp)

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

Everything is installed inside the folder you clone, except Node.js, FFmpeg and uv, which you may already have. Setup downloads about 1.1 GB. The [install guide](docs/install.md) has every detail, updates, removal and fixes.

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
brew install git uv node ffmpeg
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

Ubuntu 24.04 and Debian 13 bring a Node.js that is too old. The [guide](docs/install.md#linux) shows what to do.

> [!NOTE]
> Fulato Studio is made and tested on Windows 11. On macOS and Linux the packages have been checked, but nobody has run the whole studio there yet. If you try it, [tell us how it went](https://github.com/mahbub9179/fulato-studio/issues/new/choose).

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
- **The AI checks its work.** It sees real frames, reads transcripts, and looks for text over faces, words outside the picture and black or frozen frames before it exports.
- **The parts that AI video tools often leave out.** A color page with wheels, curves and scopes, a mixer, 121 effect nodes, a photo page and professional export formats, next to motion graphics and scenes from code.
- **Beautiful words in any language.** 131 moving text designs, for titles and for captions, in every script your fonts cover.
- **Yours.** MIT license. It works on your computer, your originals are never changed, and the studio sends no usage statistics.

## Compare

### With HyperFrames and Remotion

All three make video from code, and all three work with AI agents. They are made for different jobs.

| | **Fulato Studio** | **HyperFrames** | **Remotion** |
| --- | --- | --- | --- |
| Best at | Editing any video with your own AI and your own hands | HTML video in scripts and pipelines, and a hosted editor | Video inside a React codebase |
| Scenes from code | HTML with GSAP, and React | HTML with GSAP and other libraries | React |
| Editor | Included: eight pages, from media to export | HyperFrames Studio, in the browser or as an app | Preview studio; an editor template is sold separately |
| Account | None | None for the open-source tools; a free HeyGen account for the hosted Studio | None |
| Cloud rendering | No | Yes | Yes |
| License | MIT | Apache-2.0 for the open-source tools | Its own license, free for individuals and companies of up to three people |

Fulato Studio renders with HyperFrames, and its catalog of motion graphics is in here too. **Choose HyperFrames** for HTML video in your own scripts or in the cloud. **Choose Remotion** to build video into a React product or to render at scale. **Choose Fulato Studio** when you want one place where your AI edits and you keep a full editor.

### With other MCP servers for video

| | What the AI works on | What you also need | Color, mixing and effects | Finish by hand |
| --- | --- | --- | --- | --- |
| **Fulato Studio** | Its own timeline, scenes and media | Nothing else | Included | In the same editor |
| [MakeMyClip Editor](https://github.com/MakeMyClip/editor) | Its own timeline | Nothing else | Not its purpose, by its own description | In its editor, or in Final Cut, Resolve or Premiere |
| DaVinci Resolve, [built in](https://www.blackmagicdesign.com/products/davinciresolve) or through a [community server](https://github.com/samuelgursky/davinci-resolve-mcp) | Your Resolve project | DaVinci Resolve Studio, US$295 once | Among the best there is | In Resolve |
| [Premiere Pro community server](https://github.com/hetpatel-11/Adobe_Premiere_Pro_MCP) | Your Premiere project | A Premiere Pro subscription | Through Premiere | In Premiere |
| [VectCutAPI](https://github.com/sun-guannan/VectCutAPI) | CapCut and Jianying drafts | CapCut or Jianying, or its cloud | Through CapCut | In CapCut |
| [FFmpeg servers](https://github.com/misbahsy/video-audio-mcp) | Files, one command at a time | FFmpeg | Basic | No timeline |

If you already work in Resolve or Premiere every day, their servers fit you better. If you want a free editor that comes with the AI connection, this is it. The [full comparison](docs/compare.md) says where each one is ahead of us.

*Checked in December 2026. Something out of date? Please [open an issue](https://github.com/mahbub9179/fulato-studio/issues/new/choose).*

## Catalog

Everything here is ready to use, by you in the editor or by your AI by name.

| | How many | For example |
| --- | --- | --- |
| **Text designs** | 131 in 18 groups | Gold foil, Paper tape, Level up, Breaking news, Neon sign, Karaoke |
| **Motion graphics** | More than 450 | Titles, name cards, charts, maps, phones, logos, 3D, backgrounds |
| **Transitions** | 222 | Slides, wipes, shapes, camera moves, light, glitch |
| **Clip effects** | 467 in 16 groups | Weather, lens, retro, party, film, body |
| **Effect nodes** | 121 in 12 groups | Glow, relight, chroma keyer, particles, 3D scene, your own shader |
| **Filters** | 302 | Portrait, film, night, food, landscape, black and white |
| **Animations** | 112 | Ways in, ways out, loops and full moves |
| **Music** | 448 tracks in 14 moods | Vlog, funny, lo-fi, epic, love, kids |
| **Sound effects** | 288 in 9 groups | Whooshes, hits, clicks, cartoon, nature |
| **Templates** | 23 | Intro, end screen, quote, recipe, before and after |

Music and sound effects are composed on your computer, so there is nobody to credit. For recorded music, pictures and clips, the studio and your AI can search Openverse and Wikimedia Commons, and the license and the maker's name are kept for your description.

![24 of the 131 text designs](assets/text-designs.webp)

Say "I don't like this caption style" and the AI writes a new one in CSS. The caption stays normal text, so you can still retype it.

![The library of motion graphics, with moving previews](assets/motion.webp)

See [every name in the catalog](docs/catalog.md).

## Eight pages, one project

| Media | Photo |
| --- | --- |
| ![Media page: bins, search and file details](assets/media.webp) | ![Photo page: light and color sliders with scopes](assets/photo.webp) |
| Sort, search and look at your files | Edit and rate photos |
| **Cut** | **Edit** |
| ![Cut page: the whole film as a strip above the timeline](assets/cut.webp) | ![Edit page: media, viewers, inspector and timeline](assets/editor.webp) |
| A fast first cut | The full timeline, titles and keyframes |
| **Effects** | **Color** |
| ![Effects page: nodes for glow and particles with two viewers](assets/effects.webp) | ![Color page: wheels, curves and scopes](assets/color.webp) |
| Node-based effects, tracking and 3D | Wheels, curves, scopes, LUTs |
| **Audio** | **Deliver** |
| ![Audio page: mixer, meters and sound library](assets/audio.webp) | ![Deliver page: presets, formats and the render queue](assets/deliver.webp) |
| Mixer, meters, voice clean-up | Presets, batch export, professional formats |

Exports: MP4, MOV, MKV, WebM, MXF, GIF and picture sequences, with H.264, HEVC, AV1, VP9, ProRes, DNxHR, PNG, TIFF, EXR and DPX. While it renders you see how hard your graphics card and processor work. If you know Premiere Pro, Final Cut or Avid, choose their keyboard shortcuts in the settings.

## Video from code

A scene is a web page that moves with time. Write HTML with GSAP, or a React component that is drawn for every frame:

```tsx
import { useCurrentFrame, useVideoConfig, spring, AbsoluteFill } from "fulato"

export default function Scene() {
  const frame = useCurrentFrame(), { fps } = useVideoConfig()
  return <AbsoluteFill style={{ background: "#0f1115", alignItems: "center", justifyContent: "center" }}>
    <h1 style={{ color: "#fff", fontSize: 140, scale: spring({ frame, fps }) }}>Hello</h1>
  </AbsoluteFill>
}
```

The scene becomes a clip on the timeline, or a see-through layer over your footage. Change its words on the **Scenes** page, make one version for each name or language, or ask the AI for another take, which replaces the old one. The [scenes guide](docs/scenes.md) shows both ways step by step.

## The Fulato Studio stack

| Piece | What it does | Where |
| --- | --- | --- |
| **Editor** | The eight pages you see, in React | [`app/`](app) |
| **Engine** | Projects, media, analysis and export, in Python | [`fulato_studio/`](fulato_studio) |
| **AI tools** | The 42 tools and their rules | [`ai_tools.py`](fulato_studio/ai_tools.py) |
| **Bridge** | Connects any MCP app and starts the studio when needed | [`connect/`](connect) |
| **Skill and plugins** | Teach the AI to edit well, for five AI apps | [`skills/`](skills/fulato-studio) |
| **Renderer** | [HyperFrames](https://github.com/heygen-com/hyperframes) draws the frames, [FFmpeg](https://ffmpeg.org) writes the file | [`tools/hyperframes/`](tools/hyperframes) |
| **Listening and speaking** | [faster-whisper](https://github.com/SYSTRAN/faster-whisper) for captions, [Kokoro](https://github.com/thewh1teagle/kokoro-onnx) for voices | on your computer |
| **Seeing** | [MediaPipe](https://github.com/google-ai-edge/mediapipe) and [OpenCV](https://opencv.org) for faces, framing and tracking | on your computer |

## Documentation

| Guide | What is in it |
| --- | --- |
| [Install](docs/install.md) | Windows, macOS and Linux, updating, removing, common problems |
| [Connect your AI](docs/connect.md) | Every app, keys, pausing, your own rules, good requests |
| [The 42 tools](docs/tools.md) | What the AI can call, one line each |
| [Catalog](docs/catalog.md) | Names of the designs, nodes, sounds and more |
| [Video from code](docs/scenes.md) | Scenes in HTML and in React |
| [Comparison](docs/compare.md) | Fulato Studio beside other editors and MCP servers |
| [Privacy and internet use](docs/privacy.md) | What stays on your computer, and each time the studio goes online |

## Safety

- The studio answers only this computer. Other devices are off until you turn them on, and each one needs a pairing code.
- Each AI connection has its own key. Remove one, pause all AI editing, or switch it off in **Connect AI**.
- The AI can't delete or overwrite your original files. It can read only media you imported or named.
- Every AI change is one step of Undo.
- While an AI works, the page is locked so that you don't get in each other's way. **Stop the AI** opens it at once.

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

No. With one, the card encodes the video. Without one, the processor does it.
</details>

<details>
<summary><b>Which languages work?</b></summary>

Text can be written in any language your fonts cover. Letters for Latin, Greek and Cyrillic languages are included; every other script uses the fonts of your computer, or a font you add. Captions listen to the languages Whisper knows. Voices speak English, Spanish, French, Hindi, Italian and Portuguese on your computer.
</details>

<details>
<summary><b>Can I use the videos commercially?</b></summary>

The studio puts no limits on your videos. Free media you download has its own license, which the studio shows and keeps for you.
</details>

## How far it is

This is the first public version. It is made and tested on Windows 11 with an NVIDIA card.

- **Works and is tested:** editing by hand and by AI, captions, text designs, scenes from code, color, sound and export.
- **Not tried enough yet:** downloads of free media, the repair tools when an AI app starts them, a second device, the phone layout, Windows 10, macOS and Linux.
- **Does not work yet:** the optional large AI packages (`--ai`) for background removal, smooth slow motion, voice and music separation, AI remove and upscaling. Two of them ask for different versions of a third, so that step stops. Everything else installs without it.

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

On macOS and Linux it is `.venv/bin/python`. No Git LFS and no submodules are needed. Most of the engine and the page are shared with [FULATO](https://github.com/mahbub9179/fulato-ai-assistant), a free AI assistant for your computer that has this studio inside it, so an accepted change goes into both. [CONTRIBUTING.md](CONTRIBUTING.md) has the map of the code.

## Built with

[HyperFrames](https://github.com/heygen-com/hyperframes), [GSAP](https://gsap.com), [FFmpeg](https://ffmpeg.org), [React](https://react.dev), [three.js](https://threejs.org), [FastAPI](https://fastapi.tiangolo.com), [faster-whisper](https://github.com/SYSTRAN/faster-whisper), [Kokoro](https://github.com/thewh1teagle/kokoro-onnx), [MediaPipe](https://github.com/google-ai-edge/mediapipe) and [OpenCV](https://opencv.org). Thank you to everyone who makes them. The full list with licenses is in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## License

[MIT](LICENSE)
