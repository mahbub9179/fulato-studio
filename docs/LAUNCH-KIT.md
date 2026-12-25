# Launch kit

Texts for telling people about Fulato Studio 1.4.0. Change them to your own words before you post: people notice a text that was pasted, and so do moderators. Post in one place at a time, stay for the first hours, and answer every question.

**Before the first post**

- [ ] The release is public, and the installers were tried on a real Windows, macOS and Linux computer.
- [ ] The video in the README plays, and the pictures show the current version.
- [ ] You have read the rules of the place, on that day. Many communities limit posts about your own project.
- [ ] You say that it is your project.
- [ ] No votes are asked for, bought or arranged. Hacker News, Product Hunt and Reddit all forbid it.

**Facts to keep straight**

| Say | Do not say |
| --- | --- |
| Free, MIT, no account, no watermark | "Better than Resolve" (color and sound there are ahead) |
| Your AI app gets transcripts and still frames, not your video files | "Nothing ever leaves your computer" (the AI app sends what it is given to its own service) |
| Made on Windows 11, tried on macOS and Linux on rented computers | "Works perfectly everywhere" |
| The installers are not signed, and here is why | Nothing about it |

---

## Hacker News

**Title**

> Show HN: Fulato Studio – Open-source video editor that your AI app can operate

**Link:** https://github.com/mahbub9179/fulato-studio

**First comment**

> Hi HN. This is a video editor that runs on your own computer and has an MCP server built in. You can edit by hand like in any editor, or ask the AI app you already use, and it works on the same timeline while you watch.
>
> I wanted the result to stay editable. Many AI video tools give you a finished file. Here you get clips, titles, keyframes and a color grade that you can change, and every step of the AI is one step of undo.
>
> How it works: the server is Python, the editor is React. Films are drawn frame by frame in several headless Chrome tabs with a fixed clock, so a frame is the same in the preview, in a part of the film and in the export. FFmpeg decodes and encodes. Scenes can be written in HTML or React and lie on the timeline beside real footage. The AI has 47 tools. It sees real frames and transcripts and has to check its work, for example for text over faces, before it exports.
>
> Numbers from my computer (i5-12600K, RTX 3090 Ti): a stress film of 20 minutes with 120 clips, 400 captions and 70 sounds is exported in full HD in 19 minutes and takes 5.3 GB of memory at most, no more at the end than at the start.
>
> What is weak: it is young, and I made it on Windows. macOS and Linux are tried on rented machines, but few people have worked there for long. The installers are not signed. The phone layout is basic. Color and sound in Resolve are ahead.
>
> MIT, no account, no telemetry of ours. MediaPipe, which finds faces, reports its own use to Google; that is blocked on Windows, and the privacy page says what we know about the other systems.
>
> I would like to hear what breaks on your computer, and which tools an AI is missing to cut well.

**Questions that will come**

- *Why not a plug-in for Resolve?* Its built-in connection needs the paid Studio version, and a free editor should not depend on a paid one.
- *How is it different from Remotion?* Remotion is a library to build video in React, and very good at it. This is an editor for real footage that can also take React scenes. The comparison page says when to choose Remotion.
- *Does it work with local models?* With any app that speaks MCP. Small models often lose track of a long edit. Say which one you tried yourself.
- *Why Chrome?* Text, fonts, CSS and WebGL already work there, for every language. A small headless build is used, not your own browser.

---

## Product Hunt

**Name:** Fulato Studio

**Tagline (60 characters at most)**

> The open-source video editor your own AI can use

**Description (260 characters at most)**

> Ask Claude, Codex, Cursor or Gemini for a video and watch it being edited on a real timeline. Then change anything by hand: cuts, captions, color, sound, effects. Free and MIT, on your own computer. No account, no watermark.

**Topics:** Open Source, Video, Artificial Intelligence

**First comment**

> Hello! I make Fulato Studio.
>
> You ask the AI app you already have: "Make a 30 second vertical video from these clips, cut the pauses, add captions and quiet music." The edit appears on a timeline. When you don't like a cut, you move it yourself.
>
> New in 1.4: a storyboard that becomes a timeline, cuts on the beat of the music, a frame that follows the person when you change the shape, finished thumbnails, 50 LUTs, packs from GitHub, and installers for Windows, macOS and Linux.
>
> It is free, without a paid plan. The AI app you connect may have its own price.
>
> What would you like to make first? I read everything here.

**Pictures, in this order:** the 50 second film, the editor while an AI works, the text designs, the color page, a thumbnail before and after, the storyboard.

---

## Reddit

Read the rules of each community first. Some allow your own project only on certain days, or only with a certain flair. Never post the same text in several places on one day.

### r/ClaudeAI

**Title:** I built a free video editor that Claude can operate through MCP, on a real timeline

> I made this, it is open source (MIT) and free.
>
> Claude Code or the Claude desktop app connects to an editor on your computer. It has 47 tools: cut, caption, color, mix, motion graphics, export. You see each change on the timeline, can press Stop, and undo it step by step.
>
> What helped most to get good edits:
>
> 1. Claude has to look. It gets real frames of the result, not only an "ok".
> 2. One tool takes many steps and does all of them or none. A half-finished edit is worse than an error.
> 3. A check before the export: text over faces, words cut in half, black frames.
> 4. A skill that says how a vlog, a podcast or an ad is cut.
>
> A request to try: "Make a short vertical video from talk.mp4 in my Downloads folder. Cut the pauses, add captions, a title and quiet music."
>
> Repository: https://github.com/mahbub9179/fulato-studio
>
> It is young, and best tested on Windows. I would like to see where Claude makes bad cuts, so that I can improve the tools.

### r/LocalLLaMA

**Title:** Open-source video editor with an MCP server: speech, captions, voices and rendering all run locally

> My project, MIT.
>
> The editor, Whisper captions, Kokoro voices, face tracking, background removal and rendering run on your computer. The language model is yours to choose: any app that speaks MCP can drive it, so a local model works when your app can call tools.
>
> To be honest about it: 47 tools with long timelines are hard for small models. If you try one, please tell me the model, the context length, and where it lost track. I would like to make a smaller set of tools for that.
>
> No account and no usage statistics. The privacy page lists every time it goes online, mostly to load models once.
>
> https://github.com/mahbub9179/fulato-studio

Before posting: try at least one local model yourself, and write which one and how it went. This community asks for that first.

### r/VideoEditing

**Title:** Free open-source editor with color page, mixer and nodes. Looking for editors who tell me what is missing

> I make this editor, and it is free (MIT, no watermark, no account).
>
> It has a normal timeline, a color page with wheels, curves, scopes and LUTs, a mixer, effect nodes, a photo page, and exports from MP4 to ProRes and DNxHR. The cut goes to Resolve, Premiere or Final Cut as FCPXML, EDL or OpenTimelineIO. If you want, an AI app can do the boring parts, such as cutting pauses or lining up cameras. It works just as well without one.
>
> It does not replace Resolve for a colorist. I would like to know what stops you in the first ten minutes: shortcuts, trimming, something that does not feel right.
>
> https://github.com/mahbub9179/fulato-studio

---

## Video for X and YouTube Shorts (30 seconds, vertical)

| Time | Picture | Words on the picture |
| --- | --- | --- |
| 0–3 | A folder with nine phone clips | Nine clips. One sentence. |
| 3–7 | The request is typed into the AI app | "30 seconds, vertical, cut to the beat" |
| 7–15 | The timeline fills, the flower goes from clip to clip | It edits on a real timeline |
| 15–20 | A hand moves a cut and changes the title | Change anything yourself |
| 20–27 | The finished film, full size, with its sound | *(no words)* |
| 27–30 | Logo, address | Free. Open source. On your computer. |

**Text for X**

> I made a video editor that your own AI can operate.
>
> You ask. It cuts on a real timeline, on your computer. Then you change what you like.
>
> Free, MIT, no account, no watermark.
> https://github.com/mahbub9179/fulato-studio

Record one real run. Speeding it up is fine; write "sped up" on the picture.

## Video for YouTube (3 minutes)

| Time | What is shown | What is said |
| --- | --- | --- |
| 0:00 | The finished film for ten seconds | "This was cut by an AI, and every cut in it can still be moved." |
| 0:15 | Installing: the installer, and the question of Windows about it | "It is free. The installer is not signed, so Windows asks once. The guide says why." |
| 0:40 | Connect AI, one press, restart the app | "I use the AI app I already have. There is no key to paste." |
| 1:00 | The request, then the edit as it happens | "It reads what is said, looks at the frames, and works on the timeline. Stop is always there." |
| 1:45 | Changing it: a cut, a caption style, a LUT with pictures of the clip | "I like most of it. This cut comes too early, and I want it warmer." |
| 2:15 | Smart Reframe to 9:16, then a thumbnail | "The same film for the phone. The frame follows the person." |
| 2:35 | Export with the flower, the checked file | "It looks at the finished file too: black frames, captions that are cut off, sound that is too loud." |
| 2:50 | The repository | "It is young. Tell me what breaks." |

**Title:** I let my AI edit a video on a real timeline (free and open source)

**Description**

> Fulato Studio is a free, open-source video editor for Windows, macOS and Linux that AI apps can operate through MCP.
>
> Get it: https://github.com/mahbub9179/fulato-studio
>
> 0:00 The result
> 0:15 Install
> 0:40 Connect an AI app
> 1:00 The edit
> 1:45 Changing it by hand
> 2:15 Another shape and a thumbnail
> 2:35 Export
