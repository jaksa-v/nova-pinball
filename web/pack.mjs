// Turns the Mac app's renders into small files for the browser: node web/pack.mjs
// Light is kept on a logarithmic scale in 8-bit AVIFs, which web/table.frag undoes. The world position of
// each pixel is kept as its height alone, because the camera ray gives the rest.
import fs from 'node:fs'
import zlib from 'node:zlib'
import sharp from 'sharp'

const root = new URL('..', import.meta.url).pathname, src = root + 'assets/', out = root + 'web/art/'
export const view = JSON.parse(fs.readFileSync(src + 'view.json')), parts = JSON.parse(fs.readFileSync(src + 'parts.json'))
export const W = view.w, H = view.h, A = 0.004                    // light far below A is kept evenly, not logarithmically
export const half = name => { const b = fs.readFileSync(src + name + '.layer'); return new Float16Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)) }
export const quality = Number(process.env.QUALITY ?? 97)

export const squash = (v, top) => Math.log1p(Math.min(Math.max(v, 0), top) / A) / Math.log1p(top / A)
export const stretch = (c, top) => A * Math.expm1(c * Math.log1p(top / A))

// Lays tiles of w by h side by side, `cols` to a row. at(tile, channel, x, y) gives the light there.
export async function avif(name, w, h, tiles, cols, top, at) {
  const rows = Math.ceil(tiles / cols), px = Buffer.alloc(w * cols * h * rows * 3)
  for (let t = 0; t < tiles; t++) for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let c = 0; c < 3; c++)
    px[((Math.floor(t / cols) * h + y) * w * cols + (t % cols) * w + x) * 3 + c] = Math.round(squash(at(t, c, x, y), top) * 255)
  await sharp(px, { raw: { width: w * cols, height: h * rows, channels: 3 } }).avif({ quality, effort: 6, chromaSubsampling: '4:4:4' }).toFile(out + name + '.avif')
}

// Heights as 16-bit steps, each stored as its difference from the one before, high bytes first.
const LOW = -4, STEP = 1 / 8192
function heights(name, n, at) {
  const b = Buffer.alloc(n * 2); let last = 0
  for (let i = 0; i < n; i++) { const v = Math.min(65535, Math.max(0, Math.round((at(i) - LOW) / STEP))), d = (v - last) & 65535; b[i] = d >> 8; b[n + i] = d & 255; last = v }
  fs.writeFileSync(out + name + '.bin', zlib.gzipSync(b, { level: 9 }))
}

if (process.argv[1] === new URL(import.meta.url).pathname) {
  fs.rmSync(out, { recursive: true, force: true }); fs.mkdirSync(out, { recursive: true })
  const top = {}, base = view.groups.map(half), peak = a => { let m = 0; for (const v of a) if (v > m) m = v; return Math.round(m * 1000) / 1000 }
  top.layers = base.map(peak)
  await Promise.all(base.map((a, g) => avif('light' + g, W, H, 1, 1, top.layers[g], (_, c, x, y) => a[(y * 3 + c) * W + x])))
  const probes = half('probes'), PW = 256, PH = 128
  top.probes = peak(probes)
  await avif('probes', PW, PH, 40, 8, top.probes, (t, c, x, y) => probes[((t * PH + y) * 3 + c) * PW + x])
  const place = half('position')
  heights('height', W * H, i => place[(Math.floor(i / W) * 3 + 2) * W + i % W])
  for (const p of parts) {
    // Position 0 is the table itself. The others are whole pictures of the patch, with a mask of where they differ.
    const d = half(p.name), q = half(p.name + '_position'), { w, h } = p, n = p.frames - 1, G = 8, cols = p.name === 'flippers' ? 4 : 8
    const change = (k, g, c, x, y) => d[((((k + 1) * G + g) * h + y) * 3 + c) * w + x]
    const under = (g, c, x, y) => base[g][((p.y + y) * 3 + c) * W + p.x + x]
    top[p.name] = Math.max(...top.layers)
    await avif(p.name, w, h, n * G, cols, top[p.name], (t, c, x, y) => under(t % G, c, x, y) + change(Math.floor(t / G), t % G, c, x, y))
    const mask = Buffer.alloc(w * h * n)
    for (let k = 0; k < n; k++) for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let on = 0
      for (let g = 0; g < G && !on; g++) for (let c = 0; c < 3; c++) if (Math.abs(change(k, g, c, x, y)) > 0.03 * under(g, c, x, y) + 2e-4) on = 255
      mask[(k * h + y) * w + x] = on
    }
    await sharp(mask, { raw: { width: w, height: h * n, channels: 1 } }).png({ compressionLevel: 9, palette: false }).toFile(out + p.name + '_mask.png')
    heights(p.name + '_height', w * h * n, i => q[((Math.floor(i / w) + h) * 3 + 2) * w + i % w])
  }
  fs.writeFileSync(out + 'layout.json', JSON.stringify(JSON.parse(fs.readFileSync(src + 'layout.json'))))
  fs.writeFileSync(out + 'art.json', JSON.stringify({ view, parts, top, low: LOW, step: STEP, a: A }))
  let total = 0
  for (const f of fs.readdirSync(out)) { const s = fs.statSync(out + f).size; total += s; console.log(f.padEnd(26), (s / 1e3).toFixed(0) + ' kB') }
  console.log('total', (total / 1e6).toFixed(2), 'MB')
}
