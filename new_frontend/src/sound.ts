import { readLocal, writeLocal } from './storage'

export class Sound {
  private track = new Audio()
  private context?: AudioContext
  private stepAt = -1
  private doorAt = -1
  enabled = readLocal('studio-sound') !== 'off'
  constructor() {
    this.track.preload = 'none'
    this.track.src = '/music.mp3'
    this.track.loop = true
    this.track.volume = 0.32
  }
  start = () => {
    if (!this.enabled || document.hidden) return
    if (this.track.paused) void this.track.play().catch(() => {})
    if (!window.AudioContext) return
    this.context ??= new AudioContext()
    if (this.context.state === 'suspended') void this.context.resume()
  }
  toggle() {
    this.enabled = !this.enabled
    writeLocal('studio-sound', this.enabled ? 'on' : 'off')
    if (this.enabled) this.start()
    else this.track.pause()
  }
  visibility = () => {
    if (document.hidden) this.track.pause()
    else this.start()
  }
  tap(kind: 'door' | 'step' | 'paper') {
    const c = this.context
    if (!this.enabled || !c || c.state !== 'running') return
    if (kind === 'door') {
      if (c.currentTime - this.doorAt < 0.28) return
      this.doorAt = c.currentTime
    }
    if (kind === 'step') {
      if (c.currentTime - this.stepAt < 0.135) return
      this.stepAt = c.currentTime
    }
    const length = kind === 'step' ? 0.065 : 0.17
    const buffer = c.createBuffer(1, Math.ceil(c.sampleRate * length), c.sampleRate)
    const wave = buffer.getChannelData(0)
    for (let i = 0; i < wave.length; i++) wave[i] = (Math.random() - 0.5) * Math.exp((-i * 6) / wave.length)
    const source = c.createBufferSource(),
      filter = c.createBiquadFilter(),
      gain = c.createGain()
    source.buffer = buffer
    filter.type = 'lowpass'
    filter.frequency.value = (kind === 'step' ? 460 : kind === 'door' ? 300 : 2800) * (1 + Math.random() * 0.25)
    filter.Q.value = kind === 'door' ? 8 : 1
    gain.gain.value = kind === 'paper' ? 0.14 : 0.27
    source.connect(filter).connect(gain).connect(c.destination)
    source.start()
  }
  destroy() {
    this.track.pause()
    void this.context?.close()
  }
}
