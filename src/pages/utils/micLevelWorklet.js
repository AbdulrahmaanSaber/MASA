/* global AudioWorkletProcessor, registerProcessor, sampleRate */
// Runs on the audio thread, including when the recorder tab is in the background.
class MicLevelProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const settings = options.processorOptions || {};
    this.enabled = settings.enabled !== false;
    this.targetRms = settings.targetRms || 0.12;
    this.meter = settings.meter === true;
    this.gain = 1;
    this.envelope = 0;
    this.limiter = 1;
    this.quietFrames = 0;
    this.meterFrames = 0;
    this.meterSum = 0;
    this.meterPeak = 0;
    this.limited = false;
  }

  process(inputs, outputs) {
    const source = inputs[0]?.[0];
    const dest = outputs[0]?.[0];
    if (!dest) return true;
    const size = dest.length;
    let sum = 0;
    let peak = 0;
    for (let i = 0; i < size; i += 1) {
      const value = source?.[i] || 0;
      sum += value * value;
      peak = Math.max(peak, Math.abs(value));
    }
    const rms = Math.sqrt(sum / size);
    const envelopeTime = rms > this.envelope ? 0.04 : 0.2;
    const envelopeAlpha = Math.exp(-size / (sampleRate * envelopeTime));
    this.envelope = envelopeAlpha * this.envelope + (1 - envelopeAlpha) * rms;

    // Freeze upward gain on near-silence; ease back to unity after a pause.
    // This avoids learning fan noise as a quiet speaker and turning it up.
    this.quietFrames = rms < 0.004 ? this.quietFrames + size : 0;
    let desired = this.gain;
    if (!this.enabled || this.quietFrames > sampleRate * 0.4) desired = 1;
    else if (rms >= 0.004 && this.envelope > 0.004) {
      desired = Math.max(0.35, Math.min(3, this.targetRms / this.envelope));
    }
    const gainTime = desired < this.gain ? 0.025 : 0.7;
    const gainAlpha = Math.exp(-size / (sampleRate * gainTime));
    const previousGain = this.gain;
    this.gain = this.enabled
      ? gainAlpha * this.gain + (1 - gainAlpha) * desired
      : 1;

    // Anticipate this render quantum's peak before writing its output.
    const required = Math.min(
      1,
      0.92 / Math.max(1e-9, peak * Math.max(previousGain, this.gain))
    );
    if (required < this.limiter) this.limiter = required;
    else
      this.limiter = Math.min(
        required,
        this.limiter + size / (sampleRate * 0.08)
      );
    for (let i = 0; i < size; i += 1) {
      const interpolatedGain =
        previousGain + (this.gain - previousGain) * ((i + 1) / size);
      const value = (source?.[i] || 0) * interpolatedGain * this.limiter;
      dest[i] = value;
      if (this.meter) {
        this.meterSum += value * value;
        this.meterPeak = Math.max(this.meterPeak, Math.abs(value));
      }
    }
    if (this.meter) {
      this.meterFrames += size;
      this.limited ||= this.limiter < 0.98;
      if (this.meterFrames >= sampleRate / 10) {
        const level = Math.sqrt(this.meterSum / this.meterFrames);
        this.port.postMessage({
          rms: level,
          db: level > 0 ? 20 * Math.log10(level) : -100,
          peak: this.meterPeak,
          gainDb: 20 * Math.log10(this.gain),
          limited: this.limited,
        });
        this.meterFrames = 0;
        this.meterSum = 0;
        this.meterPeak = 0;
        this.limited = false;
      }
    }
    return true;
  }
}

registerProcessor("screenity-mic-level", MicLevelProcessor);
