import {
  RnnoiseWorkletNode,
  loadRnnoise,
} from "@sapphi-red/web-noise-suppressor";
import { createMicInputGain } from "./micGain";
import { resolveMicFilter } from "./micFilterSettings";
import { createMicLevelStage } from "./micLevel";

let binaryPromise;
const registrations = new WeakMap();

const report = (mode, reason = null) => {
  try {
    chrome.storage.local
      .set({ lastMicFilterStatus: { mode, reason, at: Date.now() } })
      .catch(() => {});
  } catch {}
};

const notifyFallback = () => {
  try {
    chrome.runtime
      .sendMessage({
        type: "show-toast",
        message: chrome.i18n.getMessage("micFilterFallback"),
      })
      .catch(() => {});
  } catch {}
};

const getBinary = () => {
  if (!binaryPromise) {
    binaryPromise = loadRnnoise({
      url: chrome.runtime.getURL("rnnoise/rnnoise.wasm"),
      simdUrl: chrome.runtime.getURL("rnnoise/rnnoise_simd.wasm"),
    }).catch((error) => {
      binaryPromise = null;
      throw error;
    });
  }
  return binaryPromise;
};

const register = (context) => {
  if (!registrations.has(context)) {
    registrations.set(
      context,
      context.audioWorklet.addModule(
        chrome.runtime.getURL("rnnoise/workletProcessor.js")
      )
    );
  }
  return registrations.get(context);
};

const waitForReady = (node) =>
  new Promise((resolve, reject) => {
    const cleanup = () => {
      clearTimeout(timer);
      node.port.removeEventListener("message", onMessage);
      node.removeEventListener("processorerror", onError);
    };
    const onError = () => {
      cleanup();
      reject(new Error("RNNoise processor failed"));
    };
    const onMessage = (event) => {
      if (event.data?.type === "ready") {
        cleanup();
        resolve();
      }
      if (event.data?.type === "init-error") onError();
    };
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error("RNNoise initialization timed out"));
    }, 5000);
    node.port.addEventListener("message", onMessage);
    node.addEventListener("processorerror", onError);
    node.port.start();
  });

// One chain per recording AudioContext. Reconnects and mid-take mic activation
// feed the same input, preserving filter state, volume and mute controls.
export async function createMicProcessingChain(
  context,
  level,
  settings = {},
  onLevel = null
) {
  const input = context.createGain();
  const output = createMicInputGain(context, level);
  const processedOutput = await createMicLevelStage(
    context,
    output,
    settings,
    output.gain.value,
    onLevel
  );
  input.channelCount = 1;
  input.channelCountMode = "explicit";
  let node = null;
  let bypassed = false;
  const destroy = () => {
    if (!node) return;
    try {
      node.disconnect();
      node.destroy();
      node.port.close();
    } catch {}
    node = null;
  };
  const bypass = (reason, notify = false) => {
    if (bypassed || context.state === "closed") return;
    bypassed = true;
    input.disconnect();
    destroy();
    input.connect(output);
    report(settings.micNoiseSuppression === false ? "off" : "browser", reason);
    if (notify) notifyFallback();
  };
  context.addEventListener("statechange", () => {
    if (context.state === "closed") destroy();
  });

  if (
    settings.micNoiseSuppression === false ||
    resolveMicFilter(settings.micFilter) === "browser"
  ) {
    bypass(null);
    return { input, output, processedOutput };
  }
  try {
    if (context.sampleRate !== 48000)
      throw new Error("RNNoise requires 48000 Hz");
    if (!context.audioWorklet) throw new Error("AudioWorklet unavailable");
    // Bound asset loading too: a filter must never leave recording pending.
    let timer;
    let binary;
    try {
      [binary] = await Promise.race([
        Promise.all([getBinary(), register(context)]),
        new Promise((_, reject) => {
          timer = setTimeout(
            () => reject(new Error("RNNoise asset loading timed out")),
            5000
          );
        }),
      ]);
    } finally {
      clearTimeout(timer);
    }
    if (context.state === "closed")
      throw new Error("AudioContext closed while loading RNNoise");
    node = new RnnoiseWorkletNode(context, {
      maxChannels: 1,
      wasmBinary: binary,
    });
    await waitForReady(node);
    node.addEventListener("processorerror", () =>
      bypass("RNNoise processor failed", true)
    );
    input.connect(node).connect(output);
    report("rnnoise");
  } catch (error) {
    console.warn(
      "[Screenity] RNNoise unavailable; keeping browser noise reduction",
      error
    );
    bypass(String(error?.message || error), true);
  }
  return { input, output, processedOutput };
}
