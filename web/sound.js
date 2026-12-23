// Plays the game's sounds, mixed as native/sound.m does on the Mac.

/** Browsers only allow sound after a key or a click, so call this from one. `samples(id)` returns 48 kHz stereo floats, or null past the last sound. */
export function openSound(samples) {
  const ctx = new AudioContext({ latencyHint: 'interactive' })
  const volume = ctx.createGain(), soft = ctx.createWaveShaper()
  // tanh keeps loud moments from crackling. The curve covers -4 to 4.
  soft.curve = Float32Array.from({ length: 4097 }, (_, i) => Math.tanh((i / 2048 - 1) * 4))
  volume.connect(soft).connect(ctx.destination)
  const clips = []
  for (let x; (x = samples(clips.length)); ) {
    const b = ctx.createBuffer(2, x.length / 2, 48000)
    for (const side of [0, 1]) { const d = b.getChannelData(side); for (let i = 0; i < d.length; i++) d[i] = x[i * 2 + side] }
    clips.push(b)
  }
  const source = (id, rate) => {
    const s = ctx.createBufferSource()
    s.buffer = clips[id]
    s.playbackRate.value = rate
    return s
  }
  const roll = source(0, 1), rolling = ctx.createGain()
  roll.loop = true
  rolling.gain.value = 0
  roll.connect(rolling).connect(volume)
  roll.start()
  return {
    wake() { if (ctx.state !== 'running') ctx.resume() },
    sleep() { ctx.suspend() },
    play(id, gain, pan, rate) {
      if (ctx.state !== 'running') return
      const s = source(id, rate), split = ctx.createChannelSplitter(2), join = ctx.createChannelMerger(2)
      s.connect(split)
      for (const side of [0, 1]) {
        const g = ctx.createGain()
        g.gain.value = gain * Math.min(1, side ? 1 + pan : 1 - pan)
        split.connect(g, side).connect(join, 0, side)
      }
      join.connect(volume)
      s.onended = () => join.disconnect()
      s.start()
    },
    set(gain, rate, loud) {
      const now = ctx.currentTime
      rolling.gain.setTargetAtTime(gain, now, 0.026)
      roll.playbackRate.setTargetAtTime(rate, now, 0.01)
      volume.gain.setTargetAtTime(loud / 4, now, 0.01)
    },
  }
}
