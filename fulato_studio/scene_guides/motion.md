The motion library (window.motion, from assets/lib/motion.js). It works with the set of calls that most animated pages use, so pages written for gsap run as they are.

A timeline: const tl = motion.timeline({ paused: true })
- tl.from(what, { from… }, when) starts elsewhere and ends as styled. tl.to(what, { to… }, when). tl.fromTo(what, { from… }, { to… }, when). tl.set(what, { … }, when).
- what: a CSS selector, an element, a list, or any object with numbers. when: seconds, "+=0.2" after the end, "<" with the one before, "<0.1" a little after its start, or a label from tl.add("name", t).
- values: x, y (px), xPercent, yPercent, scale, scaleX, scaleY, rotation, rotationX, rotationY, z, transformPerspective, skewX, opacity, any CSS property, colors, filter, clipPath, CSS variables ("--k"), attr: { r: 10 }.
- timing: duration, ease, delay, stagger: 0.05 or { each, from: "center" | "end" | "random" | "edges", grid }, repeat, yoyo, keyframes: { x: [0, 20, 0] }, onUpdate.
- eases: power1 to power4, sine, expo, circ, back(1.7), elastic(1, 0.4), bounce, steps(5), each with .in, .out or .inOut, "none", and CustomEase.create("name", "M0,0 C…").
- more: drawSVG: "0% 100%" draws a line; morphSVG: "#other" turns one shape into another; motionPath: { path: "#line", autoRotate: true }; text and scrambleText change words; new SplitText(el, { type: "chars,words,lines", mask: "lines" }).

What looks good:
- Things arrive with an .out ease in 0.4 to 0.8 s and leave with an .in ease in half that time.
- Let two or three things overlap by 0.05 to 0.15 s. When all move at once, nothing is seen; when each waits for the other, it drags.
- Travel is short: 20 to 60 px in a 1080 px picture. A long way needs expo or power4.
- Something always moves a little: a background that drifts, a group that grows by 3 percent over the scene.
- A number counts up while its bar grows. A line draws before the word it carries.
- Hold each statement long enough to read it twice: about 0.35 s for each word, 1.2 s at least.
