// AudioContext provides mono 24 kHz audio. Send 100 ms PCM16 chunks without
// playing microphone input back through the output channel.
class PrismVoiceCapture extends AudioWorkletProcessor {
  constructor() {
    super();
    this.resetBuffer();
  }

  resetBuffer() {
    this.buffer = new ArrayBuffer(2400 * 2);
    this.samples = new DataView(this.buffer);
    this.offset = 0;
  }

  process(inputs) {
    const channel = inputs[0]?.[0];
    if (!channel) return true;
    for (const value of channel) {
      const sample = Math.max(-1, Math.min(1, value));
      this.samples.setInt16(
        this.offset * 2,
        Math.round(sample < 0 ? sample * 32768 : sample * 32767),
        true,
      );
      if (++this.offset === 2400) {
        this.port.postMessage(this.buffer, [this.buffer]);
        this.resetBuffer();
      }
    }
    return true;
  }
}

registerProcessor("prism-voice-capture", PrismVoiceCapture);
