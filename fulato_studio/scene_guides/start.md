Scenes are videos written as code: HTML and CSS that move with time, drawn picture by picture by the studio's own engine. Use them for everything that is drawn: motion graphics, explainers, launch films, charts, maps, 3D, moving words, names, end cards, characters. A scene can also be a whole film with the person's own footage in it.

Which tool for what:
- Cutting, captions, color, sound and reframing of real footage: edit_project. The person can change every part of it by hand.
- Drawn or animated pictures: a scene. place_scene puts it on the timeline beside the footage, as a clip or as a see-through overlay on top.
- Most films use both: footage on the timeline, scenes for the title, the graphics and the end card.

Build a film in layers, never as one long scene with everything in it. Only what is its own item on the timeline can be moved, hidden, retyped or replaced alone:
- Captions and plain titles: add_captions or add_text in edit_project. The person can retype them.
- Every card, logo, chart, label or end card: a short scene of its own, see_through: true, placed at its moment on a track with a name (place_scene, track: "Cards").
- Background: the main track. Voice, music and sounds: audio tracks with names.
- scene_layers shows what lies inside a scene, where its code is, and hides a part of it.

How to work:
1. find_blocks first: there are {blocks} ready blocks (titles, names, captions, charts, maps, phones, transitions, backgrounds, 3D). They fit any shape and need no internet. make_scene with one block and its values is a finished scene.
2. Or write your own: make_scene with files {"index.html": "..."}. media: [ids] copies files from Media into assets/ and answers with their names.
3. The answer lists what is wrong in the code and the layout. Repair it with edit_scene, look with view_scene, and only then place_scene. It is on the timeline at once; its video is made in the background.
4. After place_scene, a later edit_scene and place_scene of the same scene replaces it everywhere in that project.
5. Never send a whole file again to change a part of it. edit_scene takes fields (a word, a color, a number, seconds), edits with old and new, edits with lines: [first, last] as read_scene with numbers shows them, or a patch. read_scene with search finds the place. The answer has the difference. console.log and mistakes show in the Console of the Code tab; versions and restore bring earlier code back.

A page to start from:
<!doctype html>
<html lang="en"><head><meta charset="UTF-8"><script src="assets/lib/motion.js"></script>
<style>html,body{margin:0;overflow:hidden} #bg{position:absolute;inset:0;background:#0f1115} h1{position:absolute;left:8%;top:40%;margin:0;font:900 120px Inter;color:#fff}</style></head>
<body><div id="root" data-composition-id="main" data-start="0" data-duration="4" data-width="1920" data-height="1080" data-fps="30">
<div id="bg"></div><div id="t" class="clip" data-start="0.2" data-duration="3.8"><h1 id="title">Hello</h1></div></div>
<script>window.__timelines=window.__timelines||{};const tl=motion.timeline({paused:true});
tl.fromTo("#title",{y:80,opacity:0},{y:0,opacity:1,duration:.6,ease:"power3.out"},.3);tl.to("#title",{opacity:0,duration:.3},3.6);
window.__timelines["main"]=tl;</script></body></html>

Rules:
- One paused timeline, put into window.__timelines under the data-composition-id of the first element, after its tweens.
- The picture depends on the time only: no fetch, no endless repeat, and chance only from a fixed list of numbers. The clock, timers and requestAnimationFrame of the page follow the film's time, so other animation code usually works too.
- An element with class clip, data-start and data-duration is seen only in that time. Move what is inside of it, not the element itself. Animate transforms and opacity; left, top and width are slower and less smooth.
- Video: <video id muted playsinline data-start data-duration src="assets/…">, with data-has-audio="true" instead of muted to keep its sound. Sound: <audio id data-start data-volume src>.
- The studio's fonts work by name, without a link or a file: Inter, Noto Serif, Noto Serif Bengali, Noto Sans Bengali, Baloo Da 2, Galada. So does every font the person added and every font of this computer.
- For an overlay give see_through: true and no background.

React instead of a timeline: write scene.tsx (index.html is made for you from aspect and seconds). It is one component that is drawn for every picture. See the topic react.
