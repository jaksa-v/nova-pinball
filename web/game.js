// The page around the game: loads it, passes on keys and touches, and shows what it says.
import { openStage } from './stage.js'
import { openSound } from './sound.js'

const START = 0, PAUSE = 1, MUTE = 2, PICK = 3, FRONT = 4, LET_GO = 5, PLUNGE = 6, FLIP_LEFT = 7, FLIP_RIGHT = 8
const KEYS = { ArrowLeft: 1, ArrowRight: 2, ArrowUp: 3, ArrowDown: 4, ' ': 5, Escape: 6 }
const SAVED = 'nova-pinball'
const $ = id => document.getElementById(id)
const say = text => { $('cover').textContent = text }
const version = new URL(import.meta.url).search

async function fetched(name) {
  const r = await fetch(new URL('art/' + name, import.meta.url).href + version)
  if (!r.ok) throw Error(`${name}: ${r.status}`)
  return r.arrayBuffer()
}

// The best score and the settings from last time. A browser may refuse to keep them.
function recall() { try { return JSON.parse(localStorage.getItem(SAVED)) ?? {} } catch { return {} } }
function remember(s) { try { localStorage.setItem(SAVED, JSON.stringify(s)) } catch {} }

/** Wraps the Blood side (web.blood) in plain functions. */
async function openGame(layout, view, parts, saved) {
  const { instance: { exports: e } } = await WebAssembly.instantiate(await fetched('../game.wasm'))
  e.__wasm_call_ctors?.()
  const room = 1 << 21, out = e.blood_alloc(room, 16) >>> 0
  const bytes = n => new Uint8Array(e.memory.buffer, out, n), floats = n => new Float32Array(e.memory.buffer, out, n)
  const json = n => JSON.parse(new TextDecoder().decode(bytes(n)))
  const given = [layout, view, parts].flatMap(text => {
    const b = new TextEncoder().encode(text), at = e.blood_alloc(b.length, 16) >>> 0
    new Uint8Array(e.memory.buffer, at, b.length).set(b)
    return [at, b.length]
  })
  const game = e.nova_web_open(...given, saved.best ?? 0, saved.theme ?? 0, saved.muted ? 1 : 0, Date.now() & 0x7fffffff)
  if (!game) throw Error('The table could not be read')
  return {
    themes: json(e.nova_web_themes(out, room)),
    frame: dt => floats(e.nova_web_frame(game, dt, out, room / 4)),
    panel: () => json(e.nova_web_panel(game, out, room)),
    key: (code, down) => e.nova_web_key(game, code, down ? 1 : 0) === 1,
    do: (what, value = 0) => e.nova_web_do(game, what, Number(value)),
    hear: () => floats(3 + 4 * e.nova_web_hear(game, out, 3 + 4 * 64)),
    sound: id => { const n = e.nova_web_sound(id, out, room / 4); return n ? floats(n) : null },
  }
}

const css = c => `rgb(${c.map(v => Math.round(255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * Math.min(v, 1) ** (1 / 2.4) - 0.055))).join(' ')})`

function showThemes(game) {
  $('themes').append(...game.themes.map((t, i) => {
    const b = document.createElement('button'), dots = [t.left, t.right].map(c => { const d = document.createElement('i'); d.style.background = css(c); return d })
    b.append(...dots, t.name)
    b.onclick = () => game.do(PICK, i)
    return b
  }))
}

const touch = matchMedia('(hover: none) and (pointer: coarse)').matches
let shown = ''
function show(p) {
  if (touch) p.message = p.message.replace('Press Space', 'Tap the table').replace('Hold Space', 'Hold the table')
  const text = JSON.stringify(p)
  if (text === shown) return
  shown = text
  for (const id of ['points', 'ball', 'bonus', 'best', 'message']) if ($(id).textContent !== p[id]) $(id).textContent = p[id]
  $('message').style.color = css(p.accent)
  $('game').textContent = p.button
  $('sound').textContent = p.saved.muted ? 'Turn sound on' : 'Turn sound off'
  p.goals.forEach((g, i) => { const row = $('goals').children[i]; row.children[0].textContent = g.what; row.children[1].textContent = g.done })
  ;[...$('themes').children].forEach((b, i) => b.setAttribute('aria-pressed', i === p.saved.theme))
}

async function run() {
  if (typeof DecompressionStream === 'undefined') return say('This browser is too old for the game. Try a newer version.')
  const text = async name => new TextDecoder().decode(await fetched(name))
  const [art, layout] = await Promise.all([text('art.json').then(JSON.parse), text('layout.json')])
  const game = await openGame(layout, JSON.stringify(art.view), JSON.stringify(art.parts), recall())
  showThemes(game)
  let panel = game.panel()
  show(panel)
  const canvas = $('table'), stage = await openStage(canvas, art, fetched)
  if (!stage) return say('The game needs WebGL 2, which this browser has turned off or does not have.')
  canvas.addEventListener('webglcontextlost', () => { say('The graphics chip was reset. Reload the page to carry on.'); $('cover').hidden = false })

  let sound
  const wake = () => { try { sound ??= openSound(game.sound); sound.wake() } catch {} }

  addEventListener('keydown', e => {
    if (e.metaKey || e.ctrlKey || e.altKey) return
    // Someone moving through the buttons with Tab still presses them with Space.
    if ((e.key === ' ' || e.key === 'Enter') && e.target.closest?.('button, a')) return
    const code = KEYS[e.key] ?? (e.key.length === 1 ? e.key.codePointAt(0) : 0)
    if (!code || e.repeat) { if (KEYS[e.key]) e.preventDefault(); return }
    wake()
    if (game.key(code, true)) e.preventDefault()
  })
  addEventListener('keyup', e => { const code = KEYS[e.key] ?? (e.key.length === 1 ? e.key.codePointAt(0) : 0); if (code) game.key(code, false) })
  // Leaving the page pauses the game, as switching windows does on the Mac.
  addEventListener('blur', () => game.do(FRONT, false))
  document.addEventListener('visibilitychange', () => { if (document.hidden) { game.do(FRONT, false); sound?.sleep() } else sound?.wake() })

  const press = (id, what) => { $(id).onclick = () => { wake(); game.do(what()) } }
  press('game', () => panel.playing ? PAUSE : START)
  press('sound', () => MUTE)
  // The keyboard goes back to the table after a click.
  $('panel').addEventListener('click', e => e.target.closest('button')?.blur())

  // On a touch screen, hold the table to pull the plunger, and tap its left or right half to flip.
  const fingers = new Map()
  canvas.addEventListener('pointerdown', e => {
    if (e.pointerType === 'mouse') return
    e.preventDefault()
    wake()
    const box = canvas.getBoundingClientRect(), what = panel.waiting ? PLUNGE : e.clientX < box.left + box.width / 2 ? FLIP_LEFT : FLIP_RIGHT
    fingers.set(e.pointerId, what)
    game.do(what, true)
  })
  for (const kind of ['pointerup', 'pointercancel']) canvas.addEventListener(kind, e => { if (fingers.has(e.pointerId)) { game.do(fingers.get(e.pointerId), false); fingers.delete(e.pointerId) } })

  let last = performance.now(), kept = JSON.stringify(panel.saved), rays = 4, slow = 0
  stage.draw(game.frame(0), rays)
  $('cover').hidden = true
  function turn(now) {
    requestAnimationFrame(turn)
    // Between games the lamps still run, but slowly enough to spare the battery.
    if (!panel.live && now - last < 30) return
    const dt = (now - last) / 1000
    last = now
    stage.draw(game.frame(dt), rays)
    // A chip that cannot keep up gets a simpler ball.
    if (panel.live) slow = dt > 0.022 && dt < 0.2 ? slow + 1 : Math.max(slow - 1, 0)
    if (slow > 40 && rays > 2) { rays--; slow = 0 }
    const h = game.hear()
    if (sound) {
      sound.set(h[0], h[1], h[2])
      for (let i = 3; i < h.length; i += 4) sound.play(h[i], h[i + 1], h[i + 2], h[i + 3])
    }
    panel = game.panel()
    show(panel)
    const saved = JSON.stringify(panel.saved)
    if (saved !== kept && !panel.playing) { kept = saved; remember(panel.saved) }
  }
  addEventListener('pagehide', () => remember(game.panel().saved))
  requestAnimationFrame(turn)
}

run().catch(e => { console.error(e); say('The game could not start. Reload the page to try again.') })
