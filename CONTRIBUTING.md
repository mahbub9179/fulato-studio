# Contributing

Thank you for looking here. Reports, ideas, corrections and code are all welcome.

## Report something

[Open an issue](https://github.com/mahbub9179/fulato-studio/issues/new/choose). The most useful report has your system, what you did, what happened, and the last lines of the window the studio runs in. Please leave out private paths, names and keys.

Security problems have their own way: [SECURITY.md](SECURITY.md).

## Good first things to do

- Run the setup on macOS or Linux and tell us where it stops.
- Try your AI app and write down the request that went wrong.
- Correct a sentence in the guides.

## Set up

Follow the [install guide](docs/install.md). It gives you everything needed for development too.

| Change | Then |
| --- | --- |
| The page (`app/src`) | `npm run check` and `npm run build` in `app/`, and reload the browser |
| The engine (`fulato_studio/`) | Start the studio again |
| Effect nodes (`app/src/gfx`) | `npm run gfx` in `app/`, which writes `gfx.json` and `gfx.js` |

## The map

| Folder | What is in it |
| --- | --- |
| `app/src/studio`, `app/src/Editor.tsx` | The pages of the editor |
| `app/src/gfx` | Effect nodes and their shaders |
| `app/src/sound` | The mixer and the audio effects |
| `fulato_studio/studio.py` | Projects and the timeline. Its parts: `studio_files.py` (media), `studio_text.py`, `studio_film.py` (the film as a web page), `studio_derive.py`, `studio_nest.py`, `studio_export.py` |
| `fulato_studio/studio_kit.py` | Creator tools. Its parts: `studio_kit_see.py`, `studio_kit_stock.py`, `studio_kit_fix.py`, `studio_kit_packs.py`, `studio_kit_auto.py` |
| `fulato_studio/ai_tools.py`, `ai_edit.py`, `ai_more.py` | The tools for AI apps and the steps of `edit_project` |
| `fulato_studio/engine/` | Our render engine: pages drawn frame by frame, and FFmpeg |
| `fulato_studio/scenes.py`, `motion.js`, `lint.py` | Video from code, the motion graphics, and the check for mistakes |
| `fulato_studio/cli.py`, `update.py` | The `fulato` command, and updates |
| `fulato_studio/server.py`, `safety.py`, `connect.py` | The local server, what it lets through, and the AI connections |
| `fulato_studio/*.json` | Designs, transitions, filters, effects, sounds |
| `connect/bridge.mjs` | The MCP connection the AI app starts |
| `skills/fulato-studio` | What the AI learns about editing |

The preview in the browser and the export read the same files, so that they look the same. A new effect or design has to work in both.

## Tests

```powershell
.venv\Scripts\python -m unittest discover -s tests -t .
```

On macOS and Linux it is `.venv/bin/python`. If you add a tool, a guide or a design, the tests tell you which number or list in the guides has to change with it.

## Pull requests

- One change in one pull request, with a sentence about why.
- Say what you tried, and on which system. A picture helps for anything visible.
- Everything people read is in simple English.
- Use only code, fonts, sounds and pictures that you may share under the MIT license, or name their license. Please don't bring code from projects with another license.
- Nothing that needs an account, sends statistics or adds a watermark.

Fulato Studio is a project of its own: its engine, its look and its guides live here. A tested version becomes a release with `python tools/release.py`, and copies of the studio install only releases, never single commits. By sending a pull request you agree that your work is under the [MIT license](LICENSE).
