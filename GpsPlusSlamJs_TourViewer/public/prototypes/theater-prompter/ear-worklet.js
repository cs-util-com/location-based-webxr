// Runs beside the page: hands on the microphone's sound in pieces of 20 ms,
// each with its loudness. Low rumble (a hand on the phone, steps) is taken out
// of the loudness, not out of the sound.
/* global AudioWorkletProcessor, currentTime, registerProcessor, sampleRate */
const RUMBLE_HZ = 120;

registerProcessor(
  "ear",
  class extends AudioWorkletProcessor {
    constructor() {
      super();
      this.size = Math.round(sampleRate * 0.02);
      this.keep = Math.exp((-2 * Math.PI * RUMBLE_HZ) / sampleRate);
      this.last = 0;
      this.high = 0;
      this.begin();
    }
    begin() {
      this.sound = new Int16Array(this.size);
      this.n = 0;
      this.power = 0;
    }
    process([[channel]]) {
      if (!channel) return true;
      channel.forEach((v, i) => {
        this.high = this.keep * (this.high + v - this.last);
        this.last = v;
        this.power += this.high ** 2;
        this.sound[this.n++] = Math.max(-1, Math.min(1, v)) * 32767;
        if (this.n < this.size) return;
        const db = 10 * Math.log10(this.power / this.size + 1e-9);
        this.port.postMessage({ endS: currentTime + (i + 1) / sampleRate, db, sound: this.sound }, [this.sound.buffer]);
        this.begin();
      });
      return true;
    }
  },
);
