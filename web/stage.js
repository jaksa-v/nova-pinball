// Draws the table: loads the art onto the graphics chip and runs table.frag for each frame.
const CORNER = '#version 300 es\nlayout(location = 0) in vec2 at;\nvoid main() { gl_Position = vec4(at, 0, 1); }'
const RAW = { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }

function program(gl, source) {
  const p = gl.createProgram()
  for (const [kind, text] of [[gl.VERTEX_SHADER, CORNER], [gl.FRAGMENT_SHADER, source]]) {
    const s = gl.createShader(kind)
    gl.shaderSource(s, text)
    gl.compileShader(s)
    gl.attachShader(p, s)
  }
  gl.linkProgram(p)
  return p
}

function linked(gl, p) {
  if (gl.getProgramParameter(p, gl.LINK_STATUS)) return p
  throw Error(gl.getAttachedShaders(p).map(s => gl.getShaderInfoLog(s)).join('\n') || gl.getProgramInfoLog(p) || 'The shader did not start')
}

// Undoes pack.mjs's `heights`: 16-bit differences, high bytes first. Returns high and low bytes in pairs.
async function heights(file) {
  const b = new Uint8Array(await new Response(new Blob([file]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer())
  const n = b.length / 2, out = new Uint8Array(b.length)
  for (let i = 0, v = 0; i < n; i++) {
    v = v + (b[i] << 8 | b[n + i]) & 65535
    out[i * 2] = v >> 8
    out[i * 2 + 1] = v & 255
  }
  return out
}

/** `load(name)` returns an art file as an ArrayBuffer. */
export async function openStage(canvas, art, load) {
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, powerPreference: 'high-performance' })
  if (!gl) return null
  const { view, parts, top, a } = art, W = view.w, H = view.h, scale = v => Math.log1p(v / a)
  canvas.width = W
  canvas.height = H
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1)
  gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE)
  const source = new TextDecoder().decode(await load('../table.frag'))
  // Both start compiling now, while the art is still loading.
  const main = program(gl, source), near = program(gl, source.replace('\n', '\n#define NEAR\n'))
  const picture = async name => createImageBitmap(new Blob([await load(name)], { type: name.endsWith('png') ? 'image/png' : 'image/avif' }), RAW)

  let units = 0
  const units_of = {}
  // Puts a texture on its own unit for good, and leaves it bound for filling.
  function texture(name, kind, filter = gl.NEAREST) {
    units_of[name] = units
    gl.activeTexture(gl.TEXTURE0 + units++)
    const t = gl.createTexture()
    gl.bindTexture(kind, t)
    gl.texParameteri(kind, gl.TEXTURE_MIN_FILTER, filter)
    gl.texParameteri(kind, gl.TEXTURE_MAG_FILTER, filter)
    gl.texParameteri(kind, gl.TEXTURE_WRAP_S, filter === gl.LINEAR ? gl.REPEAT : gl.CLAMP_TO_EDGE)
    gl.texParameteri(kind, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    return t
  }
  async function flat(name, file, inner, format) {
    const image = await picture(file)
    texture(name, gl.TEXTURE_2D)
    gl.texImage2D(gl.TEXTURE_2D, 0, inner, format, gl.UNSIGNED_BYTE, image)
    image.close()
  }
  async function height(name, file, w, h) {
    const data = await heights(await load(file))
    texture(name, gl.TEXTURE_2D)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG8, w, h, 0, gl.RG, gl.UNSIGNED_BYTE, data)
  }

  const jobs = parts.flatMap((p, i) => {
    const name = ['flip', 'pull'][i]
    return [flat(name, p.name + '.avif', gl.RGB8, gl.RGB), flat(name + '_mask', p.name + '_mask.png', gl.R8, gl.RED), height(name + '_height', p.name + '_height.bin', p.w, p.h * (p.frames - 1))]
  })
  jobs.push(height('height', 'height.bin', W, H))
  jobs.push((async () => {
    const layers = await Promise.all(view.groups.map((_, g) => picture(`light${g}.avif`)))
    texture('layers', gl.TEXTURE_2D_ARRAY, gl.LINEAR)
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, gl.RGB8, W, H, layers.length)
    layers.forEach((image, g) => { gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, g, W, H, 1, gl.RGB, gl.UNSIGNED_BYTE, image); image.close() })
  })())
  jobs.push((async () => {
    // The sheet is cut up on the graphics chip, because Firefox gets cropped bitmaps wrong.
    const sheet = await picture('probes.avif'), w = 256, h = 128
    const whole = texture('sheet', gl.TEXTURE_2D), from = gl.createFramebuffer()
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB8, gl.RGB, gl.UNSIGNED_BYTE, sheet)
    sheet.close()
    texture('probes', gl.TEXTURE_2D_ARRAY, gl.LINEAR)
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, gl.RGB8, w, h, 40)
    gl.bindFramebuffer(gl.FRAMEBUFFER, from)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, whole, 0)
    for (let i = 0; i < 40; i++) gl.copyTexSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, i, i % 8 * w, (i >> 3) * h, w, h)
    gl.deleteFramebuffer(from)
    gl.deleteTexture(whole)
  })())
  await Promise.all(jobs)

  const target = gl.createFramebuffer()
  gl.bindFramebuffer(gl.FRAMEBUFFER, target)
  const spots = ['near_a', 'near_b'].map((name, i) => {
    const t = texture(name, gl.TEXTURE_2D)
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8UI, W, H)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, t, 0)
    return gl.COLOR_ATTACHMENT0 + i
  })
  gl.drawBuffers(spots)
  gl.bindVertexArray(gl.createVertexArray())
  // One triangle big enough to cover the canvas.
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
  gl.enableVertexAttribArray(0)
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
  gl.viewport(0, 0, W, H)

  // Points a program at the textures, and returns where its frame goes.
  function ready(p) {
    gl.useProgram(linked(gl, p))
    const at = name => gl.getUniformLocation(p, name)
    for (const name in units_of) gl.uniform1i(at(name), units_of[name])
    gl.uniform2f(at('DEPTH'), art.low, art.step * 65535)
    gl.uniform1f(at('BASE'), a)
    gl.uniform1fv(at('TOP'), top.layers.map(scale))
    gl.uniform1f(at('PROBE_TOP'), scale(top.probes))
    gl.uniform1f(at('PART_TOP'), scale(top[parts[0].name]))
    return { frame: at('F'), rays: at('RAYS'), scale: at('SCALE') }
  }

  let slots
  return {
    gl,
    /** Draws a frame. `rays` squared is how many rays each pixel of the ball gets, and `size` shrinks the picture. */
    draw(frame, rays = 4, size = 1) {
      if (!slots) {
        const first = ready(near)
        gl.uniform4fv(first.frame, frame)
        gl.drawArrays(gl.TRIANGLES, 0, 3)
        gl.bindFramebuffer(gl.FRAMEBUFFER, null)
        slots = ready(main)
      }
      const w = Math.round(W * size), h = Math.round(H * size)
      if (canvas.width !== w) {
        canvas.width = w
        canvas.height = h
        gl.viewport(0, 0, w, h)
      }
      gl.uniform4fv(slots.frame, frame)
      gl.uniform1i(slots.rays, rays)
      gl.uniform1f(slots.scale, w / W)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
    },
  }
}
