export const DEFAULT_MIC_GAIN = 1.5;
export const MIC_GAIN_OPTIONS = [1, 1.5, 2];

export const resolveMicGain = (value) => {
  const gain = Number(value);
  return MIC_GAIN_OPTIONS.includes(gain) ? gain : DEFAULT_MIC_GAIN;
};

// Boost only the microphone, after the browser's noise suppression.
export const createMicInputGain = (context, level) => {
  const node = context.createGain();
  node.gain.value = resolveMicGain(level);
  return node;
};
