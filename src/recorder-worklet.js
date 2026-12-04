// Persist PCM blocks so independently captured parts can share a single WAV.
class DictaphoneProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.samples = new DataView(new ArrayBuffer(Math.round(sampleRate / 2) * 2));
    this.used = 0;
    this.stopped = false;
    this.port.onmessage = () => {
      this.stopped = true;
      this.flush();
      this.port.postMessage({ stopped: true });
    };
  }

  flush() {
    if (!this.used) return;
    const pcm = this.samples.buffer.slice(0, this.used);
    this.port.postMessage({ pcm }, [pcm]);
    this.used = 0;
  }

  process(inputs) {
    if (this.stopped) return false;
    const channel = inputs[0]?.[0];
    if (!channel) return true;
    for (const sample of channel) {
      const value = Math.max(-1, Math.min(1, sample));
      this.samples.setInt16(this.used, value * (value < 0 ? 32768 : 32767), true);
      this.used += 2;
      if (this.used === this.samples.byteLength) this.flush();
    }
    return true;
  }
}

registerProcessor('thesis-dictaphone', DictaphoneProcessor);
