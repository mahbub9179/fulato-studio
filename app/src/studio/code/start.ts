/** What a new scene begins with. */
export const page = (w: number, h: number) => `<!doctype html>
<html lang="en"><head><meta charset="UTF-8">
<script src="assets/lib/motion.js"></script>
<style>
  html, body { margin: 0; overflow: hidden }
  h1 { position: absolute; left: 8%; right: 8%; top: 40%; margin: 0; font: 900 ${Math.round(Math.min(w, h) / 9)}px Inter; color: #fff; text-shadow: 0 4px 24px #0008 }
</style></head>
<body>
<div id="root" data-composition-id="main" data-start="0" data-duration="4" data-width="${w}" data-height="${h}" data-fps="30">
  <h1 id="title">Your title</h1>
</div>
<script>
  window.__timelines = window.__timelines || {}
  const tl = motion.timeline({ paused: true })
  tl.fromTo('#title', { y: 80, opacity: 0 }, { y: 0, opacity: 1, duration: 0.6, ease: 'power3.out' }, 0.2)
  tl.to('#title', { x: 60, duration: 3, ease: 'none' }, 0.8)
  window.__timelines['main'] = tl
</script>
</body></html>
`
export const tsx = (w: number, h: number) => `import { AbsoluteFill, spring, useCurrentFrame, useVideoConfig } from "fulato"

export default function Scene() {
  const frame = useCurrentFrame(), { fps } = useVideoConfig()
  const s = spring({ frame, fps })
  return (
    <AbsoluteFill style={{ alignItems: "center", justifyContent: "center" }}>
      <h1 style={{ margin: 0, color: "#fff", fontSize: ${Math.round(Math.min(w, h) / 9)}, transform: \`scale(\${s})\`, textShadow: "0 4px 24px #0008" }}>Your title</h1>
    </AbsoluteFill>
  )
}
`
