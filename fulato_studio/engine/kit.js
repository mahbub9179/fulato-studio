/* What the ready blocks are made with. A block writes  fulatoScene.block((kit) => { … })  and gets its values, its timeline and the helpers below. */
(() => {
  const api = window.fulatoScene; if (!api || api.block) return
  const NS = 'http://www.w3.org/2000/svg', clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v))
  /** the studio's own fonts, for scenes that name them */
  api.fonts = (dir, mine = []) => {
    const own = new Set([...document.fonts].map((f) => f.family.replace(/["']/g, '')))
    const L = 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+2000-206F,U+20AC,U+2122,U+2190-2199,U+2212,U+2215,U+FEFF,U+FFFD', B = 'U+0951-0952,U+0964-0965,U+0980-09FE,U+200C-200D,U+20B9,U+25CC'
    const l = [['Inter', 'inter-latin', L, '100 900'], ['Inter', 'inter-cyrillic', 'U+0301,U+0400-045F,U+0490-0491,U+04B0-04B1,U+2116', '100 900'], ['Inter', 'inter-greek', 'U+0370-03FF', '100 900'], ['Inter', 'notosans-bengali', B, '100 900'],
      ['Baloo Da 2', 'baloo-latin', L, '400 800'], ['Baloo Da 2', 'baloo-bengali', B, '400 800'], ['Noto Serif', 'notoserif-latin', L, '100 900'], ['Noto Serif', 'notoserif-bengali', B, '100 900'], ['Noto Serif Bengali', 'notoserif-latin', L, '100 900'], ['Noto Serif Bengali', 'notoserif-bengali', B, '100 900'], ['Noto Sans Bengali', 'inter-latin', L, '100 900'], ['Noto Sans Bengali', 'notosans-bengali', B, '100 900'],
      ['Galada', 'galada-latin', L, '400'], ['Galada', 'galada-bengali', B, '400']]
    const s = document.createElement('style')
    const has = new Set([...own, ...l.map((x) => x[0])]), more = mine.filter((x) => !has.has(x.family)) // fonts the person added
    s.textContent = l.filter((x) => !own.has(x[0])).map(([f, u, r, w]) => `@font-face{font-family:'${f}';src:url('${dir}/${u}.woff2') format('woff2');font-weight:${w};font-display:block;unicode-range:${r}}`).join('')
      + more.map((x) => `@font-face{font-family:"${x.family}";src:url('${dir}/mine/${x.file}');font-weight:${x.weight};font-style:${x.style};font-display:block}`).join('')
    document.head.prepend(s)
    return [...new Set([...l.map((x) => x[0]), ...more.map((x) => x.family)])].filter((f) => !own.has(f))
  }
  const SHADER = `precision highp float;varying vec2 p;uniform float t,wide;uniform vec3 a,b,c,d;
float hash(vec2 x){x=fract(x*vec2(127.34,456.21));x+=dot(x,x+45.32);return fract(x.x*x.y);}
float noise(vec2 x){vec2 i=floor(x),f=fract(x);f=f*f*(3.-2.*f);return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);}
float cloud(vec2 x){float s=0.,m=.5;for(int i=0;i<5;i++){s+=m*noise(x);x=mat2(1.6,1.2,-1.2,1.6)*x;m*=.5;}return s;}
`
  api.block = (make) => {
    const root = api.root || document.querySelector('[data-composition-id]'), host = api.host || root, id = root.getAttribute('data-composition-id'), v = api.getVariables()
    const W = root.offsetWidth || 1920, H = root.offsetHeight || 1080, D = +host.getAttribute('data-duration') || +root.getAttribute('data-duration') || 5, tl = motion.timeline({ paused: true })
    const $$ = (s) => [...root.querySelectorAll(s)], $ = (s) => root.querySelector(s)
    for (const [n, x] of Object.entries(v)) if (typeof x !== 'object') root.style.setProperty(`--${n}`, String(x))
    root.style.setProperty('--u', `${Math.min(W, H) / 100}px`)
    root.classList.add(H > W * 1.1 ? 'tall' : W > H * 1.1 ? 'wide' : 'square')
    for (const e of $$('[data-v]')) {
      const t = String(v[e.dataset.v] ?? '')
      e.replaceChildren(...t.split('\n').flatMap((x, i) => (i ? [document.createElement('br'), x] : [x])))
      if (!t.trim()) e.style.display = 'none'
    }
    let seed = 7
    const number = (x) => +String(x).replace(/[$€£%+ ]/g, '')
    const k = {
      v, root, W, H, D, tl, $, $$, u: Math.min(W, H) / 100, clamp,
      rand: (a = 0, b = 1) => { seed = (seed * 16807) % 2147483647; return a + (b - a) * ((seed - 1) / 2147483646) },
      el: (tag, cls = '', to = root, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; to.append(e); return e },
      svg: (tag, at = {}, to) => { const e = document.createElementNS(NS, tag); for (const a in at) e.setAttribute(a, at[a]); if (to) to.append(e); return e },
      /** each word (or letter) of an element on its own; `mask` hides what is outside of its line */
      words: (e, how = 'words', mask = false) => {
        const s = new SplitText(e, { type: how === 'chars' ? 'chars,words' : how, ...(mask ? { mask: how } : {}) })
        for (const m of s.masks) { m.style.paddingBlock = '.14em'; m.style.marginBlock = '-.14em' }
        return s[how]
      },
      /** "Name, 40, #ff0000" on each line, as [name, 40, "#ff0000"] */
      rows: (t) => String(t || '').split('\n').map((l) => l.split(/\s*[,|]\s*/).map((x) => (/\d/.test(x) && !isNaN(number(x)) ? number(x) : x))).filter((r) => r[0] !== ''),
      num: (x, digits) => { const d = digits ?? (Math.abs(x) < 10 && x % 1 ? 1 : 0); return x.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }) },
      count: (e, to, at, dur, o = {}) => {
        const s = { x: o.from || 0 }, d = o.digits ?? (to % 1 ? String(to).split('.')[1].length : 0), put = () => { e.textContent = (o.before || '') + k.num(s.x, d) + (o.after || '') }
        put(); tl.to(s, { x: to, duration: dur, ease: o.ease || 'power3.out', onUpdate: put }, at)
      },
      frame: (f) => { const s = { t: 0 }; f(0); tl.to(s, { t: D, duration: D, ease: 'none', onUpdate: () => f(s.t) }, 0) },
      /** a picture drawn by code at every moment: draw(pen, seconds, width, height) */
      canvas: (draw, cls = 'fill') => {
        const c = k.el('canvas', cls), q = Math.min(2, window.devicePixelRatio || 1), w = c.offsetWidth || W, h = c.offsetHeight || H
        c.width = Math.max(1, w * q); c.height = Math.max(1, h * q)
        const g = c.getContext('2d'); g.scale(q, q)
        k.frame((t) => { g.clearRect(0, 0, w, h); g.save(); draw(g, t, w, h); g.restore() })
        return c
      },
      /** a moving background from a small shader: color(p, t) with p from 0 to 1, and the colors a, b, c, d */
      shader: (code, colors = [], cls = 'fill') => {
        const c = k.el('canvas', cls), q = Math.min(1, 1280 / Math.max(W, H)); c.width = W * q; c.height = H * q
        const g = c.getContext('webgl', { antialias: false, preserveDrawingBuffer: true, premultipliedAlpha: true }); if (!g) return c
        const P = g.createProgram(), add = (kind, src) => { const s = g.createShader(kind); g.shaderSource(s, src); g.compileShader(s); if (!g.getShaderParameter(s, g.COMPILE_STATUS)) console.error(g.getShaderInfoLog(s)); g.attachShader(P, s) }
        add(g.VERTEX_SHADER, 'attribute vec2 q;varying vec2 p;void main(){p=q*.5+.5;gl_Position=vec4(q,0.,1.);}')
        add(g.FRAGMENT_SHADER, `${SHADER}${code}\nvoid main(){vec4 o=color(p,t);o.rgb+=(hash(gl_FragCoord.xy)-.5)/255.;gl_FragColor=vec4(o.rgb*o.a,o.a);}`)
        g.linkProgram(P); g.useProgram(P); g.bindBuffer(g.ARRAY_BUFFER, g.createBuffer()); g.bufferData(g.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), g.STATIC_DRAW)
        const l = g.getAttribLocation(P, 'q'); g.enableVertexAttribArray(l); g.vertexAttribPointer(l, 2, g.FLOAT, false, 0, 0); g.viewport(0, 0, c.width, c.height)
        const pen = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true }), rgb = (x) => { pen.fillStyle = x || '#000'; pen.fillRect(0, 0, 1, 1); return [...pen.getImageData(0, 0, 1, 1).data].slice(0, 3).map((n) => n / 255) }
        'abcd'.split('').forEach((n, i) => g.uniform3fv(g.getUniformLocation(P, n), rgb(colors[i]))); g.uniform1f(g.getUniformLocation(P, 'wide'), W / H)
        const T = g.getUniformLocation(P, 't')
        k.frame((t) => { g.uniform1f(T, t); g.drawArrays(g.TRIANGLES, 0, 3) })
        return c
      },
      /** a picture from assets, or a quiet drawing in its place until one is given */
      picture: (src, i = 0) => (src ? `url("${String(src).replace(/["\\\n]/g, '')}")` : ['linear-gradient(135deg,#ffb36b,#ff5a5f 55%,#7a2ea0)', 'linear-gradient(160deg,#8be0ff,#2f7de1 60%,#152a6b)', 'linear-gradient(140deg,#d8f39a,#36b37e 60%,#0b4f4a)', 'linear-gradient(150deg,#ffe29a,#f0a03c 50%,#8a3b12)', 'linear-gradient(145deg,#e6c8ff,#9a6bff 55%,#3b1d8f)', 'linear-gradient(150deg,#ffd1dc,#f26b8a 55%,#7a1f4a)'][i % 6]),
      /** for things over a film: they leave before the end */
      leave: (e, o = {}) => { if (v.leave !== false) tl.to(e, { opacity: 0, y: k.u * 2, duration: 0.35, ease: 'power2.in', ...o }, Math.max(0.1, D - 0.45)) },
    }
    make(k)
    if (tl.duration() < D) tl.set({}, {}, D)
    window.__timelines = window.__timelines || {}
    window.__timelines[id] = tl
  }
})()
