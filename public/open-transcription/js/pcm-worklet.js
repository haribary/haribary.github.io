/* Mic tap: while recording, posts 20 ms blocks of mono s16le PCM at the device rate, plus their RMS.
   The server resamples to 16 kHz, so the browser never resamples per block. */
class PcmTap extends AudioWorkletProcessor {
  constructor() {
    super();
    this.on = false;
    this.size = Math.round(sampleRate * 0.02);
    this.buf = new Int16Array(this.size);
    this.n = 0;
    this.sq = 0;
    this.port.onmessage = (e) => {
      if (!e.data.on && this.on) this.flush();
      this.on = e.data.on;
    };
  }

  flush() {
    if (!this.n) return;
    const pcm = this.buf.slice(0, this.n);
    this.port.postMessage({ pcm: pcm.buffer, rms: Math.sqrt(this.sq / this.n) }, [pcm.buffer]);
    this.n = 0;
    this.sq = 0;
  }

  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (!this.on || !ch) return true;
    for (let i = 0; i < ch.length; i += 1) {
      const v = Math.max(-1, Math.min(1, ch[i]));
      this.buf[this.n] = v < 0 ? v * 0x8000 : v * 0x7fff;
      this.sq += v * v;
      this.n += 1;
      if (this.n === this.size) this.flush();
    }
    return true;
  }
}

registerProcessor('pcm-tap', PcmTap);
