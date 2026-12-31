/* AudioWorklet for live voice input: microphone audio in, 24 kHz mono PCM16 out, in chunks of 40 ms.
 * Loaded by src/features/composer/useVoiceInput.ts. Resamples from the context's rate by averaging
 * (when it is higher) or repeating samples (when it is lower). */
const OUTPUT_RATE = 24000;
const CHUNK_SAMPLES = OUTPUT_RATE * 40 / 1000;

class PcmCapture extends AudioWorkletProcessor {
  constructor() {
    super();
    this.phase = 0;
    this.sum = 0;
    this.count = 0;
    this.out = new Int16Array(CHUNK_SAMPLES);
    this.n = 0;
    this.port.onmessage = (e) => {
      if (e.data === "flush" && this.n > 0) {
        const tail = this.out.slice(0, this.n);
        this.port.postMessage(tail.buffer, [tail.buffer]);
        this.out = new Int16Array(CHUNK_SAMPLES);
        this.n = 0;
      }
    };
  }

  emit(value) {
    const v = Math.max(-1, Math.min(1, value));
    this.out[this.n++] = v < 0 ? v * 0x8000 : v * 0x7fff;
    if (this.n === this.out.length) {
      this.port.postMessage(this.out.buffer, [this.out.buffer]);
      this.out = new Int16Array(CHUNK_SAMPLES);
      this.n = 0;
    }
  }

  process(inputs) {
    const channel = inputs[0] && inputs[0][0];
    if (!channel) return true;
    for (let i = 0; i < channel.length; i++) {
      this.sum += channel[i];
      this.count++;
      // Use integer phase to keep exact frame boundaries even at 44.1 kHz.
      this.phase += OUTPUT_RATE;
      if (this.phase >= sampleRate) {
        const value = this.sum / this.count;
        this.sum = 0;
        this.count = 0;
        while (this.phase >= sampleRate) {
          this.phase -= sampleRate;
          this.emit(value);
        }
      }
    }
    return true;
  }
}

registerProcessor("pcm-capture", PcmCapture);
