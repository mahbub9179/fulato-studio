# Video from code

A scene is a small web page that is drawn frame by frame and becomes a clip on your timeline. Use it for what no camera filmed: titles, charts, maps, app screens, explainers, 3D.

You can ask your AI for one, start from a ready graphic in **Motion**, or write it yourself.

## In HTML with GSAP

```html
<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <script src="assets/lib/gsap.min.js"></script>
  <style>
    html, body { margin: 0; overflow: hidden }
    #bg { position: absolute; inset: 0; background: #0f1115 }
    h1 { position: absolute; left: 8%; top: 40%; margin: 0; font: 900 120px Inter; color: #fff }
  </style>
</head>
<body>
  <div id="root" data-composition-id="main" data-start="0" data-duration="4" data-width="1920" data-height="1080" data-fps="30">
    <div id="bg"></div>
    <div id="t" class="clip" data-start="0.2" data-duration="3.8" data-track-index="1"><h1 id="title">Hello</h1></div>
  </div>
  <script>
    window.__timelines = window.__timelines || {}
    const tl = gsap.timeline({ paused: true })
    tl.fromTo("#title", { y: 80, opacity: 0 }, { y: 0, opacity: 1, duration: .6, ease: "power3.out" }, .3)
    tl.to("#title", { opacity: 0, duration: .3 }, 3.6)
    window.__timelines["main"] = tl
  </script>
</body>
</html>
```

This is the [HyperFrames](https://github.com/heygen-com/hyperframes) format, so what you know from there works here.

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

You can also import `react`, `gsap`, `three` and the scene's own files.

## Rules that keep a render exact

- The picture depends only on the time. No `Date.now()`, no plain `Math.random()`, no timers, no network.
- In HTML, one paused GSAP timeline for each composition, registered under its id.
- Move what is inside a timed `.clip`, not the `.clip` itself.
- Animate transforms and opacity, not `left`, `top` or `width`.

The studio checks a scene and says what is wrong before it is rendered.

## On the timeline

- **As a clip or as a layer.** A scene without a background can lie see-through over your footage.
- **Change the words.** The **Scenes** page shows the values of a scene: words, colors, numbers.
- **Replace.** Change the scene and place it again. The new version takes the place of the old one in that project.
- **Many versions.** Ask for one version for each name, language or price from a list.
- **A website.** Ask your AI to capture a page. It brings the colors, fonts, logo and pictures of that page for your scene.

## Fulato Studio beside its relatives

If your whole work is code, look at HyperFrames and Remotion too. The [comparison](compare.md) says when they fit better.
