# Install Fulato Studio

[Windows](#windows) · [macOS](#macos) · [Linux](#linux) · [Update](#update) · [Remove](#remove) · [Common problems](#common-problems)

## What you need

| | |
| --- | --- |
| **System** | Windows 10 or 11, macOS 15 or newer on Apple silicon, or 64-bit Linux on an Intel or AMD processor |
| **Disk** | About 3 GB for the studio, and room for your videos |
| **Programs** | Git, [uv](https://docs.astral.sh/uv/), Node.js 22 or newer, FFmpeg |
| **Graphics card** | Not needed. With an NVIDIA card, exports are encoded on the card |

uv brings the right Python by itself, so you don't need to install Python.

Fulato Studio is made and tested on Windows 11. For macOS and Linux we checked that every Python package has a ready build, but the whole studio has not been run there yet. Please [tell us](https://github.com/mahbub9179/fulato-studio/issues/new/choose) what you find.

## What setup downloads

| Step | Size |
| --- | --- |
| Python packages | about 400 MB |
| The editor page | about 60 MB |
| The browser that draws films | about 120 MB |
| The builder for scenes | about 12 MB |
| Face models | 20 MB |
| Speaking voices, with the first voice you make | 354 MB |
| Speech recognition, with your first captions | 0.5 GB |

`--plan` shows this list for your computer and changes nothing. If setup stops, run it again: finished steps are skipped.

## Windows

1. Install [Git](https://git-scm.com/download/win) if you don't have it.
2. Open PowerShell in the folder where the studio should live:

   ```powershell
   git clone https://github.com/mahbub9179/fulato-studio
   cd fulato-studio
   .\Install.bat
   ```

   Setup asks before it installs uv, Node.js or FFmpeg with winget. Say yes, or install them yourself and run it again.
3. Start the studio:

   ```powershell
   .\Start.bat
   ```

The editor opens at `http://localhost:8770`. Keep the small black window open while you work; closing it stops the studio.

You can also double-click `Install.bat` and `Start.bat` in the folder.

## macOS

You need a Mac with Apple silicon (M1 or newer) and macOS 15 or newer. Some packages have no ready build for Intel Macs or for older systems.

1. Install [Homebrew](https://brew.sh), then the programs:

   ```bash
   brew install git uv node ffmpeg
   ```

2. Get the studio and set it up:

   ```bash
   git clone https://github.com/mahbub9179/fulato-studio
   cd fulato-studio
   ./install.sh
   ```

3. Start it:

   ```bash
   ./start.sh
   ```

The editor opens at `http://localhost:8770`. Press Ctrl+C in the terminal to stop the studio.

Different from Windows: the spelling check is not there, because it uses the one in Windows. Final Cut keyboard shortcuts are in the settings.

## Linux

A 64-bit Intel or AMD computer.

### 1. The programs

Ubuntu 26.04 has a Node.js that is new enough:

```bash
sudo apt install git curl ffmpeg nodejs npm libportaudio2
```

Ubuntu 24.04 and Debian 13 bring an older Node.js. Install the rest from the system, and Node.js with [nvm](https://github.com/nvm-sh/nvm):

```bash
sudo apt install git curl ffmpeg libportaudio2
```

Install nvm as its page says, open a new terminal, then:

```bash
nvm install 22
```

On other systems, install Git, FFmpeg, PortAudio and Node.js 22 or newer with your own package manager.

### 2. uv

```bash
curl -LsSf https://astral.sh/uv/install.sh | sh
```

Open a new terminal afterwards.

### 3. The studio

```bash
git clone https://github.com/mahbub9179/fulato-studio
cd fulato-studio
./install.sh
./start.sh
```

The editor opens at `http://localhost:8770`. Press Ctrl+C in the terminal to stop the studio.

Different from Windows: the spelling check is not there, because it uses the one in Windows.

## Options

| | |
| --- | --- |
| `Install.bat --plan`, `./install.sh --plan` | Shows what is missing and how much it would download |
| `Install.bat --ai`, `./install.sh --ai` | Adds the large AI packages, about 3 GB, and the speaking voices. The versions were corrected; the full download has not been repeated since then |
| `Install.bat --gpu`, `./install.sh --gpu` | Speech to text on an NVIDIA card, about 1.3 GB, without the large AI packages |
| `Install.bat --voices`, `./install.sh --voices` | Loads the speaking voices now, 354 MB, for work without the internet |
| `Start.bat --port 9000`, `./start.sh --port 9000` | Uses another port |
| `Start.bat --app`, `./start.sh --app` | Opens the editor in a window of its own, without tabs and address bar. Needs Chrome or Edge |

The AI packages are for background removal, smooth slow motion, voice and music separation, AI remove and upscaling.

## Update

From version 1.1.0 on, the studio updates itself. When it starts, and once a day while it runs, it looks for a finished release. It loads it, compares its SHA-256 checksum with the one that was published, and installs it when no editor is open, no AI app is working and nothing is exported, or the next time you start it.

- **Look now, install now, switch it off:** on the page **Connect AI** under **Updates**, or in the editor's menu in Pro Mode.
- **Go back:** the version before is kept. The same window has **Back to**. A version that does not start goes back by itself, and is not tried again until you ask for it.
- **Your work stays.** An update never writes into `data/`, `models/` or `logs/`.
- **Only releases** are installed, never single changes that are pushed to the repository.
- **A copy made with `git clone`** moves to the release with git. When you have changed files or commits of your own, the studio leaves the copy alone and says so.

Version 1.0.0 can't do this yet. Update it once by hand: stop the studio, then in its folder

```bash
git pull
```

and run setup again (`.\Install.bat` or `./install.sh`). Only what changed is done.

## Your files

Projects, settings and models are in `data/` inside the studio's folder. Finished films go to `Videos/Edited` in your home folder. To keep a safe copy of your work, copy `data/`.

## Remove

1. In **Connect AI**, disconnect your AI apps.
2. Copy your projects out of `data/` if you want to keep them.
3. Delete the `fulato-studio` folder, and the small folder `.fulato-studio` in your home folder, which only remembers where the studio is.

Node.js, FFmpeg and uv stay, because other programs may use them.

## Common problems

**"uv" or "node" is not found right after it was installed.** Close the terminal, open a new one and run setup again.

**"Node.js … is too old."** Install version 22 or newer from [nodejs.org](https://nodejs.org) or with nvm.

**The page does not open.** Open `http://localhost:8770` yourself. If another program uses that port, start the studio with `--port 9000`.

**A download stopped halfway.** Run setup again. It continues with the step that was not finished.

**`./install.sh`: permission denied.** Run `chmod +x install.sh start.sh` once.

**"PortAudio library not found" on Linux.** Install `libportaudio2`, or `portaudio` on Fedora and Arch.

**Something else.** [Open an issue](https://github.com/mahbub9179/fulato-studio/issues/new/choose) with your system, what you did and the last lines you saw.
