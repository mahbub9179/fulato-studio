# Changes

What each release brings. The studio installs only releases, never single changes.

## 1.5.0

- **Layers.** The new tab beside your media lists everything the film is made of: every track with its texts, overlays, clips and sounds. Open a scene and you see what lies inside it, down to a single word or shape. Click one and the viewer frames it and goes to its moment. The eye hides it; the code button opens the line where it is written.
- **Code.** The scenes of your film have a tab of their own in the editor: files with new, rename and delete, colors for HTML, CSS and TypeScript, and every mistake marked at its line. What you type shows in the viewer in a moment. *New page* and *New React scene* start one from nothing.
- **A real code editor.** Suggestions while you type, with the missing import added for you; find and replace in one file or in all; a field that jumps to any file, part, line or command (`Ctrl+P`); brackets and tags that close themselves; lines moved, copied and commented with the usual keys. Put the cursor on a color, a number or an ease and change it with a color field, a slider or a list while the viewer follows. The **Console** shows what the scene writes and where it breaks.
- **Earlier versions of your code.** Before every change, yours or an AI app's, the code is kept. See the difference and bring it back in one press.
- **The whole film as code.** Choose *The whole film* in the Code tab: every clip, text, overlay, sound and track in one short file. Change it, press *Put into the film*, and Undo takes it back like any other step.
- **A scene is on the timeline at once.** Before, a see-through scene of a minute was drawn for three minutes before you saw it. Now the viewer shows it from its code right away, its video is made in the background, and an export waits for it by itself.
- **The studio's fonts by name.** Baloo Da 2, Noto Serif, Noto Serif Bengali, Noto Sans Bengali, Galada and Inter are in the font list of texts and captions, and they work inside every scene without a file or a link. So do the fonts you added yourself.
- **AI apps build in layers.** They are told to make captions as texts and every card or logo as a scene of its own on a named track, and get a hint when everything sits in one long scene. The new tool `scene_layers` shows what lies inside a scene, and hides or shows a part.
- **Hold it in the viewer.** Drag a word, a picture or a shape inside a scene to its place, pull a corner for its size, turn it with the handle above it. The arrow keys work too. What you change is written into the code as plain CSS.
- **Keyframes in rows.** Open the keyframes of a clip, a text or an overlay under its track: one row for each thing that changes. Drag the diamonds, choose how it gets from one to the next, add and delete them there. Texts and overlays have keyframes for place, size, turn and opacity now.
- **Many videos from a table.** The new tab **Variables** fills a scene from a CSV or JSON file, or from a table you type: a video for each row, of the scene alone or of the whole film.
- **Every export in one list.** The new tab **Renders** shows what was made, when, and how long it took. Watch it, find its file, use it in another film, export it again or delete it. An export that failed says why.
- **Exports are much faster when scenes lie over the film.** Their see-through videos are laid over the picture without a browser. On our test computer, a reel of 68 seconds with captions and cards that took over six minutes takes one now.
- **Tracks in the order you like.** Drag a track by its name, or press `Alt+Up` and `Alt+Down`. **Solo** shows only the tracks you choose, or lets you hear only them, in the viewer and in the export. A right-click on a track has it all.
- **Safe Zone** is in Creator mode too, and on a phone the new tabs are in the bar at the bottom.
- **For AI apps:** the step `track` (name, order, solo, mute, hide, lock), `fields` in `make_versions` for any word, color or picture of a scene, and `options` with `exports` for the films made so far.
- **AI apps edit code exactly.** `edit_scene` takes line numbers, a patch, or only the fields to change, shows the most similar lines when something does not fit, answers with the difference, and restores earlier versions. `read_scene` searches all files. `get_project` with `detail: code` and the step `code` do the same for the whole film. Ask an AI about "this line": it knows what is open and marked in the Code tab.
- **Linux: colors and effects on computers whose driver gives the browser no 3D.** Exports with a look came out wrong there. The processor draws them now.
- **Mac and Linux: no browser stays behind** when Fulato Studio is ended by force just as an export begins.
- **Linux: the administrator (root) can save films in the own home folder.**
- **The frame around a held layer stays on it** when the viewer moves, such as when a panel beside it gets wider.
- **The viewer gets every file of a scene**, also in the moment its new code goes in.
- **You can edit one film while an AI works on another.** Only the film the AI is working on is locked. Before, the whole studio was.
- **A clip no longer loses its scene** when the page was closed while the scene's new video was being made.
- **A film made only of scenes or overlays can be exported.** It asked for a clip before.

## 1.4.1

- **Exports work again with the newest Chrome and Edge (159).** A computer where the studio draws with one of these could not make films any more.
- **An export no longer stands still for ever.** This happened with the FFmpeg of Chocolatey or Scoop, and when one part of a film took much longer than the others. An export that really gets no further now ends by itself and says why.

## 1.4.0

- **The flower does the work.** While an AI edits, the flower of the studio flies to the item that is being changed, dances there and says what is done. It sways when the AI thinks. The large box in the middle is gone; a small bar at the top shows the app, the time and **Stop**.
- **A small export.** The flower dances in a ring that fills up, with the percent next to it. Press it for the steps and the load of the computer.
- **Cut to the beat:** one button over the timeline (or `cut_to_beats` for an AI) moves every cut, and the middle of every transition, onto the beat of the music. Titles, captions and other sounds go along. On every beat, or every 2, 4 or 8, with a small push in on each cut if you like.
- **Another shape, and the person stays in it:** Smart Reframe looks at the faces in every clip. The frame rests while somebody sits, follows softly when they walk, and starts afresh at every cut. It is a normal keyframe track, so it can be changed by hand: **Framing** in the inspector, with **Follow the subject** and **Hold still**. An export in more than one shape is framed for each of them.
- **Thumbnails in one press:** the Thumbnail Studio (Creator menu, Deliver and Photo page, Quick Export) finds the sharpest moment with open eyes and an expression, gives the face light and depth, can put the person in front of a calm background, and sets your words where they are largest without covering the face. The 103 text designs are there too. Everything can still be changed by hand. PNG or JPG, 1280 x 720, 1080 x 1920 or square. For an AI: `make_thumbnail`.
- **Storyboard:** Production > Storyboard turns a topic or a script into scenes, each with its length, picture, headline, spoken words and camera move. Change what you like, then *Build Timeline from Storyboard* speaks the words, finds the pictures by their names in your files (or in free libraries, if you allow it), and lays out titles, captions and music. An AI app writes the scenes with `plan_film`.
- **Compound clips hold everything.** Choose clips together with the titles, overlays, sounds and adjustment layers over them, right-click, *Create compound clip*: they become one clip that can be moved, sped up and graded as one. Open it to change what is inside, or break it apart and every item is back, also when the clip has moved. For AI apps: the steps `compound` and `break_apart`.
- **Your own ElevenLabs or OpenAI voices, if you want them.** Preferences > Voice Services takes your key, checks it, keeps it encrypted on your computer, and puts the voices of your account into *Text to speech* and `make_voice`. The voices of the studio stay the default: free, without an account, without the internet.
- **A voice for each language.** Text to speech finds the language of your text and takes a voice that speaks it: English, Spanish, French, Italian, Portuguese, Hindi and Bengali. For another language it says so, where before an English voice read it wrongly.
- **50 LUTs that are always there.** Cinema, film, vintage, clean, places, and black and white. They are made by the studio itself, so nothing is downloaded and nobody has to be credited. The list shows your own clip through each one.
- **Packs:** looks, LUTs, text designs, effects and motion scenes from other people, as a `.fulato-pack.zip`, as a single file, or straight from a repository on GitHub. **Import Pack** under Creator > Add-on Packs, or `fulato pack install`. The [guide](docs/packs.md) shows how to make one.
- **Installers** for Windows (`.exe`), macOS (`.dmg`) and Linux (`.AppImage`, or one line in a terminal). They are not signed; the [install guide](docs/install.md#installers) says what your system asks and why.
- **Every graphics chip helps.** Exports are encoded by NVIDIA, Intel Quick Sync, AMD or Apple VideoToolbox, whichever is there. When one fails in the middle, the processor takes over and the export goes on. The Deliver page says which one is used. NVIDIA and Intel are tested on real hardware, AMD and Apple not yet.
- **An export that was interrupted goes on.** After a crash, a power cut or a restart, the finished parts are used again. On macOS and Linux too, nothing of it keeps running in the background.
- **Long films need much less memory.** A film of 20 minutes with 120 clips in full HD now needs 5.3 GB at most, as much at the end as at the start (3.6 GB as a small draft). Before, every clip that had been shown kept a program open and its last picture in memory, and memory grew until the end.
- **Autosave every 30 seconds.** If the studio ended unexpectedly, the next opening shows what was saved and asks which version you want.
- **A calmer editor.** Five text sizes instead of fifteen, none smaller than 11 pixels, and one filled button on each page. The curves no longer run under the scopes, the buttons of the Audio page no longer touch, and the zoom of the timeline is always in reach.
- **On a phone** the name of the project can be read, and the tools over the timeline have the whole row. Motion Graphics is also in the Creator menu.
- **A reloaded page** opens your project again.
- **"Also open in another window"** goes away as soon as the other window is closed.
- **Quit ends the program.** Fulato Studio > Quit used to close only the project. It now stops the studio, and asks first when something is still being made.
- **About** at the end of the menu bar: the studio, its version and source code, and the person who makes it.
- **Update from anywhere:** Help > Updates, or `fulato update` in a terminal.
- **The editor opens faster:** the page loads a third of what it loaded before; the rest comes when it is needed.
- **Exact frames:** a clip that starts between two frames of its file, and a film that is drawn in parts, show the very same frame everywhere: in the export, in a part of it and in a single picture.
- **Repaired:** the stair-like corners around big outlined letters, a stopped full HD export that began again from zero, LUTs that were missing on the small pictures of the Color, Cut and Production pages, a Shot Match that came out too dark when a shot has a large even area, three star effects, seven transitions that left black corners, the feather and strength of the gradient mask, the dust effect, and an export that could stop at its start when another one was tidying up. Menu entries that could never be used are gone.

## 1.2.1

- **How many people use it:** Help > How Many People Use It shows about how many studios were used on each of the last days, from the public counters of GitHub. Nobody is followed; [how it works](https://github.com/mahbub9179/fulato-studio/blob/main/docs/privacy.md).
- The studio looks for a new version once a day, not at every start.

## 1.2.0

### Editor

- **Camera moves:** aim at a point of the picture, push in, stay, and come back, with ready moves (punch in, hard cut in, bounce, slow push, pull out). They become normal keyframes, so the curve can be changed by hand. In the inspector under Animation.
- **A cut inside an eased move keeps its curve** when an AI app or a tool makes the cut, as it already did by hand.
- The viewer shows its picture right after opening and on every page. It stayed black when the picture engine loaded slowly, when the window was in the background, and after the graphics card was lost. Without WebGL 2 the picture is painted plain, and the viewer says that the export has the effects.
- While a film is still loading, the studio shows the picture at the playhead. The playhead of every project stays where it was.
- **My Libraries:** choose the folders with your memes, sounds, music, B-roll and brand files once, and they are there in every project. Search by name, folder or tag and drag onto the timeline; the files stay where they are. A folder that was chosen by a link or a short name is found under both names.

### Export

- **Every export is checked before it is called finished:** pictures that are black for more than 0.3 seconds, pictures that stand still while the clip moves, captions that are cut off, and sound over -0.5 dBTP. Each place is listed with its time, and a click goes there. Fades, black clips, stills and a source that stands still itself are not reported.

### Other editors and the window

- **The timeline for Final Cut Pro, DaVinci Resolve and others, with one click.** The Deliver page has the buttons FCPXML and EDL below the settings. The FCPXML file now says where every clip lies on this computer, has the right size for every clip, handles pictures as stills, and is exact at 29.97 and 23.976 pictures a second. The EDL file lists clips and sounds in the order of the film. Color and effects stay in Fulato Studio.
- **A window of its own.** `Start.bat --app` or `./start.sh --app` opens the editor without tabs and address bar, in Chrome or Edge. These browsers can also install it as an app.

### Color

- **Your own looks.** The Color page has a new tab, Looks: save the grade of a clip with its color nodes, use it on any clip of any project, rename it, and share it as a `.fulato-look.json` file. Presets that you saved in the inspector before are moved there.
- **Match a reference.** Choose a picture or video, and one clip or every clip gets its brightness, contrast, warmth in shadows and highlights, and color strength. The result is an ordinary grade that you can change. For AI apps: `match_color` and `save_look`. In a test with 28 pairs of similar shots and a known grade, the difference to the right colors fell from 17 to 6 of 255; between very different shots only from 17 to 15, so look at the result and lower the strength if needed.

### Speed

- **A scene that looks the same is not drawn again.** The studio knows a scene by everything in it: code, files, values, size, length and pictures a second. Change a word and change it back, or use the same scene twice, and the film is there at once: 0.1 s instead of 8.5 s for a scene of 10 seconds in Full HD.
- Scenes, titles and effects are drawn by up to eight workers in three browsers, before by up to five in five. A new scene takes 9 to 17 percent less time, a film with effects 7 to 10 percent less, on a computer with 16 threads.
- A long file in a scene that was replaced by another one of the same size is noticed.

### For AI apps

- **New step `camera_move` in `edit_project`:** `{start, duration, from_scale, to_scale, x, y, hold, return_duration, ease}`. The point x, y stays in its place while the picture grows around it. Eases: `expo.out`, `power3.out`, `back.out`, `cubic`, `smooth`, `linear`. The older `zoom` step is now its short form, keeps the clip's own size and takes these names too.
- `find_local_media` searches My Libraries. What it finds can be used at once, without importing it. Only folders that the person at the computer added are read.

### Free media

- Downloads from Wikimedia Commons work again. They were refused with "429 Too Many Requests", because the studio did not say who it is.
- When a library is busy, the studio waits as long as the library asks, tries again, and then looks in the other libraries. An AI app gets similar files from elsewhere when a download fails.

### macOS and Linux

- **Set up and tried on real macOS and Linux computers,** from the first command to a finished film. At its end, setup looks for what is still missing (libraries of the system, the browser's permission to start, H.264) and shows the lines to run. It changes nothing by itself.
- **HDR footage on macOS keeps its colors.** Install `ffmpeg-full` from Homebrew: the studio uses it when it is there, and setup says when it is missing. The smaller `ffmpeg` can't read the colors that iPhones film in by default.
- A film on macOS no longer waits half a minute before it is drawn. The studio looked up the name of its own address, which took about 35 seconds on some Macs.
- Titles on Linux use the studio's own fonts where the fonts of Windows are missing.
- **A film no longer fails because the browser gives no picture.** On Linux this happened in about one of 300 short films. The studio now opens the page again in a new browser and finishes the film.

### Updates

- An update could go on running parts of the version before, because Python had kept them. They are now removed first.

### For people who change the code

- The file of the editor page is split: `Editor.tsx` had 5,757 lines and has about 1,180. The viewer, the timeline, the inspector, the library, the tools and the parts of a project are files of their own in `app/src/edit`. The other seven pages were already separate. Nothing looks or works differently; a new test walks through every page.

## 1.1.0

**Faster.** Its own engine draws titles, scenes and web pages, and plain footage goes through FFmpeg only. Several clips are imported at the same time on the graphics card. Speech recognition uses an NVIDIA card without the large AI packages.

**HDR footage from phones** no longer waits. An export takes only the frames it uses, straight from the original, in the same colors as before. The large copy that some tools need is made in the background, stands still while a film is exported, and keeps every picture at its own time. A film in 4K is drawn from the original, not from that copy.

**Speech in Bengali, Hindi and other languages with many signs** is written to the end. Long sentences used to stop after some seconds, in the middle of a word.

**Simpler.** Creator Mode has four tabs: media, text, look and sound. One switch at the top brings all eight pages of Pro Mode.

**Scenes made from code are clips.** Their words, colors and length are fields beside the viewer, and a change in the code shows at once.

**Pages that move by their own clock** (a plain timeline, `requestAnimationFrame`, timers) start exactly with the film, however long they take to load.

**Mistakes are found before the export**, with file and line: missing files and fonts, words outside the picture, gaps, empty scenes.

**The `fulato` command** previews, checks, renders, and makes many films from a table, without the editor.

**Show a draft to somebody:** one file or a link in your own network, with notes at a time and an approval.

**Better cut-outs.** Full HD, calm edges, small people in detail, and a switch for only the main person, so that others or a building behind are left out.

**65 new clip effects**, from falling leaves and fog to fireworks, blueprints and broken glass. Wavy, Ripple and Heat haze now really make waves.

**Videos inside a scene** follow every movement you give them, and `loop` runs them again.

**Nobody is told.** MediaPipe, the library that finds faces, reported every use to Google. On Windows the studio now blocks that; [Privacy](docs/privacy.md) says how it is on other systems. The speech model is no longer looked up on the internet each time.

**No black end by surprise.** When the music is longer than the pictures, the export window says so and ends it with one click. A double click in the middle of a file in Media puts it on the timeline again.

**AI tools** that work on a whole file say so when a part of it was asked for.

**Exports** go into any folder you name, and file names keep one ending.

**Smaller setup.** Speaking voices load with the first voice you make.

**Updates** are loaded and checked by the studio itself, and go in when nobody works with it. You can switch this off, or go back to the version before.

## 1.0.0

The first version.
