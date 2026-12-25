/* Fulato Motion: timelines for scenes and exports. Our own code (MIT). A scene writes tl.to(), from(), fromTo(), set() and the
   like; every picture depends only on the time that was asked for, also when the time jumps backward.
   window.motion is the library; window.gsap is the same object, so that pages written for that well-known set of calls run as they are. */
;(() => {
  'use strict'
  const BIG = 1e8, EPS = 1e-7, W = window, D = document
  const isF = (x) => typeof x === 'function', isS = (x) => typeof x === 'string', isN = (x) => typeof x === 'number', isO = (x) => x !== null && typeof x === 'object'
  const near = (v) => Math.round(v * 1e5) / 1e5 || 0
  const warned = new Set(), warn = (m) => { if (!warned.has(m)) { warned.add(m); console.error(`motion: ${m}`) } }

  // ── numbers that look random but are the same in every picture ──
  let seed = 20240607
  const rnd = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }

  // ── eases ──
  const inOut = (f) => (p) => (p < 0.5 ? f(p * 2) / 2 : 1 - f((1 - p) * 2) / 2)
  const kinds = {}, trio = (name, make) => { kinds[name] = make }
  for (const [n, k] of [['power0', 1], ['power1', 2], ['power2', 3], ['power3', 4], ['power4', 5]]) trio(n, () => (p) => Math.pow(p, k))
  Object.assign(kinds, { quad: kinds.power1, cubic: kinds.power2, quart: kinds.power3, quint: kinds.power4, strong: kinds.power4 })
  trio('sine', () => (p) => (p === 1 ? 1 : 1 - Math.cos(p * Math.PI / 2)))
  trio('expo', () => (p) => Math.pow(2, 10 * (p - 1)) * p + Math.pow(p, 6) * (1 - p))
  trio('circ', () => (p) => 1 - Math.sqrt(Math.max(0, 1 - p * p)))
  trio('back', (s = 1.70158) => (p) => p * p * ((s + 1) * p - s))
  const bounceOut = (p) => { const n = 7.5625, d = 2.75; return p < 1 / d ? n * p * p : p < 2 / d ? n * (p - 1.5 / d) ** 2 + 0.75 : p < 2.5 / d ? n * (p - 2.25 / d) ** 2 + 0.9375 : n * (p - 2.625 / d) ** 2 + 0.984375 }
  trio('bounce', () => (p) => 1 - bounceOut(1 - p))
  const elastic = (type, a = 1, per) => {
    const amp = a >= 1 ? a : 1, w = 2 * Math.PI / ((per || (type === 'inout' ? 0.45 : 0.3)) / (a < 1 ? a : 1)), sh = Math.asin(1 / amp) / w || 0
    const out = (p) => (p === 1 ? 1 : p === 0 ? 0 : amp * Math.pow(2, -10 * p) * Math.sin((p - sh) * w) + 1)
    return type === 'out' ? out : type === 'in' ? (p) => 1 - out(1 - p) : (p) => (p < 0.5 ? (1 - out(1 - p * 2)) / 2 : 0.5 + out((p - 0.5) * 2) / 2)
  }
  const bezier = (x1, y1, x2, y2) => (p) => {
    if (p <= 0 || p >= 1) return p <= 0 ? 0 : 1
    let lo = 0, hi = 1, t = p
    const at = (t, a, b) => 3 * (1 - t) * (1 - t) * t * a + 3 * (1 - t) * t * t * b + t * t * t
    for (let i = 0; i < 40; i++) { const x = at(t, x1, x2); if (Math.abs(x - p) < 1e-7) break; if (x < p) lo = t; else hi = t; t = (lo + hi) / 2 }
    return at(t, y1, y2)
  }
  const named = { none: (p) => p, linear: (p) => p }, cache = {}
  const fromPath = (d) => { // a curve drawn from 0,0 to 1,1 (or stretched to it), as text of an SVG path
    const el = D.createElementNS('http://www.w3.org/2000/svg', 'path'), nums = (d.match(/-?[\d.]+(?:e-?\d+)?/gi) || []).map(Number)
    if (!/[a-z]/i.test(d)) { if (nums.length === 4) return bezier(...nums); d = `M0,0 C${d}` }
    el.setAttribute('d', d)
    const L = el.getTotalLength(), N = 600, pts = []
    for (let i = 0; i <= N; i++) { const q = el.getPointAtLength(L * i / N); pts.push([q.x, q.y]) }
    const [x0, y0] = pts[0], [x1, y1] = pts[N], sx = x1 - x0 || 1, up = y1 - y0 || 1
    const P = pts.map(([x, y]) => [(x - x0) / sx, (y - y0) / up])
    return (p) => { if (p <= 0 || p >= 1) return p <= 0 ? 0 : 1; let a = 0, b = N; while (b - a > 1) { const m = (a + b) >> 1; if (P[m][0] <= p) a = m; else b = m } const [ax, ay] = P[a], [bx, by] = P[b]; return ay + (by - ay) * (bx - ax ? (p - ax) / (bx - ax) : 0) }
  }
  function ease(e, d) {
    if (isF(e)) return e
    if (e === undefined || e === null || e === true) return d === undefined ? ease('power1.out') : d
    if (e === false) return named.none
    if (isO(e) && !Array.isArray(e)) return e.ease ? ease(e.ease) : ease()
    if (Array.isArray(e)) return bezier(...e)
    if (cache[e]) return cache[e]
    const s = String(e).trim(), own = named[s]
    if (own) return own
    const m = s.match(/^([a-z]+\d?)(?:\.(?:ease)?(inout|in|out))?(?:\((.*)\))?$/i), args = m && m[3] ? m[3].split(',').map((x) => (isNaN(+x) ? x.trim() : +x)) : []
    let f
    if (/^M|^-?[\d.]+\s*,/i.test(s)) f = fromPath(s)
    else if (/^cubic-bezier/i.test(s)) f = bezier(...s.match(/-?[\d.]+/g).map(Number))
    else if (m) {
      const k = m[1].toLowerCase(), t = (m[2] || 'out').toLowerCase()
      if (k === 'steps') { const n = args[0] || 1, first = args[1] === true || args[1] === 'true'; f = (p) => { p = Math.min(1 - 1e-8, Math.max(0, p)); return first ? (Math.floor(p * n) + 1) / n : Math.floor((n + 1) * p) / n } }
      else if (k === 'elastic') f = elastic(t, ...args)
      else if (k === 'slow') { const [lin = 0.7, pow = 0.7, yo_] = args, yo = yo_ === true || yo_ === 'true', q = Math.min(1, lin), p1 = (1 - q) / 2, p3 = p1 + q; f = (p) => { const r = p + (0.5 - p) * pow; if (p < p1) { const z = 1 - p / p1; return yo ? 1 - z * z : r - z ** 4 * r } if (p > p3) { const z = (p - p3) / p1; return yo ? (p === 1 ? 0 : 1 - z * z) : r + (p - r) * z ** 4 } return yo ? 1 : r } }
      else if (k === 'rough' || k === 'wiggle') { const n = 20, y = Array.from({ length: n + 1 }, (_, i) => (i && i < n ? i / n + (rnd() - 0.5) * 0.4 : i / n)); f = (p) => { const x = Math.max(0, Math.min(n - 1e-6, p * n)), i = Math.floor(x); return y[i] + (y[i + 1] - y[i]) * (x - i) } }
      else if (k === 'none' || k === 'linear') f = named.none
      else if (kinds[k]) { const g = kinds[k](...args); f = t === 'in' ? g : t === 'out' ? (p) => 1 - g(1 - p) : inOut(g) }
    }
    if (!f) { warn(`there is no ease “${s}”`); f = ease('power1.out') }
    return (cache[e] = f)
  }
  const CustomEase = { create: (id, d) => (named[id] = fromPath(d)), get: (id) => named[id] }

  // ── things to move ──
  const isEl = (x) => x && x.nodeType === 1
  function toArray(t, scope) {
    if (!t) return []
    if (isS(t)) { const l = [...((scope && (scope.current || (isS(scope) ? D.querySelector(scope) : scope))) || D).querySelectorAll(t)]; if (!l.length) warn(`nothing matches “${t}”`); return l }
    if (Array.isArray(t) || (isO(t) && 'length' in t && !t.nodeType && !isF(t) && t !== W)) return [...t].flatMap((x) => (isS(x) ? toArray(x, scope) : Array.isArray(x) || x instanceof NodeList ? [...x] : x ? [x] : []))
    return [t]
  }

  // ── colors and texts with numbers in them ──
  let pen
  const colors = {}
  function color(s) { // [r, g, b, a] of any CSS color, or null
    s = s.trim(); if (s in colors) return colors[s]
    let c = null
    const m = s.match(/^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:[\s,/]+([\d.]+%?))?\s*\)$/i)
    if (m) c = [+m[1], +m[2], +m[3], m[4] === undefined ? 1 : m[4].endsWith('%') ? parseFloat(m[4]) / 100 : +m[4]]
    else if (/^#([\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/i.test(s)) { let h = s.slice(1); if (h.length < 5) h = [...h].map((x) => x + x).join(''); c = [0, 2, 4].map((i) => parseInt(h.substr(i, 2), 16)).concat(h.length === 8 ? parseInt(h.slice(6), 16) / 255 : 1) }
    else if (s === 'transparent') c = [0, 0, 0, 0]
    else if (/^(hsl|hwb|lab|lch|oklab|oklch|color)|^[a-z]{3,}$/i.test(s) && W.CSS && CSS.supports('color', s) && !/^(inherit|initial|unset|currentcolor|revert)/i.test(s)) {
      pen = pen || Object.assign(D.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true })
      pen.clearRect(0, 0, 1, 1); pen.fillStyle = s; pen.fillRect(0, 0, 1, 1); const d = pen.getImageData(0, 0, 1, 1).data; c = [d[0], d[1], d[2], d[3] / 255]
    }
    return (colors[s] = c)
  }
  const COLOR = /(#[\da-f]{3,8}\b|(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\([^()]*\)|\b(?!inset\b|from\b|to\b|at\b|in\b)[a-z]{3,}\b(?![(-]))/gi, NUM = /[-+]?(?:\d*\.)?\d+(?:e[-+]?\d+)?/gi
  const plainColors = (s) => String(s).replace(COLOR, (x) => { const c = color(x); return c ? `rgba(${c.map(near).join(', ')})` : x })
  /** Both texts as the same words around numbers. null: they have nothing in common to move between. */
  function mix(a, b) {
    a = plainColors(a); b = plainColors(b)
    let na = a.match(NUM) || []; const nb = b.match(NUM) || [], words = b.split(NUM)
    if (!nb.length) return null
    if (na.length !== nb.length) { // a missing part starts from nothing: colors clear, sizes 0, factors 1; the shape of a gradient stays
      const fn = (s) => s.match(/[\w-]+\((?:[^()]|\([^()]*\))*\)/g) || [], by = Object.fromEntries(fn(a).map((x) => [x.split('(')[0], x.match(NUM) || []])), used = {}
      const parts = b.split(/([\w-]+\((?:[^()]|\([^()]*\))*\))/); na = []
      const clear = (x) => { let c = 0; return x.split(/(rgba?\([^()]*\))/).flatMap((q) => { const v = q.match(NUM) || []; return /^rgba?\(/.test(q) ? [v[0], v[1], v[2], '0'] : v }) }
      for (const x of parts) {
        const k = (x.match(/^([\w-]+)\(/) || [])[1], v = x.match(NUM) || []; if (!v.length) continue
        if (k && !/^rgba?$/.test(k) && by[k] && by[k].length === v.length && !used[k]) { used[k] = 1; na.push(...by[k]) }
        else if (k && /gradient/.test(k)) na.push(...clear(x))
        else if (k && /^rgba?$/.test(k)) na.push(v[0], v[1], v[2], '0')
        else if (k && !/drop-shadow/.test(k)) na.push(...v.map(() => (/^(brightness|contrast|saturate|opacity|scale)/.test(k) ? '1' : '0')))
        else na.push(...(k ? clear(x).map((q, i, l) => (i < l.length && l.length === v.length && /rgba/.test(x) && false ? q : '0')) : v.map(() => '0')))
      }
    }
    const A = na.map(Number), B = nb.map(Number), whole = []; let inC = 0 // red, green and blue are whole numbers
    words.forEach((w, i) => { if (/rgba?\(\s*$/.test(w)) inC = 3; whole[i] = inC-- > 0 })
    return (r) => { let s = words[0]; for (let i = 0; i < B.length; i++) { const v = A[i] + (B[i] - A[i]) * r; s += (whole[i] ? Math.round(v) : near(v)) + words[i + 1] } return s }
  }

  // ── transforms: kept as separate numbers for each element ──
  const ALIAS = { translateX: 'x', translateY: 'y', translateZ: 'z', rotate: 'rotation', rotateZ: 'rotation', rotationZ: 'rotation', rotateX: 'rotationX', rotateY: 'rotationY', perspective3d: 'transformPerspective' }
  const T0 = { x: 0, y: 0, z: 0, xPercent: 0, yPercent: 0, rotation: 0, rotationX: 0, rotationY: 0, scaleX: 1, scaleY: 1, skewX: 0, skewY: 0, transformPerspective: 0 }, kept = new WeakMap()
  const isSvg = (el) => !!(el.ownerSVGElement && el.getCTM)
  function form(el) {
    let t = kept.get(el); if (t) return t
    t = { ...T0 }; kept.set(el, t)
    const cs = getComputedStyle(el), at = isSvg(el) && !el.style.transform && el.getAttribute('transform')
    let m = cs.transform; if (m === 'none' && at) { const q = el.transform.baseVal.consolidate(); if (q) m = `matrix(${q.matrix.a},${q.matrix.b},${q.matrix.c},${q.matrix.d},${q.matrix.e},${q.matrix.f})` }
    if (at) el.removeAttribute('transform')
    if (isSvg(el)) { el.style.transformBox = 'fill-box'; if (!el.style.transformOrigin) { const b = el.getBBox(); el.style.transformOrigin = '0px 0px'; if (at && m && m !== 'none') { const q = m.match(NUM).map(Number); if (q.length === 6) m = `matrix(${q[0]},${q[1]},${q[2]},${q[3]},${q[4] - b.x + q[0] * b.x + q[2] * b.y},${q[5] - b.y + q[1] * b.x + q[3] * b.y})` } } }
    const v = m && m !== 'none' ? m.match(NUM).map(Number) : null
    if (v && v.length === 6) {
      const [a, b, c, d, e, f] = v, sx = Math.hypot(a, b), det = a * d - b * c
      t.x = e; t.y = f; t.scaleX = sx; t.scaleY = sx ? det / sx : Math.hypot(c, d); t.rotation = sx ? Math.atan2(b, a) * 180 / Math.PI : 0
      const sk = sx ? Math.atan2(a * c + b * d, det) * 180 / Math.PI : 0; if (Math.abs(sk) > 1e-4) t.skewX = -sk && sk * 1
    } else if (v && v.length === 17) { // matrix3d( -> the 3 of the name is a number too
      const q = v.slice(1); [t.x, t.y, t.z] = [q[12], q[13], q[14]]
      const sx = Math.hypot(q[0], q[1], q[2]), sy = Math.hypot(q[4], q[5], q[6]); t.scaleX = sx; t.scaleY = sy
      t.rotationY = Math.asin(Math.max(-1, Math.min(1, -q[2] / (sx || 1)))) * 180 / Math.PI; t.rotationX = Math.atan2(q[6] / (sy || 1), q[10]) * 180 / Math.PI; t.rotation = Math.atan2(q[1], q[0]) * 180 / Math.PI
    }
    if (el.offsetWidth !== undefined) { // written as translate(-50%, …): stays a share of its own size
      if (t.x && Math.round(el.offsetWidth / 2) === Math.round(-t.x)) { t.xPercent = -50; t.x = 0 }
      if (t.y && Math.round(el.offsetHeight / 2) === Math.round(-t.y)) { t.yPercent = -50; t.y = 0 }
    }
    for (const k in T0) t[k] = near(t[k])
    return t
  }
  const px = (v) => (isS(v) ? v : near(v) + 'px')
  function draw(el, t) {
    let s = ''
    if (parseFloat(t.transformPerspective)) s += `perspective(${px(t.transformPerspective)}) `
    if (t.xPercent || t.yPercent) s += `translate(${near(t.xPercent)}%, ${near(t.yPercent)}%) `
    s += parseFloat(t.z) || t.rotationX || t.rotationY || t.force3D ? `translate3d(${px(t.x)}, ${px(t.y)}, ${px(t.z)}) ` : `translate(${px(t.x)}, ${px(t.y)}) `
    if (t.rotation) s += `rotate(${near(t.rotation)}deg) `
    if (t.rotationY) s += `rotateY(${near(t.rotationY)}deg) `
    if (t.rotationX) s += `rotateX(${near(t.rotationX)}deg) `
    if (t.skewX || t.skewY) s += `skew(${near(t.skewX)}deg, ${near(t.skewY)}deg) `
    if (t.scaleX !== 1 || t.scaleY !== 1) s += `scale(${near(t.scaleX)}, ${near(t.scaleY)})`
    el.style.transform = s.trim()
  }

  // ── reading and writing one property ──
  const NOUNIT = /^(opacity|zIndex|fontWeight|lineHeight|flex|flexGrow|flexShrink|order|zoom|fillOpacity|strokeOpacity|stopOpacity|strokeMiterlimit|columnCount|scale|animationIterationCount|tabSize|orphans|widows|aspectRatio|strokeDashoffset|strokeWidth)$/
  const cssName = (p) => p.replace(/-([a-z])/g, (_, c) => c.toUpperCase()).replace(/^Webkit|^webkit/, 'webkit')
  const has = (el, p) => p.startsWith('--') || cssName(p) in el.style
  const style = (el, p) => (p.startsWith('--') ? el.style.getPropertyValue(p) || getComputedStyle(el).getPropertyValue(p).trim() : el.style[cssName(p)] || getComputedStyle(el)[cssName(p)] || '')
  const now = (el, p) => (p.startsWith('--') ? getComputedStyle(el).getPropertyValue(p).trim() : getComputedStyle(el)[cssName(p)] || el.style[cssName(p)] || '')
  const put = (el, p, v) => { if (p.startsWith('--')) el.style.setProperty(p, v); else el.style[cssName(p)] = v }
  const split = (v) => { const m = String(v).trim().match(/^([-+]?(?:\d*\.)?\d+(?:e[-+]?\d+)?)([a-z%]*)$/i); return m ? [+m[1], m[2]] : null }
  function inUnit(el, p, v, unit) { // a length in px, in another unit
    if (!unit || unit === 'px' || !v) return v
    const was = el.style[cssName(p)]; put(el, p, '100' + unit); const got = split(getComputedStyle(el)[cssName(p)]); put(el, p, was || '')
    const one = got && got[1] === 'px' && got[0] ? got[0] / 100 : unit === '%' ? (/height|top|bottom|Y$/i.test(p) ? el.offsetHeight : el.offsetWidth) / 100 : 0
    return one ? v / one : v
  }
  const rel = (v, from) => { // "+=10", "-=10", "*=2"
    const m = isS(v) && v.match(/^([-+*/])=\s*(-?[\d.]+)(.*)$/); if (!m) return null
    const n = +m[2]; return [m[1] === '+' ? from + n : m[1] === '-' ? from - n : m[1] === '*' ? from * n : from / n, m[3]]
  }
  const pick = (v, i, el, all) => {
    if (isF(v)) v = v.call(null, i, el, all)
    if (isS(v) && v.includes('random(')) v = v.replace(/random\((\[[^\]]*\]|[^)]*)\)/g, (_, s) => { if (s[0] === '[') { const l = s.slice(1, -1).split(','); return l[Math.floor(rnd() * l.length)].trim() } const [a, b, st] = s.split(',').map(Number); return st ? Math.round((a + rnd() * (b - a)) / st) * st : near(a + rnd() * (b - a)) }), v = isNaN(+v) || v === '' ? v : +v
    return v
  }

  // ── plugins: properties with a meaning of their own ──
  const plugs = {}
  const pathOf = (p) => { let el = isS(p) && !/^[#.\w-]+$/.test(p) ? null : isS(p) ? D.querySelector(p) : isEl(p) ? p : null; if (!el) { el = D.createElementNS('http://www.w3.org/2000/svg', 'path'); el.setAttribute('d', isS(p) ? p : '') } return el }
  const through = (pts, curve = 1) => { // a smooth line through points
    let d = `M${pts[0].x},${pts[0].y}`
    for (let i = 0; i < pts.length - 1; i++) { const a = pts[i - 1] || pts[i], b = pts[i], c = pts[i + 1], e = pts[i + 2] || c, k = curve / 6; d += ` C${b.x + (c.x - a.x) * k},${b.y + (c.y - a.y) * k} ${c.x - (e.x - b.x) * k},${c.y - (e.y - b.y) * k} ${c.x},${c.y}` }
    return d
  }
  plugs.motionPath = (el, v) => {
    if (!isO(v) || isEl(v) || Array.isArray(v)) v = { path: v }
    const t = form(el); let p = v.path, dx = 0, dy = 0, k = 1, line
    if (Array.isArray(p)) { const first = { x: t.x, y: t.y }; line = pathOf(through(v.fromCurrent === false ? p : [first, ...p.map((q) => ({ x: q.x ?? first.x, y: q.y ?? first.y }))], v.curviness ?? 1)) } else line = pathOf(p)
    const L = line.getTotalLength ? line.getTotalLength() : 0, p0 = L ? line.getPointAtLength(0) : { x: 0, y: 0 }
    if (v.align) {
      const own = v.align === 'self', ref = own ? null : isS(v.align) && !/^M/i.test(v.align) ? D.querySelector(v.align) : isEl(v.align) ? v.align : line, o = v.alignOrigin || [0, 0]
      if (own) { dx = t.x - p0.x; dy = t.y - p0.y } else if (ref && ref.isConnected && !isSvg(el)) {
        const m = ref.getScreenCTM(), was = { ...t }; t.x = t.y = t.xPercent = t.yPercent = 0; draw(el, t); const b = el.getBoundingClientRect(), z = b.width / (el.offsetWidth || b.width) || 1
        k = m.a / z; dx = (m.e - b.left) / z - el.offsetWidth * o[0]; dy = (m.f - b.top) / z - el.offsetHeight * o[1]; Object.assign(t, was); t.xPercent = t.yPercent = 0
      } else if (ref) { const b = el.getBBox(); dx = -b.x - b.width * o[0]; dy = -b.y - b.height * o[1] }
      if (v.alignOrigin) el.style.transformOrigin = o.map((q) => q * 100 + '%').join(' ')
    }
    const a = v.start ?? 0, b = v.end ?? 1, was = [t.x, t.y, t.rotation], turn = v.autoRotate === true ? 0 : isN(v.autoRotate) ? v.autoRotate : null
    const at = (f) => { const g = L * (f - Math.floor(f) || (f > 0 && f % 1 === 0 ? 1 : 0)); return [line.getPointAtLength(g), g] }
    return (r, end) => {
      if (end < 0) { [t.x, t.y, t.rotation] = was; return draw(el, t) }
      const [q, g] = at(a + (b - a) * r); t.x = q.x * k + dx; t.y = q.y * k + dy
      if (turn !== null) { const u = line.getPointAtLength(Math.max(0, g - 0.5)), w = line.getPointAtLength(Math.min(L, g + 0.5)); t.rotation = Math.atan2(w.y - u.y, w.x - u.x) * 180 / Math.PI + turn }
      draw(el, t)
    }
  }
  const lengthOf = (el) => (el.getTotalLength ? el.getTotalLength() : 0)
  const part = (v, L) => { if (v === true) v = '0 100%'; if (v === false || v === null) v = '0 0'; const q = String(v).trim().split(/\s+/).map((x) => (x.endsWith('%') ? parseFloat(x) / 100 * L : parseFloat(x))); return q.length < 2 ? [0, q[0]] : q }
  const drawn = new WeakMap()
  plugs.drawSVG = (el, v, from) => {
    const L = lengthOf(el), A = from !== undefined ? part(from, L) : drawn.get(el) || [0, L], B = part(v, L)
    return (r) => { const a = A[0] + (B[0] - A[0]) * r, b = A[1] + (B[1] - A[1]) * r; drawn.set(el, [a, b]); const len = Math.max(0, b - a); el.style.strokeDasharray = len >= L - 0.01 ? 'none' : `${near(len)}px, ${near(L + 10)}px`; el.style.strokeDashoffset = near(-a) + 'px'; el.style.visibility = len < 0.01 ? 'hidden' : '' }
  }
  plugs.morphSVG = (el, v, from) => { // both outlines as the same number of points, turned so that they lie closest
    const o = isO(v) && !isEl(v) ? v : { shape: v }, target = pathOf(o.shape), N = 240
    const pts = (p) => { const L = p.getTotalLength(); return Array.from({ length: N }, (_, i) => { const q = p.getPointAtLength(L * i / N); return [q.x, q.y] }) }
    const d0 = el.getAttribute('d'), A = pts(from !== undefined ? pathOf(from) : el), B0 = pts(target), d1 = target.getAttribute('d'), closed = /z\s*$/i.test(d1 || '')
    let best = 0, low = Infinity; if (closed) for (let s = 0; s < N; s += 4) { let e = 0; for (let i = 0; i < N; i += 8) { const a = A[i], b = B0[(i + s) % N]; e += (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 } if (e < low) { low = e; best = s } }
    const B = B0.map((_, i) => B0[(i + best) % N])
    return (r) => el.setAttribute('d', r <= 0 && from === undefined ? d0 : r >= 1 && d1 ? d1 : 'M' + A.map((a, i) => `${near(a[0] + (B[i][0] - a[0]) * r)},${near(a[1] + (B[i][1] - a[1]) * r)}`).join('L') + (closed ? 'Z' : ''))
  }
  plugs.text = (el, v) => { const o = isO(v) ? v : { value: v }, was = el.innerHTML, sep = o.delimiter ?? '', a = was.split(sep), b = String(o.value).split(sep); return (r, end) => { if (end < 0 || r <= 0) return void (el.innerHTML = was); const n = Math.round(b.length * Math.min(1, r)); el.innerHTML = r >= 1 ? b.join(sep) : b.slice(0, n).join(sep) + (sep || '') + a.slice(n).join(sep) } }
  plugs.scrambleText = (el, v) => {
    const o = isO(v) ? v : { text: v }, was = el.textContent, to = String(o.text === undefined || o.text === '{original}' ? was : o.text)
    const set = { upperCase: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', lowerCase: 'abcdefghijklmnopqrstuvwxyz', upperAndLowerCase: 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz' }[o.chars || 'upperCase'] || o.chars, delay = o.revealDelay || 0
    return (r, end, time) => { if (r <= 0 || end < 0) return void (el.textContent = was); if (r >= 1) return void (el.textContent = to); const n = Math.floor(to.length * Math.max(0, (r - delay) / (1 - delay || 1))), step = Math.floor((time || r) * 20 * (o.speed || 1)); el.textContent = [...to].map((c, i) => (i < n || c === ' ' ? c : set[(i * 7919 + step * 104729 + 13) % set.length])).join('') }
  }

  /** Works out how one property goes from its value now (or from a given one) to the value wanted: a function of 0..1. */
  function way(el, p, to, i, all, from, tw) {
    to = pick(to, i, el, all); if (from !== undefined) from = pick(from, i, el, all)
    if (plugs[p]) return plugs[p](el, to, from)
    if (isEl(el)) {
      p = ALIAS[p] || p
      if (p in T0) {
        const t = form(el); let a = from !== undefined ? from : t[p], b = to, m
        if (from !== undefined && (m = rel(from, parseFloat(t[p]) || 0))) a = m[0]
        const turn = /rotation|skew/.test(p); let short = ''
        const num = (v, base) => { if (isN(v)) return [v, '']; const r = rel(v, base); if (r) return [r[0], r[1]]; const s = String(v), sh = s.match(/_(short|cw|ccw)$/); if (sh) short = sh[1]; const q = split(s.replace(/_\w+$/, '')); return q ? [turn && q[1] === 'rad' ? q[0] * 180 / Math.PI : q[0], turn || q[1] === 'px' ? '' : q[1]] : [0, ''] }
        let [x, ux] = num(a, 0), [y, uy] = num(b, x)
        if (short) { let q = (y - x) % 360; if (short === 'short') q = ((q + 540) % 360) - 180; else if (short === 'cw' && q < 0) q += 360; else if (short === 'ccw' && q > 0) q -= 360; y = x + q }
        if ((uy || ux) && uy !== ux) { // vw, %, em: worked out in px
          const inPx = (v, u) => (u === '%' ? v / 100 * (/y/i.test(p) ? el.offsetHeight : el.offsetWidth) : u === 'vw' ? v / 100 * innerWidth : u === 'vh' ? v / 100 * innerHeight : u === 'em' ? v * parseFloat(getComputedStyle(el).fontSize) : u === 'rem' ? v * 16 : v)
          x = inPx(x, ux); y = inPx(y, uy); uy = ''
        }
        return (r) => { const v = x + (y - x) * r; t[p] = uy ? near(v) + uy : v; tw.touch.add(el) }
      }
      if (p === 'transform' || p === 'translate') { // written whole: the parts of it, one after the other
        const probe = D.createElement('div'), t = form(el); probe.style.cssText = `position:absolute;visibility:hidden;width:${el.offsetWidth}px;height:${el.offsetHeight}px;transform:${to}`; (el.parentNode || D.body).append(probe); const b = { ...form(probe) }; kept.delete(probe); probe.remove(); const a = { ...t }
        return (r) => { for (const k in T0) t[k] = a[k] + (b[k] - a[k]) * r; tw.touch.add(el) }
      }
      if (p === 'transformOrigin' || p === 'svgOrigin') { const v = p === 'svgOrigin' ? (() => { const b = el.getBBox(), q = String(to).split(/[\s,]+/).map(parseFloat); form(el); return `${q[0] - b.x}px ${q[1] - b.y}px` })() : to; if (isSvg(el)) form(el); const was = el.style.transformOrigin; return (r, end) => { el.style.transformOrigin = end < 0 ? was : v } }
      if (p === 'autoAlpha') { const o = way(el, 'opacity', to, i, all, from, tw), was = el.style.visibility; if (from === undefined && getComputedStyle(el).visibility === 'hidden') { const b = +to; return (r, end) => { put(el, 'opacity', near(b * r)); el.style.visibility = end < 0 ? was : b * r > 0 ? 'inherit' : 'hidden' } } return (r, end) => { o(r); el.style.visibility = parseFloat(el.style.opacity) > 0 ? 'inherit' : 'hidden' } }
      if (p === 'className' || p === 'cssText') { const k = p === 'className' ? 'class' : 'style', was = el.getAttribute(k) || ''; return (r) => el.setAttribute(k, r > 0 ? to : was) }
      const own = !has(el, p) || (p in el && /^(value|scrollTop|scrollLeft|currentTime|textContent|innerText|innerHTML|volume)$/.test(p))
      if (!own) {
        const n = split(to), was = el.style[cssName(p)], a0 = from !== undefined ? from : now(el, p), m = rel(to, parseFloat(a0) || 0), numeric = (n || m || isN(to))
        const unitless = NOUNIT.test(cssName(p)) || p.startsWith('--')
        if (numeric) {
          let [y, u] = m ? m : n || [to, '']; const q = split(a0) || [0, '']; let x = q[0]
          if (!u) u = p.startsWith('--') ? q[1] : unitless ? (/^(lineHeight|strokeDashoffset|strokeWidth)$/.test(cssName(p)) && q[1] && !(cssName(p) === 'lineHeight' && +y < 5) ? q[1] : '') : q[1] && from !== undefined && q[1] !== 'px' ? q[1] : 'px'
          if (cssName(p) === 'lineHeight' && !u && q[1] === 'px') x = q[0] / parseFloat(getComputedStyle(el).fontSize)
          else if (q[1] !== u && q[1] === 'px') x = inUnit(el, p, x, u)
          else if (q[1] && u === 'px' && q[1] !== 'px') { const s = el.style[cssName(p)]; put(el, p, a0); x = parseFloat(getComputedStyle(el)[cssName(p)]) || x; put(el, p, s || '') }
          const whole = /^zIndex$/.test(cssName(p))
          return (r) => put(el, p, whole ? Math.round(x + (y - x) * r) : near(x + (y - x) * r) + u)
        }
        const f = mix(/^(clipPath|webkitClipPath|maskImage|webkitMaskImage|background|backgroundImage)$/.test(cssName(p)) && from === undefined ? style(el, p) : from !== undefined ? from : a0, String(to))
        if (!f) { const a = from !== undefined ? from : was; return (r, end) => put(el, p, p === 'visibility' || p === 'display' ? (end < 0 || (r <= 0 && from !== undefined) ? a : r > 0 ? to : a) : r > 0 && !(end < 0) ? to : a) }
        return (r, end) => put(el, p, (end < 0 || r === 0) && from === undefined ? was : r === 1 ? to : f(r))
      }
    }
    if (p === 'attr' && isEl(el)) {
      const l = Object.keys(to).map((k) => { const cur = from && k in from ? from[k] : el.getAttribute(k) ?? '', b = pick(to[k], i, el, all), m = rel(b, parseFloat(cur) || 0), n = m || split(b), a = split(cur); if (n) { const x = a ? a[0] : 0, u = n[1] || (a ? a[1] : ''); return (r) => el.setAttribute(k, near(x + (n[0] - x) * r) + u) } const f = mix(cur, b); return (r) => el.setAttribute(k, f ? f(r) : r > 0 ? b : cur) })
      return (r) => l.forEach((f) => f(r))
    }
    // anything else: a number, a function that reads and sets, or a text of an object
    const fn = isF(el[p]), cur = from !== undefined ? from : fn ? el[p.startsWith('set') && isF(el['get' + p.slice(3)]) ? 'get' + p.slice(3) : p]() : el[p], write = fn ? (v) => el[p](v) : (v) => { el[p] = v }
    if (cur === undefined && !(p in el)) warn(`“${p}” is nothing that can be moved here`)
    const m = rel(to, parseFloat(cur) || 0), n = m || (isN(to) ? [to, ''] : split(to))
    if (n) { const x = parseFloat(cur) || 0, text = isS(cur) && isEl(el); return (r) => { const v = x + (n[0] - x) * r; write(n[1] ? near(v) + n[1] : text ? near(v) : v) } }
    if (isO(to) && isO(cur) && !Array.isArray(to)) { const l = Object.keys(to).map((k) => way(cur, k, to[k], i, all, isO(from) ? from[k] : undefined, tw)); return (r, e) => l.forEach((f) => f(r, e)) }
    const f = isS(to) ? mix(cur ?? '', to) : null
    return (r) => write(f ? f(r) : r > 0 ? to : cur)
  }

  // ── animations ──
  const OWN = new Set('duration delay ease easeEach stagger repeat repeatDelay repeatRefresh yoyo yoyoEase onStart onStartParams onUpdate onUpdateParams onComplete onCompleteParams onRepeat onRepeatParams onReverseComplete onReverseCompleteParams onInterrupt callbackScope immediateRender overwrite paused reversed keyframes startAt id parent lazy defaults snap modifiers inherit data runBackwards smoothChildTiming autoRemoveChildren totalDuration timeScale invalidateOnRefresh scrollTrigger force3D smoothOrigin willChange'.split(' '))
  class Anim {
    constructor(v) { this.vars = v; this._s = 0; this._t = 0; this._d = 0; this._rep = v.repeat === -1 || v.repeat === Infinity ? BIG : Math.max(0, v.repeat || 0); this._rd = v.repeatDelay || 0; this._yo = !!v.yoyo || !!v.yoyoEase; this._k = v.timeScale || 1; this._p = false; this._was = false; this._begun = false; this._delay = v.delay || 0; this.data = v.data }
    _total() { const d = this._d; return !d && !this._rd ? 0 : this._rep >= BIG ? BIG : d * (this._rep + 1) + this._rd * this._rep }
    _end() { return this._s + this._total() / Math.abs(this._k || 1) }
    /** where a total time lies: [time in this round, number of the round] */
    _in(T) { const d = this._d; if (!this._rep) return [T, 0]; const c = d + this._rd, tot = this._total(); let n = T >= tot && tot < BIG ? this._rep : Math.floor(near(T / c)); let t = T >= tot && tot < BIG ? d : T - n * c; if (n && t < 1e-5 && !(T >= tot)) { n--; t = d } /* exactly between two rounds: still the end of the one before */ if (t > d) t = d; if (this._yo && n % 2) t = d - t; return [t, n] }
    _call(n) { const f = this.vars[n]; if (f) f.apply(this.vars.callbackScope || this, this.vars[n + 'Params'] || []) }
    totalTime(T, quiet) { if (T === undefined) return this._t; this._go(Math.max(0, Math.min(this._total(), T)), quiet); this._from = tick - this._t / (this._k || 1); return this }
    time(t, quiet) { if (t === undefined) return this._in(this._t)[0]; return this.totalTime(Math.min(t, this._d) + this._in(this._t)[1] * (this._d + this._rd), quiet) }
    seek(t, quiet) { return this.totalTime(this._pos ? this._pos(t) : t, quiet !== false) }
    progress(p, q) { if (p === undefined) return this._d ? this.time() / this._d : this._t > 0 ? 1 : 0; return this.time(p * this._d, q) }
    totalProgress(p, q) { const d = this._total(); return p === undefined ? (d ? this._t / d : 0) : this.totalTime(p * d, q) }
    duration(v) { if (v === undefined) return this._d; if (this._size) this._k = this._d / v; else this._d = v; return this }
    totalDuration(v) { return v === undefined ? this._total() : this.duration(v) }
    startTime(v) { if (v === undefined) return this._s; this._s = v; this.parent && this.parent._grown(); return this }
    endTime() { return this._end() }
    delay(v) { if (v === undefined) return this._delay; this._s += v - this._delay; this._delay = v; return this }
    repeat(v) { if (v === undefined) return this._rep >= BIG ? -1 : this._rep; this._rep = v < 0 ? BIG : v; this.parent && this.parent._grown(); return this }
    repeatDelay(v) { if (v === undefined) return this._rd; this._rd = v; return this }
    yoyo(v) { if (v === undefined) return this._yo; this._yo = v; return this }
    timeScale(v) { if (v === undefined) return this._k; if (this._t && v) this._from = tick - this._t / v; this._k = v; return this }
    iteration() { return this._in(this._t)[1] + 1 }
    paused(v) { if (v === undefined) return this._p; this._p = !!v; if (!v) { this._from = tick - this._t / (this._k || 1); run() } return this } // goes on from where it stopped
    pause(t) { if (t !== undefined && t !== null) this.seek(t); this._p = true; return this }
    play(t) { if (t !== undefined && t !== null) this.seek(t); this._k = Math.abs(this._k); return this.paused(false) }
    resume() { return this.paused(false) }
    restart() { this.totalTime(0, true); return this.play() }
    reverse() { this._k = -Math.abs(this._k); return this.paused(false) }
    reversed(v) { if (v === undefined) return this._k < 0; this._k = Math.abs(this._k) * (v ? -1 : 1); return this }
    isActive() { return !this._p && this._t > 0 && this._t < this._total() }
    eventCallback(n, f, p) { if (f === undefined) return this.vars[n]; this.vars[n] = f; if (p) this.vars[n + 'Params'] = p; return this }
    kill() { const p = this.parent; if (p) { p._kids = p._kids.filter((x) => x !== this); p._grown() } this._dead = true; return this }
    then(f) { if (f) { const g = f; f = null; setTimeout(() => g(), 0) } return Promise.resolve() }
    invalidate() { return this }
    revert() { this._go(0, true, true); return this.kill() }
    globalTime(t) { return (this.parent ? this.parent.globalTime(this._s) : this._s) + t }
  }

  class Tween extends Anim {
    constructor(targets, v, mode, from) {
      super(v)
      const o = v; this._d = o.duration ?? 0.5; this.targets_ = toArray(targets, scope); this._mode = mode; this._fr = from; this.touch = new Set(); this._ways = null
      this.ratio = 0; this._ease = null
      if (o.scrollTrigger) warn('scrollTrigger does nothing in a video: a scene moves with its time')
      if (o.keyframes) this._frames()
    }
    targets() { return this.targets_ }
    /** keyframes become a small timeline that this tween plays */
    _frames() {
      let k = this.vars.keyframes, each = this.vars.easeEach, all = this.vars.ease
      if (isO(k) && !Array.isArray(k)) { each = k.easeEach ?? each; all = k.ease ?? all }
      const tl = new Timeline({ paused: true }), D0 = this._d, T = this.targets_
      if (Array.isArray(k)) { for (const f of k) tl.to(T, { ease: each ?? 'none', ...f, duration: f.duration ?? (this.vars.duration ?? k.length * 0.5) / k.length }, f.delay ? `+=${f.delay}` : undefined); if (this.vars.duration === undefined) this._d = tl.duration() }
      else if (Object.keys(k).some((x) => /%$/.test(x))) {
        const keys = Object.keys(k).filter((x) => /%$/.test(x)).sort((a, b) => parseFloat(a) - parseFloat(b)), last = {}
        for (const q of keys) { const at = parseFloat(q) / 100 * D0, { ease: e, ...props } = k[q]; for (const p in props) { if (last[p] === undefined && !at) tl.set(T, { [p]: props[p] }, 0); else { const s = last[p] ?? 0; tl.to(T, { [p]: props[p], duration: at - s, ease: e ?? each ?? 'power1.inOut' }, s) } last[p] = at } }
      } else for (const p in k) { const a = k[p]; if (p === 'ease' || p === 'easeEach' || !Array.isArray(a)) continue; const s = D0 / (a.length - 1); tl.set(T, { [p]: a[0] }, 0); for (let i = 1; i < a.length; i++) tl.to(T, { [p]: a[i], duration: s, ease: each ?? 'power1.inOut' }, (i - 1) * s) }
      this._inner = tl; this._len = tl.duration() || 1; this._ease = ease(all ?? 'none')
    }
    _init() {
      const v = this.vars, all = this.targets_
      if (!this._ease) this._ease = ease(v.ease); this._yease = v.yoyoEase && v.yoyoEase !== true ? ease(v.yoyoEase) : null
      this._ways = []; if (this._inner) return
      if (this._mode !== 'to' && v.immediateRender === false) this._before = all.filter(isEl).map((el) => { const o = {}, f = { ...form(el) }; for (let k of new Set([...Object.keys(this._fr || {}), ...Object.keys(v)])) { if (OWN.has(k)) continue; k = ALIAS[k] || k; if (k === 'scale') o.scaleX = o.scaleY = 0; else if (k in T0) o[k] = 0; else if (has(el, k)) o[k] = el.style[cssName(k)]; if (k in T0 || k === 'scale') { if (k === 'scale') { o.scaleX = f.scaleX; o.scaleY = f.scaleY } else o[k] = f[k] } } return [el, o] })
      if (v.startAt) new Tween(all, { ...v.startAt, duration: 0 }, 'to')._go(0)
      const flat = (o) => { if (!o) return o; const r = {}; for (const k in o) if (k === 'css' && isO(o.css)) Object.assign(r, o.css); else if (k === 'scale' && true) { r.scaleX = o[k]; r.scaleY = o[k] } else r[k] = o[k]; return r }
      const list = (o, el) => (isEl(el) ? flat(o) : o), F = this._fr
      const mod = v.modifiers, snap = isO(v.snap) ? v.snap : isS(v.snap) ? { [v.snap]: 1 } : null, back = []
      all.forEach((el, i) => {
        const to = list(v, el), fr = list(F, el)
        const keys = new Set(this._mode === 'from' ? Object.keys(to) : [...(fr ? Object.keys(fr) : []), ...Object.keys(to)])
        for (const p of keys) {
          if (OWN.has(p) && !(p in plugs)) continue
          let f
          if (this._mode === 'from') f = (() => { const g = way(el, p, to[p], i, all, undefined, this); return p in plugs && p !== 'drawSVG' ? (r, e) => g(1 - r, e) : (r, e) => g(1 - r, 0) })()
          else if (fr && p in fr) f = p in to ? way(el, p, to[p], i, all, fr[p], this) : ((g) => (r) => g(1 - r))(way(el, p, fr[p], i, all, undefined, this))
          else f = way(el, p, to[p], i, all, undefined, this)
          const s = snap && snap[p], md = mod && mod[p], q = ALIAS[p] || p
          if (s || md) { const g = f; f = (r, e) => { g(r, e); const tr = isEl(el) && q in T0, st = isEl(el) && !tr && has(el, p) && !(p in el), get = tr ? form(el)[q] : st ? el.style[cssName(p)] : el[p], n = parseFloat(get), u = isS(get) ? get.replace(/^[-+\d.e]+/i, '') : ''; let x = md ? md(isS(get) ? get : n, el) : utils.snap(s, n); if (tr) form(el)[q] = x; else if (st) put(el, p, isN(x) ? x + u : x); else el[p] = isN(x) && u ? x + u : x } }
          back.push(f)
        }
      })
      this._ways = back
    }
    _paint(r, end) { if (this._inner) return this._inner._go(Math.max(0, Math.min(1, r)) * this._len, true); for (const f of this._ways) f(r, end, this._t); for (const el of this.touch) draw(el, form(el)); this.touch.clear() }
    _go(T, quiet, back) {
      const tot = this._total(), first = !this._ways, was = this._t
      if (!first && T === was && !back && this._shown !== undefined && (this._shown === (back ? -1 : 1))) return
      if (first) { if (back) return; this._init() }
      const [t, n] = this._in(T), d = this._d
      let r
      if (!d) r = back ? 0 : 1
      else { const p = Math.min(1, Math.max(0, t / d)); r = this._yease && n % 2 ? 1 - this._yease(1 - p) : this._ease(p); if (p === 1 || p === 0) r = p === 1 ? (this._yease ? 1 : this._ease(1)) : this._ease(0) }
      this._t = T; this.ratio = r; this._shown = back ? -1 : 1
      if (this._inner && back) this._inner._go(0, true, true); else if (back && this._before) { for (const [el, o] of this._before) { let t = false; for (const k in o) if (k in T0) { form(el)[k] = o[k]; t = true } else put(el, k, o[k]); if (t) draw(el, form(el)) } } else this._paint(r, back ? -1 : 0)
      if (!quiet && !back) { if (!this._begun) { this._begun = true; this._call('onStart') } this._call('onUpdate'); if (T >= tot && !this._was) { this._was = true; this._call('onComplete') } }
      if (!quiet && back && d && this._begun) this._call('onUpdate') // taken back to before its start: what it wrote goes back too
      if (T < tot) this._was = false; if (back) { this._begun = false; this._t = 0 }
    }
    invalidate() { this._ways = null; this._shown = undefined; return this }
  }

  class Timeline extends Anim {
    constructor(v = {}) { super(v); this._kids = []; this.labels = {}; this._size = true; this._last = null; this._first = false; this._n = 0; if (v.paused) this._p = true }
    _grown() { let e = 0; for (const c of this._kids) { const x = c._end(); if (x < BIG) e = Math.max(e, x); else e = Math.max(e, c._s + BIG) } this._d = Math.min(e, BIG); if (this.parent) this.parent._grown() }
    _pos(p, len = 0, fresh) {
      const end = this._d >= BIG ? 0 : this._d, L = this._last
      if (p === undefined || p === null) return end
      if (isN(p)) return p
      p = String(p).trim(); const m = p.match(/^(.*?)([-+]=)?(-?[\d.]+%?)?$/)
      const amount = (s, sign) => { if (!s) return 0; const v = s.endsWith('%') ? parseFloat(s) / 100 * len : parseFloat(s); return sign === '-=' ? -v : v }
      if (p[0] === '<' || p[0] === '>') { const base = L ? (p[0] === '<' ? L._s : L._end()) : 0, s = p.slice(1), q = s.match(/^([-+]=)?(-?[\d.]+%?)?$/); if (q && q[2] && q[2].endsWith('%')) return base + parseFloat(q[2]) / 100 * (L ? (/^[<>]/.test(p) && L._total()) || 0 : 0) * (q[1] === '-=' ? -1 : 1); return base + (q ? amount(q[2], q[1]) : 0) }
      if (/^[-+]=/.test(p)) return end + amount(p.slice(2), p.slice(0, 2))
      if (!isNaN(+p)) return +p
      let name = p, off = 0; if (!(p in this.labels) && m && m[2]) { name = m[1]; off = amount(m[3], m[2]) }
      if (!(name in this.labels)) { if (fresh === false) return end; this.labels[name] = end }
      return this.labels[name] + off
    }
    add(c, p) {
      if (Array.isArray(c)) { const at = this._pos(p); c.forEach((x) => this.add(x, at)); return this }
      if (isS(c)) { this.labels[c] = this._pos(p); return this }
      if (isF(c)) return this.call(c, null, p)
      if (c.parent) { c.parent._kids = c.parent._kids.filter((x) => x !== c) } roots.delete(c)
      c._s = this._pos(p, c._total()) + (c._delay || 0); c.parent = this; c._n = ++this._n; if (!c._keep) c._p = false
      const k = this._kids; let i = k.length; while (i && k[i - 1]._s > c._s + EPS) i--; k.splice(i, 0, c)
      this._last = c; this._grown(); return this
    }
    insert(c, p) { return this.add(c, p) }
    addLabel(n, p) { this.labels[n] = this._pos(p); return this }
    removeLabel(n) { delete this.labels[n]; return this }
    _with(v) { const p = []; for (let t = this; t; t = t.vars.inherit === false ? null : t.parent) if (t.vars.defaults) p.unshift(t.vars.defaults); return Object.assign({}, base, ...p, v) }
    to(t, v, p) { return make(this, t, this._with(v), 'to', undefined, p) }
    from(t, v, p) { return make(this, t, this._with(v), 'from', undefined, p) }
    fromTo(t, a, b, p) { return make(this, t, this._with(b), 'fromTo', a, p) }
    staggerTo(t, d, v, s, p) { return this.to(t, { ...v, duration: d, stagger: s }, p) }
    set(t, v, p) { const w = { ...v, duration: 0, stagger: v.stagger, immediateRender: !!v.immediateRender }; return make(this, t, w, 'to', undefined, p) }
    call(f, a, p) { const c = new Tween({}, { duration: 0 }, 'to'); c._go = function (T, quiet, back) { this._t = T; if (back) this._did = false; else if (!this._did) { this._did = true; if (!quiet) f.apply(null, a || []) } }; return this.add(c, p) }
    addPause() { return this }
    recent() { return this._last }
    getChildren(nested = true, tweens = true, lines = true) { return this._kids.flatMap((c) => [...((c._size ? lines : tweens) ? [c] : []), ...(nested && c._size ? c.getChildren(true, tweens, lines) : [])]) }
    getTweensOf(t) { const l = toArray(t); return this.getChildren(true, true, false).filter((c) => c.targets_.some((x) => l.includes(x))) }
    getById(id) { return this.getChildren().find((c) => c.vars.id === id) }
    killTweensOf(t) { this.getTweensOf(t).forEach((c) => c.kill()); return this }
    clear() { this._kids = []; this.labels = {}; this._d = 0; return this }
    shiftChildren(x) { this._kids.forEach((c) => { c._s += x }); this._grown(); return this }
    currentLabel() { const t = this.time(); return Object.keys(this.labels).filter((k) => this.labels[k] <= t + EPS).sort((a, b) => this.labels[b] - this.labels[a])[0] }
    nextLabel(t = this.time()) { return Object.keys(this.labels).filter((k) => this.labels[k] > t + EPS).sort((a, b) => this.labels[a] - this.labels[b])[0] }
    tweenTo(p, v = {}) { const to = this._pos(p); return motion.to(this, { time: to, duration: Math.abs(to - this.time()), ease: 'none', ...v }) }
    tweenFromTo(a, b, v = {}) { const x = this._pos(a), y = this._pos(b); return motion.fromTo(this, { time: x }, { time: y, duration: Math.abs(y - x), ease: 'none', ...v }) }
    invalidate() { this._kids.forEach((c) => c.invalidate()); return this }
    _go(T, quiet, back) {
      const was = this._t, [t, n] = this._in(T), old = this._in(was), tot = this._total()
      if (old[1] !== n && !this._yo && this._first) this._run(0, old[0], true, true) // the next round starts from the beginning
      this._t = T
      this._run(t, old[1] !== n && !this._yo ? 0 : old[0], quiet, back); this._first = !back
      if (!quiet && !back) { if (!this._begun && T > 0) { this._begun = true; this._call('onStart') } this._call('onUpdate'); if (T >= tot && !this._was) { this._was = true; this._call('onComplete') } }
      if (T < tot) this._was = false; if (back) this._begun = false
    }
    _run(t, from, quiet, back) {
      const at = (c) => { const x = (t - c._s) * Math.abs(c._k || 1), tot = c._total(); return x < 0 ? -1 : Math.min(x, tot) }
      if (t >= from && !back) { for (const c of [...this._kids]) { const x = at(c); if (x >= -EPS && x !== -1) c._go(Math.max(0, x), quiet); else if (c._on) { c._go(0, quiet, true) } c._on = x !== -1 } } else {
        for (const c of [...this._kids].reverse()) { const x = at(c); if (x === -1 || back) { if (c._on) c._go(0, quiet, true); c._on = false } }
        if (!back) for (const c of [...this._kids].reverse()) { const x = at(c); if (x !== -1 && !(c._t === x && c._on)) c._go(x, quiet); if (x !== -1) c._on = true }
      }
    }
  }

  // ── making them ──
  const roots = new Set(), base = {}; let tick = 0, scope = null
  function spread(s, n, all) { // how much later each of n begins
    if (isF(s)) return (i, el) => s(i, el, all)
    if (isN(s) || isS(s)) s = { each: +s }
    const f = s.from ?? 0, g = s.grid === 'auto' ? (() => { const t = all[0] && all[0].getBoundingClientRect ? all.findIndex((e, i) => i && e.getBoundingClientRect().left <= all[0].getBoundingClientRect().left + 1) : 0; return [0, t > 0 ? t : n] })() : s.grid, cols = g ? g[1] || n : n, rows = g ? Math.ceil(n / cols) : 1
    const [fx, fy] = Array.isArray(f) ? [f[0] * (cols - 1), f[1] * (rows - 1)] : f === 'center' || f === 'edges' ? [(cols - 1) / 2, (rows - 1) / 2] : f === 'end' ? [(n - 1) % cols, Math.floor((n - 1) / cols)] : f === 'start' || f === 'random' ? [0, 0] : [f % cols, Math.floor(f / cols)]
    let dist = Array.from({ length: n }, (_, i) => { const x = Math.abs(i % cols - fx), y = Math.abs(Math.floor(i / cols) - fy); return s.axis === 'x' ? x : s.axis === 'y' ? y : g ? Math.hypot(x, y) : x })
    if (f === 'random') { dist = dist.map((_, i) => i); for (let i = n - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [dist[i], dist[j]] = [dist[j], dist[i]] } }
    const lo = Math.min(...dist), hi = Math.max(...dist), wide = hi - lo || 1; if (f === 'edges') dist = dist.map((x) => hi - x + lo)
    const total = s.amount !== undefined ? s.amount : (s.each || 0) * (!g ? n - 1 : s.axis === 'y' ? n / cols : s.axis === 'x' ? cols : Math.max(cols, n / cols)), e = s.ease ? ease(s.ease) : named.none
    return (i) => near(e((dist[i] - lo) / wide) * total) + (s.base || 0)
  }
  function make(tl, targets, v, mode, from, p) {
    const el = toArray(targets, scope), show = mode !== 'to' && v.immediateRender !== false || (v.immediateRender === true)
    if (v.stagger && el.length > 1) {
      const s = v.stagger, at = spread(s, el.length, el), { stagger: _, delay = 0, onComplete, onStart, onUpdate, onCompleteParams, onStartParams, repeat, repeatDelay, yoyo, ...rest } = v, g = new Timeline({ onComplete, onStart, onUpdate, onCompleteParams, onStartParams, repeat, repeatDelay, yoyo, delay })
      const extra = isO(s) && !isF(s) ? Object.fromEntries(['ease', 'repeat', 'repeatDelay', 'yoyo', 'onComplete', 'onStart', 'onUpdate'].filter((k) => k in s).map((k) => [k, s[k]])) : {}
      const kids = el.map((x, i) => { const one = (o) => { if (!o) return o; const r = {}; for (const k in o) { const q = o[k]; r[k] = isF(q) && !/^on[A-Z]|^ease|^modifiers|^stagger/.test(k) ? pick(q, i, x, el) : q } return r }; const w = { ...one(rest), ...extra }; return [new Tween([x], w, mode, one(from)), at(i, x)] })
      kids.forEach(([t, a]) => g.add(t, a)); if (show) kids.forEach(([t]) => first(t))
      g._group = true
      if (tl) { tl.add(g, p); return tl } return loose(g, v)
    }
    const t = new Tween(el, v, mode, from); if (show) first(t)
    if (tl) { tl.add(t, p); return tl }
    return loose(t, v)
  }
  const first = (t) => { t._init(); t._paint(t._ease(0), 0); t._shown = undefined }
  function loose(t, v) { // outside a timeline: runs by the page's clock
    t._from = tick + (t._delay || 0); if (v.paused) t._p = true; roots.add(t); if (!t._d && !t._delay && !t._p && !t._size) { t._go(0); roots.delete(t) } return t
  }
  let begun = null
  const film = () => !!W.__fulatoSeek // drawn picture by picture: the film's time is the time, and it may go back
  const beat = (ms) => { begun ??= film() ? 0 : ms; const now = (ms - begun) / 1000, step = now - tick; tick = now; for (const a of [...roots]) { if (a._p || a._dead) continue; const x = a._k < 0 ? a._t + step * a._k : a._at === undefined ? (now - (a._from || 0)) * a._k : a._at + step * a._k; if (x < 0 && a._k > 0) { if (film() && a._t) a._go(0); continue } a._go(Math.max(0, Math.min(a._total(), x))); if (a._k > 0 && x >= a._total() && !(a._size) && !film()) roots.delete(a) } for (const f of ticks) f(now, step * 1000, Math.round(now * 60)); if (ticks.size || (film() ? [...roots].some((a) => !a._p && !a._dead) : roots.size)) requestAnimationFrame(beat); else running = false }
  const ticks = new Set(); let running = false
  const run = () => { if (!running) { running = true; requestAnimationFrame(beat) } }

  // ── small helpers scenes use ──
  const utils = {
    toArray, selector: (s) => (q) => toArray(q, s), random: (a, b, st, fn) => { if (Array.isArray(a)) { const g = () => a[Math.floor(rnd() * a.length)]; return b === true ? g : g() } if (st === true || fn === true) { const q = st === true ? 0 : st; return () => utils.random(a, b, q) } const v = a + rnd() * (b - a); return st ? near(Math.round(v / st) * st) : v },
    clamp: (a, b, v) => (v === undefined ? (x) => Math.min(b, Math.max(a, x)) : Math.min(b, Math.max(a, v))), mapRange: (a, b, c, d, v) => { const f = (x) => c + (x - a) / (b - a) * (d - c); return v === undefined ? f : f(v) }, normalize: (a, b, v) => { const f = (x) => (x - a) / (b - a); return v === undefined ? f : f(v) },
    interpolate: (a, b, r) => { const f = Array.isArray(a) && b !== undefined && isN(b) && r === undefined ? null : isN(a) && isN(b) ? (x) => a + (b - a) * x : isS(a) ? (mix(a, b) || ((x) => (x > 0 ? b : a))) : isO(a) ? (() => { const l = Object.keys(b).map((k) => [k, utils.interpolate(a[k], b[k])]), o = Array.isArray(a) ? [...a] : { ...a }; return (x) => { l.forEach(([k, g]) => { o[k] = g(x) }); return o } })() : null; if (!f) { const n = a.length - 1, x = Math.max(0, Math.min(1, b)) * n, i = Math.min(n - 1, Math.floor(x)); return utils.interpolate(a[i], a[i + 1], x - i) } return r === undefined ? f : f(r) },
    wrap: (a, b, v) => { if (Array.isArray(a)) { const f = (i) => a[((i % a.length) + a.length) % a.length]; return b === undefined ? f : f(b) } const f = (x) => ((x - a) % (b - a) + (b - a)) % (b - a) + a; return v === undefined ? f : f(v) },
    wrapYoyo: (a, b, v) => { const l = Array.isArray(a) ? a : null, n = l ? l.length - 1 : b - a, f = (x) => { let q = l ? x : x - a; q = ((q % (2 * n)) + 2 * n) % (2 * n); q = q > n ? 2 * n - q : q; return l ? l[q] : a + q }; const x = l ? b : v; return x === undefined ? f : f(x) },
    snap: (s, v) => { const f = (x) => (Array.isArray(s) ? s.reduce((q, y) => (Math.abs(y - x) < Math.abs(q - x) ? y : q)) : isF(s) ? s(x) : isO(s) ? utils.snap(s.values || s.increment, x) : near(Math.round(x / s) * s)); return v === undefined ? f : f(v) },
    distribute: (o) => (i, t, l) => { const f = spread({ ...o, amount: o.amount, each: o.each }, l.length, l); return f(i) }, shuffle: (l) => { for (let i = l.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [l[i], l[j]] = [l[j], l[i]] } return l }, pipe: (...f) => (x) => f.reduce((v, g) => g(v), x), unitize: (f, u = '') => (x) => f(parseFloat(x)) + (u || String(x).replace(/^[-+\d.]+/, '')),
    splitColor: (c) => { const q = color(c) || [0, 0, 0, 1]; return q[3] === 1 ? q.slice(0, 3) : q }, getUnit: (v) => (split(v) || [0, ''])[1], checkPrefix: (p) => p,
  }
  const motion = {
    version: 'fulato', utils, core: {}, plugins: plugs, parseEase: ease, defaults: (v) => (v ? (Object.assign(base, v), motion) : base), config: () => motion, registerPlugin: () => motion, registerEffect: (o) => { motion.effects[o.name] = (t, v) => o.effect(toArray(t), { ...o.defaults, ...v }) }, registerEase: (n, f) => { named[n] = f }, effects: {},
    timeline: (v = {}) => { const t = new Timeline(v); roots.add(t); t._from = tick + (v.delay || 0); run(); return t },
    to: (t, v) => { const a = make(null, t, { ...base, ...v }, 'to'); run(); return a }, from: (t, v) => { const a = make(null, t, { ...base, ...v }, 'from'); run(); return a }, fromTo: (t, a, b) => { const x = make(null, t, { ...base, ...b }, 'fromTo', a); run(); return x },
    set: (t, v) => make(null, t, { ...v, duration: 0 }, 'to'), delayedCall: (d, f, a) => motion.to({}, { duration: 0.0001, delay: d, onComplete: f, onCompleteParams: a }), killTweensOf: (t) => { const l = toArray(t); for (const r of [...roots]) { if (r._size) r.killTweensOf(l); else if (r.targets_.some((x) => l.includes(x))) roots.delete(r) } },
    getProperty: (t, p, u) => { const el = toArray(t)[0]; if (!el) return ''; const k = ALIAS[p] || p, v = isEl(el) ? (k in T0 ? form(el)[k] : k === 'scale' ? form(el).scaleX : has(el, p) ? now(el, p) : el[p]) : el[p]; const n = split(v); return u ? (n ? n[0] + u : v) : n ? n[0] : v }, setProperty: (t, v) => motion.set(t, v),
    quickSetter: (t, p, u = '') => (v) => motion.set(t, { [p]: u ? v + u : v }), quickTo: (t, p, v = {}) => (x) => motion.to(t, { ...v, [p]: x }), getTweensOf: () => [], isTweening: () => false, exportRoot: () => motion.timeline(), globalTimeline: { timeScale: () => 1, pause() {}, play() {}, time: () => tick, getChildren: () => [...roots] },
    context: (f, s) => { const was = scope; scope = s ? (s.current || (isS(s) ? D.querySelector(s) : s)) : null; const c = { add: (g) => g(), revert() {}, kill() {}, selector: utils.selector(s) }; try { f && f(c) } finally { scope = was } return c }, matchMedia: () => ({ add: (q, f) => (isO(q) || matchMedia(q).matches) && f({ conditions: {} }), revert() {} }),
    ticker: { add: (f) => { ticks.add(f); run() }, remove: (f) => ticks.delete(f), get time() { return tick }, get frame() { return Math.round(tick * 60) }, lagSmoothing() {}, fps() {} }, updateRoot() {},
  }
  Object.assign(motion.core, { Tween, Timeline, Animation: Anim })

  // ── words and letters on their own ──
  class SplitText {
    constructor(t, o = {}) {
      this.elements = toArray(t); this.chars = []; this.words = []; this.lines = []; this.masks = []; this._was = this.elements.map((e) => e.innerHTML); this.vars = o
      const type = String(o.type || 'chars,words,lines'), wantC = /char/.test(type), wantW = /word/.test(type) || wantC, wantL = /line/.test(type)
      const box = (cls, tag = 'div') => { const d = D.createElement(tag); d.style.cssText = 'position:relative;display:inline-block'; if (cls) d.className = cls.replace('++', ''); d.setAttribute('aria-hidden', 'true'); return d }
      const parts = (s) => (W.Intl && Intl.Segmenter ? [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(s)].map((x) => x.segment) : [...s])
      for (const el of this.elements) {
        if (o.aria !== 'none' && !el.hasAttribute('aria-label')) el.setAttribute('aria-label', el.textContent.trim())
        const mine = [], go = (node) => { for (const c of [...node.childNodes]) { if (c.nodeType === 3) { const f = D.createDocumentFragment(); for (const p of c.textContent.split(/(\s+)/)) { if (!p) continue; if (/^\s+$/.test(p)) { f.append(' '); continue } const w = box(o.wordsClass || (/word/.test(type) ? 'word' : '')); mine.push(w); if (wantC) for (const g of parts(p)) { const k = box(o.charsClass || 'char'); k.textContent = g; w.append(k); this.chars.push(k) } else w.textContent = p; f.append(w) } c.replaceWith(f) } else if (c.nodeType === 1 && c.tagName !== 'BR') go(c) } }
        go(el); if (wantW || wantL) this.words.push(...mine)
        if (wantL) {
          const rows = []; let y = null; for (const w of mine) { const top = w.offsetTop; if (y === null || Math.abs(top - y) > w.offsetHeight * 0.4) { rows.push([]); y = top } rows[rows.length - 1].push(w) }
          const align = getComputedStyle(el).textAlign, all = rows.map((r) => { const l = box(o.linesClass || 'line'); l.style.display = 'block'; l.style.textAlign = align; l.style.whiteSpace = 'nowrap'; r.forEach((w, i) => { if (i) l.append(' '); let q = w; for (let p = w.parentNode; p && p !== el; p = p.parentNode) { const c = p.cloneNode(false); c.append(q); q = c } l.append(q) }); return l })
          el.replaceChildren(...all); this.lines.push(...all)
        }
        if (o.mask) { for (const x of o.mask === 'lines' ? this.lines : o.mask === 'words' ? mine : this.chars) if (x.parentNode && el.contains(x)) { const m = box(''); m.style.overflow = 'clip'; if (o.mask === 'lines') m.style.display = 'block'; x.replaceWith(m); m.append(x); this.masks.push(m) } }
      }
      if (!/word/.test(type)) this.words = wantC || wantL ? this.words : []
      if (o.onSplit) o.onSplit(this)
    }
    split() { return this }
    revert() { this.elements.forEach((e, i) => { e.innerHTML = this._was[i] }); return this }
    static create(t, o) { return new SplitText(t, o) }
  }

  const tool = (name) => ({ name, version: 'fulato', register() {}, create: () => null, getRawPath: () => [], convertToPath: (t) => toArray(t).map((el) => asPath(el)) })
  const asPath = (el) => { if (el.tagName === 'path') return el; const p = D.createElementNS('http://www.w3.org/2000/svg', 'path'), g = (k) => parseFloat(el.getAttribute(k)) || 0, t = el.tagName; for (const a of el.attributes) if (!/^(x|y|width|height|rx|ry|cx|cy|r|points|x1|x2|y1|y2)$/.test(a.name)) p.setAttribute(a.name, a.value); const rx = t === 'circle' ? g('r') : g('rx'), ry = t === 'circle' ? g('r') : g('ry') || rx; p.setAttribute('d', t === 'rect' ? (rx ? `M${g('x') + rx},${g('y')}h${g('width') - 2 * rx}a${rx},${ry} 0 0 1 ${rx},${ry}v${g('height') - 2 * ry}a${rx},${ry} 0 0 1 ${-rx},${ry}h${2 * rx - g('width')}a${rx},${ry} 0 0 1 ${-rx},${-ry}v${2 * ry - g('height')}a${rx},${ry} 0 0 1 ${rx},${-ry}z` : `M${g('x')},${g('y')}h${g('width')}v${g('height')}h${-g('width')}z`) : t === 'circle' || t === 'ellipse' ? `M${g('cx') + rx},${g('cy')}a${rx},${ry} 0 1 1 ${-2 * rx},0a${rx},${ry} 0 1 1 ${2 * rx},0z` : t === 'line' ? `M${g('x1')},${g('y1')}L${g('x2')},${g('y2')}` : 'M' + (el.getAttribute('points') || '').trim() + (t === 'polygon' ? 'z' : '')); el.replaceWith(p); return p }
  Object.assign(W, { motion, gsap: motion, SplitText, CustomEase, TweenMax: motion, TweenLite: motion, TimelineMax: Timeline, TimelineLite: Timeline })
  for (const n of ['DrawSVGPlugin', 'MotionPathPlugin', 'MorphSVGPlugin', 'TextPlugin', 'ScrambleTextPlugin']) W[n] = tool(n)
  W.CustomBounce = { create: (id, o = {}) => (named[id] = ease('bounce.out')) }; W.CustomWiggle = { create: (id, o = {}) => { const n = o.wiggles || 10; return (named[id] = (p) => Math.sin(p * Math.PI * 2 * n / 2) * (1 - p)) } }; W.EasePack = {}; W.RoughEase = W.SlowMo = { ease }
})()
