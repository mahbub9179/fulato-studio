A scene in React: write scene.tsx. It is one component, drawn again for every picture.

import { useCurrentFrame, useVideoConfig, interpolate, spring, Easing, Sequence, AbsoluteFill } from "fulato";
export default function Scene() { const f = useCurrentFrame(), { fps } = useVideoConfig(); const s = spring({ frame: f, fps });
  return <AbsoluteFill style={{ background: "#0f1115", alignItems: "center", justifyContent: "center" }}><h1 style={{ fontSize: 140, color: "#fff", transform: `scale(${s})` }}>Hello</h1></AbsoluteFill>; }

- "fulato" has: useCurrentFrame, useVideoConfig, interpolate, interpolateColors, spring, Easing, random, noise, Sequence, Series, Loop, Freeze, AbsoluteFill, Transitions (how: fade slide push wipe iris zoom blur flip; frames), Mark (hand-drawn underline circle box highlight strike bracket around words, progress 0..1), Trail (motion trail and blur), fitText, useSound(file) for pictures that move with a sound, asset(file).
- You can also import react, motion, three and the scene's own files. A component written for another frame-based React video library usually needs only its imports changed.
- No state that changes with time and no effect that starts a timer: everything is worked out from the frame number.
- Pictures are <img src={asset("…")}>. Video and sound elements go in index.html (<video> before #react lies under it), not into React.
- A scene with media: [a sound] gets assets/<file>.levels.js: loudness and eight bands 30 times a second, also as window.fulatoSound for pages without React. A moving GIF comes as a see-through .webm; use it as a <video>.
