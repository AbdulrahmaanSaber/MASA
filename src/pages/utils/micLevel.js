const registrations = new WeakMap();

// Keep a stable output node so a worklet error can bypass the processor without
// disconnecting the recording bus. Manual gain and mute remain upstream.
export async function createMicLevelStage(
  context,
  source,
  settings,
  level,
  onLevel
) {
  const output = context.createGain();
  let node;
  let bypassed = false;
  const fallback = () => {
    if (bypassed || context.state === "closed") return;
    bypassed = true;
    try {
      if (node) source.disconnect(node);
    } catch {}
    try {
      node?.disconnect();
      node?.port.close();
    } catch {}
    source.connect(output);
    onLevel?.({ unavailable: true });
    try {
      chrome.runtime
        .sendMessage({
          type: "show-toast",
          message: chrome.i18n.getMessage("micAutoLevelFallback"),
        })
        .catch(() => {});
    } catch {}
  };
  try {
    if (!context.audioWorklet) throw new Error("AudioWorklet unavailable");
    if (!registrations.has(context))
      registrations.set(
        context,
        context.audioWorklet.addModule(
          chrome.runtime.getURL("micLevelWorklet.js")
        )
      );
    let timer;
    try {
      await Promise.race([
        registrations.get(context),
        new Promise((_, reject) => {
          timer = setTimeout(
            () => reject(new Error("Volume processor loading timed out")),
            3000
          );
        }),
      ]);
    } finally {
      clearTimeout(timer);
    }
    if (context.state === "closed") throw new Error("AudioContext closed");
    node = new AudioWorkletNode(context, "screenity-mic-level", {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      outputChannelCount: [1],
      processorOptions: {
        enabled: settings.micAutoLevel !== false,
        targetRms: 0.08 * level,
        meter: typeof onLevel === "function",
      },
    });
    if (onLevel) node.port.onmessage = (event) => onLevel(event.data);
    node.addEventListener("processorerror", fallback);
    source.connect(node).connect(output);
    context.addEventListener("statechange", () => {
      if (context.state === "closed") {
        try {
          node.port.close();
        } catch {}
      }
    });
  } catch (error) {
    console.warn("[Screenity] Automatic microphone volume unavailable", error);
    fallback();
  }
  return output;
}
