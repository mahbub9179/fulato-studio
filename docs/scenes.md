# Video from code

A scene is a small web page that is drawn frame by frame and becomes a clip on your timeline. Use it for what no camera filmed: titles, charts, maps, app screens, explainers, 3D.

You can ask your AI for one, start from a ready graphic in **Motion**, or write it yourself.

## In HTML

```html
<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <script src="assets/lib/motion.js"></script>
  <style>
    html, body { margin: 0; overflow: hidden }
    #bg { position: absolute; inset: 0; background: #0f1115 }
    h1 { position: absolute; left: 8%; top: 40%; margin: 0; font: 900 120px Inter; color: #fff }
  </style>
</head>
<body>
  <div id="root" data-composition-id="main" data-start="0" data-duration="4" data-width="1920" data-height="1080" data-fps="30">
    <div id="bg"></div>
    <div id="t" class="clip" data-start="0.2" data-duration="3.8"><h1 id="title">Hello</h1></div>
  </div>
  <script>
    window.__timelines = window.__timelines || {}
    const tl = motion.timeline({ paused: true })
    tl.fromTo("#title", { y: 80, opacity: 0 }, { y: 0, opacity: 1, duration: .6, ease: "power3.out" }, .3)
    tl.to("#title", { opacity: 0, duration: .3 }, 3.6)
    window.__timelines["main"] = tl
  </script>
</body>
</html>
```

`motion` is the studio's own library for timelines. It uses the names that most animated pages use, so most pages written for GSAP run as they are, and the clock of the page follows the film. A timeline that is not in `window.__timelines` works too: it starts with the film. The same is true for `requestAnimationFrame`, `setTimeout` and `performance.now()`. In a page that is placed inside another one, put the timeline into `window.__timelines`, or it starts with the whole film and not with its page.

## In React

Write one component in `scene.tsx`. It is drawn for every frame.

```tsx
import { useCurrentFrame, useVideoConfig, spring, AbsoluteFill } from "fulato"

export default function Scene() {
  const frame = useCurrentFrame(), { fps } = useVideoConfig()
  return <AbsoluteFill style={{ background: "#0f1115", alignItems: "center", justifyContent: "center" }}>
    <h1 style={{ color: "#fff", fontSize: 140, scale: spring({ frame, fps }) }}>Hello</h1>
  </AbsoluteFill>
}
```

`"fulato"` has:

| | |
| --- | --- |
| Time | `useCurrentFrame`, `useVideoConfig`, `Sequence`, `Series`, `Loop`, `Freeze` |
| Movement | `interpolate`, `interpolateColors`, `spring`, `Easing`, `Trail` |
| Chance that repeats | `random`, `noise` |
| Layout and text | `AbsoluteFill`, `fitText`, `Mark` (hand-drawn underline, circle, box, highlight, strike and brackets) |
| Changes between parts | `Transitions` (fade, slide, push, wipe, iris, zoom, blur, flip) |
| Files and sound | `asset`, `useSound` for pictures that move with music |

You can also import `react`, `motion`, `three` and the scene's own files.

## Rules that keep a render exact

- The picture depends only on the time. No `Date.now()`, no plain `Math.random()`, no network.
- In HTML, one paused timeline for each composition, registered under its id.
- Move what is inside a timed `.clip`, not the `.clip` itself.
- Animate transforms and opacity, not `left`, `top` or `width`.

The studio checks a scene and says what is wrong before it is rendered.

## On the timeline

Click the clip of a scene and open **Scene** in the inspector. The words, colors, length and pictures of the code are fields there. Change one and the viewer shows it at once; a moment later the clip has its new file. Only the letters of that field change in the code, so everything you wrote by hand stays. If the code was changed meanwhile, nothing is overwritten and the fields show the new state.

It works the other way too: change the code in the **Code** tab of the editor, in your own code editor, or let your AI app do it. The open viewer follows in under a second for most scenes. Pull the end of the clip to make the whole scene longer.

A new scene is on the timeline at once. Until its video is made, the viewer draws it from its code. An export waits for the video by itself.

### Layers

Open **Layers** in the editor and then the scene: every text, picture, shape and group in it, with its time. Click one to see where it is. The eye hides it, the code button goes to its line. A part that stands in for different things one after another has no eye, because hiding it would hide all of them.

Build a film from many small scenes instead of one long one. Captions and titles are best as texts on the timeline, and every card, logo and chart as a scene of its own. Then each can be moved, hidden or changed alone.

Hold a part in the viewer to change its place by hand: drag it to move it, a corner for its size, the handle above it to turn it. The arrow keys move it by one pixel, with `Shift` by ten. What you change is written into the scene as a few plain lines of CSS, so the code stays yours. A part that comes and goes with a script is moved in its code; the button beside it goes there.

### Many videos from one

Open **Variables** beside the code. Every row of the table is a video, and every column fills a word, a color, a number, a picture or the length of the scene.

1. *Open CSV or JSON*, or *Start a table* with what the scene says now. A column whose name is that of a field finds it by itself; for the others, choose above the column what it fills. A column called `Name` names the files.
2. *Look at row* shows the scene with the values of that row. A value that does not fit, such as a color that is none, is marked in red.
3. *Only the scene* makes a video of the scene for each row and puts them into Media. *The whole film* exports your film once for each row.

An empty cell leaves the scene as it is. Your scene itself does not change.

### Code

The **Code** tab shows the files of a scene. *New file* takes a name such as `parts/Card.tsx`; `import Card from "./parts/Card"` then works in `scene.tsx`. Pictures and other files of the scene are listed too: click one to put its name into your code. Changes are saved while you type, and mistakes are marked at their line.

- **Suggestions** come while you type, or with `Ctrl+Space`: the studio's functions, CSS, tags, file names, fonts and ready pieces such as *fade in* or *letters one by one*. `Tab` takes one and goes on to its next place. A missing import is added.
- **By hand.** Put the cursor on a color, a number or the name of an ease. A color field, a slider or a list appears below the code, and the viewer follows.
- **Find** with `Ctrl+F`, replace with `Ctrl+H`, search all files with `Ctrl+Shift+F`. All three take regular expressions, and `$1` in the replacement.
- **Go anywhere** with `Ctrl+P`: a file by its name, a part of this file with `@`, a line with `:`, a command with `>`.
- **Earlier versions** (the clock) keep the code from before every change, with the difference to now. *Bring this version back* restores it; the code from just now becomes a version too. Changes within 45 seconds are one version, and the last 80 are kept.
- **The Console** shows `console.log` and the mistakes of the running scene.
- **Your own editor.** The folder button opens the files of the scene. The viewer follows whatever you save there.

The keyboard button lists all shortcuts. `Esc`, then `Tab`, leaves the field.

### The whole film as code

Choose *The whole film* at the top of the Code tab. `film.json` holds every clip, text, overlay, sound, adjustment layer, marker and track:

```json
{
  "name": "Beach day",
  "clips": [
    { "id": "c1", "media": "a1b2c3", "file": "Beach.mp4", "in": 2, "out": 6, "speed": 2 }
  ],
  "texts": [
    { "text": "Day one", "start": 0.5, "dur": 2, "size": 90 }
  ]
}
```

Only what differs from the normal value is written. A new item needs no `id`, and a file can be named by its name in Media. *Put into the film* (`Ctrl+S`) uses your changes, and Undo takes them back. A value that is too large or not known is reported below the code. *Show on the timeline* selects the item your cursor is in.

### Fonts

These work by name in every scene, without a file or a link: Inter, Noto Serif, Noto Serif Bengali, Noto Sans Bengali, Baloo Da 2 and Galada. So do the fonts you added to the studio, and the fonts of your computer.

- **As a clip or as a layer.** A scene without a background can lie see-through over your footage.
- **Change the words.** The **Scenes** page shows the values of a scene: words, colors, numbers.
- **Replace.** Change the scene and place it again. The new version takes the place of the old one in that project.
- **Many versions.** Ask for one version for each name, language or price from a list, open **Variables** in the editor, or use a CSV file with the [command line](command.md).
- **Check it.** **Check the scene** finds missing files, fonts and ids, text outside the safe area or over a face, and errors in the code, each with its file and line.
- **A website.** Ask your AI to capture a page. It brings the colors, fonts, logo and pictures of that page for your scene.

## If your whole work is code

Look at Remotion too. The [comparison](compare.md) says when they fit better.
