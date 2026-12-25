# Install Fulato Studio

[Installers](#installers) · [Windows](#windows) · [macOS](#macos) · [Linux](#linux) · [Update](#update) · [Remove](#remove) · [Common problems](#common-problems)

## What you need

| | |
| --- | --- |
| **System** | Windows 10 or 11, macOS 15 or newer on Apple silicon, or 64-bit Linux on an Intel or AMD processor |
| **Disk** | About 3 GB for the studio, and room for your videos |
| **Programs** | Git, [uv](https://docs.astral.sh/uv/), Node.js 22 or newer, FFmpeg |
| **Graphics card** | Not needed. The encoder of an NVIDIA, Intel, AMD or Apple chip is used when it is there |

uv brings the right Python by itself, so you don't need to install Python.

Fulato Studio is made on Windows 11 and used there every day. On macOS 15 and 26, Ubuntu 24.04, Debian 13 and Fedora 43 it is set up and tried on fresh rented computers: an AI app connects, makes a scene, a title and music, and exports a film. Nobody has worked with the editor on such a computer for long yet, and graphics cards and microphones were not part of that test. Please [tell us](https://github.com/mahbub9179/fulato-studio/issues/new/choose) what you find.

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

## Installers

They are on the page of the [newest release](https://github.com/mahbub9179/fulato-studio/releases/latest), with their SHA-256 checksums in `installers.sha256`. Each one brings the studio and uv. The first start loads the rest, as in the table above, in a window that shows how far it is. If that stops, open the studio again: it goes on from there.

Before an installer is published, it is installed, started, closed and removed on a fresh rented computer of its system.

**They are not signed.** A certificate costs money every year, and this project has none. So your system asks once:

- **Windows:** "Windows protected your PC" appears. Press **More info**, then **Run anyway**.
- **macOS:** the first start is refused. Open **System Settings > Privacy & Security**, scroll down, press **Open Anyway**, and open the studio again.

If you would rather not do that, use Git as described below. It is the same studio.

| | Where it goes | How to remove it |
| --- | --- | --- |
| `Fulato-Studio-…-Setup.exe` | `%LOCALAPPDATA%\Programs\Fulato Studio`, without an administrator. Shortcuts in the Start Menu and, if you want, on the desktop | Windows **Settings > Apps**. It asks whether to keep your projects |
| `Fulato-Studio-…-arm64.dmg` | Drag it to **Applications**. The studio itself lives in `~/Library/Application Support/Fulato Studio/studio`, so that it can update itself | Run the line below, then put the app in the Trash |
| `Fulato-Studio-…-x86_64.AppImage` | `~/.local/share/fulato-studio`, with an entry in the menu and the command `fulato` | Run the line below |

```bash
# macOS
sh ~/Library/Application\ Support/Fulato\ Studio/studio/packaging/unix/studio.sh --remove
# Linux
sh ~/.local/share/fulato-studio/packaging/unix/studio.sh --remove
```

It asks before it deletes your projects. Without a yes they stay.

**On a Mac** the studio needs FFmpeg and Node.js from [Homebrew](https://brew.sh). When one is missing, the setup asks whether it may install it. Without Homebrew it says so and stops.

**On Linux** install FFmpeg, PortAudio and Node.js 22 first, as in [the programs](#1-the-programs). The setup says when something is missing, and never uses sudo by itself. Instead of the AppImage you can run:

```bash
curl -fsSL https://raw.githubusercontent.com/mahbub9179/fulato-studio/main/packaging/unix/get.sh | sh
```

It takes the newest release, compares its checksum and installs it in the same place. You can [read it first](../packaging/unix/get.sh).

**To stop the studio,** choose **Fulato Studio > Quit Fulato Studio** in its menu. Closing the window alone leaves it running for connected AI apps.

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
   brew install git uv node ffmpeg-full
   ```

   `ffmpeg-full` is the complete FFmpeg. The smaller `ffmpeg` works too, but it can't show the colors of HDR footage, which iPhones film by default.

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

Fedora:

```bash
sudo dnf install git curl ffmpeg-free portaudio nodejs npm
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
```

At its end, setup looks whether your system has all that is needed to draw films. If something is missing, it shows the lines to run, and changes nothing by itself. Run them, then `./install.sh` again. You may see:

- **Libraries of the system.** A computer without a desktop often lacks some that the drawing browser needs.
- **A small AppArmor profile.** Ubuntu 23.10 and newer don't let a browser from another place lock itself in. The profile allows it for this one program.
- **The full FFmpeg.** The one that comes with Fedora can't write H.264. The full one is in RPM Fusion.

When setup says it is ready:

```bash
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

From version 1.1.0 on, the studio updates itself. Once a day it looks for a finished release. It loads it, compares its SHA-256 checksum with the one that was published, and installs it when no editor is open, no AI app is working and nothing is exported, or the next time you start it.

- **Look now, install now, switch it off:** **Help > Updates** in the editor, on the page **Connect AI** under **Updates**, or `fulato update` in a terminal.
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

Installed with an installer? See [Installers](#installers). With Git:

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

**"The browser that draws the films can't start on this Linux yet."** Run `./install.sh` again. It names the lines that are still to be run.

**Something else.** [Open an issue](https://github.com/mahbub9179/fulato-studio/issues/new/choose) with your system, what you did and the last lines you saw.
