/* Pages inside a page: an element with data-composition-src shows another file of the scene, with its own values, style, script and timeline.
   The same file can be shown more than once. Its style reaches nothing outside of it. */
(() => {
  const F = window.__fulato; if (F.mount) return
  let now = null, n = 0
  const values = (e) => { try { return JSON.parse(e?.getAttribute('data-variable-values') || '{}') } catch { return {} } }
  const defaults = (e) => { try { return Object.fromEntries(JSON.parse(e?.getAttribute('data-composition-variables') || '[]').map((v) => [v.id, v.default])) } catch { return {} } }
  /** what the script of a page asks for: its values, and the address of a file beside it */
  const api = { getVariables: () => ({ ...(now ? now.vals : defaults(document.documentElement)) }), assetUrl: (p) => (now ? new URL(p, now.base).href : p) }
  window.fulatoScene = api
  const named = (js) => { for (const m of js.matchAll(/\b(__\w+)\.(?:getVariables|assetUrl)\b/g)) window[m[1]] = Object.assign(window[m[1]] || {}, api) } // scenes from other tools call it by another name
  const scoped = (css, id) => {
    const out = []; css = css.replace(/@import[^;]+;|@font-face\s*{[^}]*}/g, (m) => { out.push(m); return '' })
    css = css.replace(/(^|[{},;]|\*\/)(\s*)([^{}@;]*?)(?=\{)/g, (m, a, b, sel) => a + b + sel.replace(/(^|,|\s)(?::root|html|body)(?![\w-])/g, '$1:scope'))
    return `${out.join('\n')}\n@scope ([data-mount="${id}"]) {\n${css}\n}`
  }
  const address = (p, base) => (/^(\.{1,2}\/)/.test(p) ? new URL(p, base).href : p) // plain names count from the scene's own folder
  const loaded = new Set()
  function script(old, box, base) {
    return new Promise((done) => {
      const s = document.createElement('script'), src = old.getAttribute('src'), mod = old.type === 'module'
      for (const a of old.attributes) if (a.name !== 'src') s.setAttribute(a.name, a.value)
      if (src) {
        const u = address(src, base); if (loaded.has(u) || [...document.scripts].some((x) => x.getAttribute('src') === u)) return done()
        loaded.add(u); s.src = u; s.async = false; s.onload = done; s.onerror = () => { console.error(`A script could not be loaded: ${src}`); done() }
      } else {
        named(old.textContent)
        if (mod) { const k = `m${++n}`; (F.done = F.done || {})[k] = done; s.textContent = `${old.textContent}\n;window.__fulato.done.${k}()`; setTimeout(done, 20000) } else s.textContent = old.textContent
      }
      box.append(s); if (!src && !mod) done()
    })
  }
  async function one(host) {
    const src = host.getAttribute('data-composition-src'), url = new URL(src, location.href), id = host.getAttribute('data-composition-id') || `mount${++n}`
    host.setAttribute('data-composition-id', id); host.setAttribute('data-mount', id)
    const r = await fetch(url); if (!r.ok) return console.error(`There is no file ${src}.`)
    const doc = new DOMParser().parseFromString(await r.text(), 'text/html'), t = doc.querySelector('template'), from = t ? t.content : doc.body
    const inner = from.querySelector('[data-composition-id]'), W = +host.getAttribute('data-width') || document.getElementById('root')?.offsetWidth || 1920, H = +host.getAttribute('data-height') || document.getElementById('root')?.offsetHeight || 1080
    const vals = { ...defaults(doc.documentElement), ...defaults(inner), ...values(host) }, all = [...(t ? [] : doc.head.querySelectorAll('style,script,link[rel=stylesheet]')), ...from.querySelectorAll('style,script,link[rel=stylesheet]')]
    for (const e of all) e.remove()
    const g = getComputedStyle(host); if (g.position === 'static') host.style.position = 'absolute'
    if (!host.offsetWidth || !host.offsetHeight) Object.assign(host.style, { left: '0', top: '0', width: `${W}px`, height: `${H}px` })
    for (const e of all) if (e.tagName === 'STYLE') { const s = document.createElement('style'); s.textContent = scoped(e.textContent, id); document.head.append(s) } else if (e.tagName === 'LINK' && !document.querySelector(`link[href="${CSS.escape(e.getAttribute('href'))}"]`)) document.head.append(document.importNode(e))
    host.replaceChildren(...[...from.childNodes].map((x) => document.importNode(x, true)))
    const own = host.querySelector('[data-composition-id]')
    if (own) {
      own.removeAttribute('data-start'); const w = +own.getAttribute('data-width'), h = +own.getAttribute('data-height')
      if (w && h && (w !== W || h !== H)) { const k = Math.min(W / w, H / h); Object.assign(own.style, { position: 'absolute', left: `${(W - w * k) / 2}px`, top: `${(H - h * k) / 2}px`, width: `${w}px`, height: `${h}px`, transform: `scale(${k})`, transformOrigin: '0 0' }) }
    }
    const key = own?.getAttribute('data-composition-id'), had = window.__timelines[key]
    now = { host, vals, base: url }; window.fulatoScene.host = host; window.fulatoScene.root = own || host
    for (const e of all) if (e.tagName === 'SCRIPT') await script(e, host, url)
    if (key && key !== id && window.__timelines[key] && window.__timelines[key] !== had) { window.__timelines[id] = window.__timelines[key]; if (had) window.__timelines[key] = had; else delete window.__timelines[key] }
    now = null
  }
  const first = document.documentElement
  F.mount = async () => {
    for (let round = 0; round < 6; round++) {
      const l = [...document.querySelectorAll('[data-composition-src]:not([data-mount])')]; if (!l.length) break
      for (const h of l) { try { await one(h) } catch (e) { console.error(`${h.getAttribute('data-composition-src')}: ${e?.stack || e}`) } now = null }
    }
    for (const k of Object.keys(window)) if (k.startsWith('__') && window[k]?.buildReady) await Promise.race([Promise.allSettled(Object.values(window[k].buildReady)), new Promise((r) => setTimeout(r, 20000))]) // a page that builds something first
  }
  // the page's own scripts can ask too, whatever they call it: they run later than this one
  new MutationObserver((l, o) => { for (const m of l) for (const e of m.addedNodes) if (e.tagName === 'SCRIPT' && !e.src && !now) named(e.textContent); if (document.readyState === 'complete') o.disconnect() }).observe(document, { childList: true, subtree: true })
})()
