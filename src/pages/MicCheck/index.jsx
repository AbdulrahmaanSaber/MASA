import React, { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { startAudioStream } from "../utils/startAudioStream";
import { createMicProcessingChain } from "../utils/micFilter";
import { resolveMicGain } from "../utils/micGain";
import { resolveMicFilter } from "../utils/micFilterSettings";
import "./style.css";

const t = (key) => chrome.i18n.getMessage(key);

function MicCheck() {
  const [status, setStatus] = useState("idle");
  const [error, setError] = useState("");
  const [level, setLevel] = useState(null);
  const [device, setDevice] = useState("");
  const [settings, setSettings] = useState({});
  const [busy, setBusy] = useState(false);
  const session = useRef({ generation: 0, stream: null, context: null });

  const cleanup = () => {
    session.current.generation += 1;
    session.current.stream?.getTracks().forEach((track) => track.stop());
    session.current.stream = null;
    session.current.context?.close().catch(() => {});
    session.current.context = null;
  };
  const stop = () => {
    cleanup();
    setLevel(null);
    setStatus("idle");
  };

  useEffect(() => {
    let mounted = true;
    const reconcile = async () => {
      const state = await chrome.storage.local.get([
        "recording",
        "pendingRecording",
      ]);
      if (mounted) setBusy(Boolean(state.recording || state.pendingRecording));
    };
    const onChange = (changes, area) => {
      if (area !== "local") return;
      if (changes.recording?.newValue || changes.pendingRecording?.newValue)
        stop();
      if (changes.recording || changes.pendingRecording) reconcile();
    };
    reconcile();
    chrome.storage.onChanged.addListener(onChange);
    window.addEventListener("pagehide", cleanup);
    return () => {
      mounted = false;
      chrome.storage.onChanged.removeListener(onChange);
      window.removeEventListener("pagehide", cleanup);
      cleanup();
    };
  }, []);

  const start = async () => {
    cleanup();
    const generation = session.current.generation;
    const stale = () => generation !== session.current.generation;
    setStatus("starting");
    setError("");
    setLevel(null);
    try {
      const stored = await chrome.storage.local.get([
        "recording",
        "pendingRecording",
        "defaultAudioInput",
        "micGain",
        "micAutoLevel",
        "micNoiseSuppression",
        "micFilter",
      ]);
      if (stale()) return;
      if (stored.recording || stored.pendingRecording) {
        setBusy(true);
        setStatus("idle");
        return;
      }
      if (stored.defaultAudioInput === "none")
        throw new Error(t("micCheckChooseDevice"));
      setSettings(stored);
      const stream = await startAudioStream(
        stored.defaultAudioInput || "default"
      );
      if (stale()) {
        stream?.getTracks().forEach((track) => track.stop());
        return;
      }
      if (!stream) throw new Error(t("micCheckPermissionError"));
      session.current.stream = stream;
      setDevice(
        stream.getAudioTracks()[0]?.label || t("micCheckDefaultDevice")
      );
      const context = new AudioContext({ sampleRate: 48000 });
      session.current.context = context;
      await context.resume();
      const chain = await createMicProcessingChain(
        context,
        resolveMicGain(stored.micGain),
        stored,
        (value) => {
          if (!stale()) setLevel(value);
        }
      );
      if (stale()) return;
      // Render into a stream to exercise the recording graph, without playing
      // microphone audio through the speakers or saving a recording.
      const destination = context.createMediaStreamDestination();
      chain.processedOutput.connect(destination);
      context.createMediaStreamSource(stream).connect(chain.input);
      stream.getAudioTracks()[0].addEventListener("ended", () => {
        if (!stale()) {
          stop();
          setError(t("micCheckDisconnected"));
        }
      });
      setStatus("listening");
    } catch (exception) {
      if (!stale()) {
        cleanup();
        setStatus("idle");
        setError(exception.message || t("micCheckPermissionError"));
      }
    }
  };

  const db = Number.isFinite(level?.db)
    ? Math.max(-60, Math.min(0, level.db))
    : -60;
  const category = level?.unavailable
    ? "unavailable"
    : level?.limited
    ? "limited"
    : db < -55
    ? "silent"
    : db < -35
    ? "quiet"
    : "good";
  const label = t(
    {
      unavailable: "micCheckMeterUnavailable",
      limited: "micCheckLimited",
      silent: "micCheckNoSignal",
      quiet: "micCheckQuiet",
      good: "micCheckGood",
    }[category]
  );
  return (
    <main>
      <div className="brand">MASA · {t("micCheckTitle")}</div>
      <h1>{t("micCheckHeading")}</h1>
      <p>{t("micCheckDescription")}</p>
      <section aria-label={t("micCheckTitle")}>
        <div className="meter-heading">
          <strong>{t("micCheckRecordingLevel")}</strong>
          <span>
            {status === "listening" && level && !level.unavailable
              ? `${Math.round(db)} dBFS`
              : "—"}
          </span>
        </div>
        <div
          className="meter"
          role="meter"
          aria-label={t("micCheckRecordingLevel")}
          aria-valuemin={-60}
          aria-valuemax={0}
          aria-valuenow={Math.round(db)}
        >
          <div
            className="meter-fill"
            style={{
              width: `${((db + 60) / 60) * 100}%`,
              background: level?.limited
                ? "#e7ad36"
                : db > -6
                ? "#e96868"
                : db < -35
                ? "#e7ad36"
                : "#32a875",
            }}
          />
        </div>
        <div className="meter-scale">
          <span>{t("micCheckQuietShort")}</span>
          <span>{t("micCheckGoodShort")}</span>
          <span>{t("micCheckLoudShort")}</span>
        </div>
        <div className={`status ${category}`} role="status">
          {status === "starting"
            ? t("micCheckStarting")
            : status === "listening"
            ? label
            : t("micCheckReady")}
        </div>
        {device && <div className="device">{device}</div>}
        {status === "listening" && (
          <div className="settings">
            <span>
              {t("micGainLabel")}:{" "}
              {Math.round(resolveMicGain(settings.micGain) * 100)}%
            </span>
            <span>
              {t("micAutoLevelLabel")}:{" "}
              {t(
                settings.micAutoLevel !== false ? "micCheckOn" : "micCheckOff"
              )}
            </span>
            <span>
              {t("micFilterLabel")}:{" "}
              {settings.micNoiseSuppression === false
                ? t("micCheckOff")
                : resolveMicFilter(settings.micFilter) === "rnnoise"
                ? "RNNoise"
                : t("micFilterBrowser")}
            </span>
          </div>
        )}
        {busy && <p className="notice">{t("micCheckRecordingBusy")}</p>}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <button onClick={status === "idle" ? start : stop} disabled={busy}>
          {t(status === "idle" ? "micCheckStart" : "micCheckStop")}
        </button>
      </section>
      <p className="hint">{t("micCheckHint")}</p>
    </main>
  );
}

createRoot(document.getElementById("app-container")).render(<MicCheck />);
