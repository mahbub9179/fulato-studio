Depth and 3D.

Flat pages in space (CSS): perspective: 1200px on the parent, transform-style: preserve-3d on what turns, then rotationX, rotationY and z in the timeline. Enough for cards, phones, solid letters and boxes.

Real 3D (three.js): <script type="module"> import * as THREE from "./assets/lib/three.module.min.js"; the studio puts the file there when a page asks for it.
- new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true }), setSize(width, height), and draw the scene from the timeline: tl.to(state, { t: D, duration: D, ease: "none", onUpdate: draw }, 0). Draw once at the start too.
- Everything comes from state.t: camera, turning, lights. Nothing is added up from picture to picture, because pictures are not always drawn in order.
- Light makes the shape: one warm light from the side, one cool one from behind, and a weak one from everywhere.
- Move the camera slowly. 20 to 40 degrees in five seconds is a lot.
- A model (.glb) from Media is copied with media: [id].

Blocks: cube-pictures, cards-3d, title-solid, globe-3d, phone-frame.
