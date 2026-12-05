# MASA — local screen recorder

Based on https://github.com/alyssaxuu/screenity, upstream commit
`e9abefcaa486b4d8e530a3bd12f9b6deecbf42bf` (4.8.2).
This is an independently modified build, named **MASA**.
The upstream GPLv3 license and attribution are retained.

For quick installation, see the Arabic guide in [README.md](README.md).

## Load in Chrome

1. Open `chrome://extensions` and enable **Developer mode**.
2. Disable the store version of Screenity while trying this copy, to avoid two
   recording toolbars on the same page. Keep it installed to retain its data.
3. Click **Load unpacked** and select
   the `build` folder inside your checkout. For the ready-made download, select
   the extracted `MASA` folder containing `manifest.json`.
4. Refresh the page you want to record, open MASA, and allow microphone
   access when requested. The local copy has separate settings and recordings.
5. Open the three-dot menu. **Microphone noise reduction** is enabled by default.
   **Noise filter → RNNoise (strong)** adds a local neural noise suppressor to
   browser noise reduction. Choose **Browser (standard)** to return to the
   first build's filtering. Turning off the master noise-reduction checkbox
   disables both filters.
   Changes apply when the microphone is next acquired; the switch is disabled
   while a recording is pending or running.
   **Microphone volume** defaults to **150%**; choose **100%**, **150%**, or
   **200%** before starting the next recording. After updating this build,
   click **Reload** for this extension and refresh the recording page.
   **Automatic microphone volume** is enabled by default. It gently raises
   quiet speech and reduces louder speech; turn it off for manual volume.
   Peak protection on the microphone remains active in either mode.
   **Check microphone…** opens a separate window. Click **Start microphone check**
   and speak normally to see the processed recording level, then **Stop check**.
   The check does not play or save audio. It releases the microphone on Stop,
   window close, or recording startup, including late permission responses.
6. Record the same short sentence with the option enabled and disabled, keeping
   the microphone position and input volume the same. Compare fan noise during
   speech as well as during silence.

To return to the original, disable this local copy and enable the store version.

## Changes

- Rebrand the visible application as MASA: extension name, icons, logos, page
  titles, messages, default recording names, and local help. Remove upstream
  promotion/review banners and replace help links with a local guide. Keep the
  original GPL license, third-party notices and source attribution in Help &
  about MASA. Internal storage identifiers and the build folder stay unchanged.
- Branding PNGs are rendered from native SVGs; reproduce with
  `node scripts/generate-masa-assets.cjs`.

- Explicitly request browser microphone noise suppression, enabled by default.
- Keep echo cancellation enabled and the browser's built-in automatic gain
  control disabled; automatic volume uses the local leveler described below.
- Preserve these microphone settings during generic-device fallback and local
  exact-device reconnection; do not apply filtering to shared computer audio.
- Add a persistent master checkbox and **Noise filter** selector in the recording
  popup's three-dot settings menu. RNNoise is the default filter for this build.
- Boost microphone volume to 150% by default, with persistent 100%/150%/200%
  presets. Apply the gain after browser noise reduction and only to the microphone
  bus, including reconnect and microphone mute/unmute. Shared computer audio
  keeps its original level. If louder speech distorts, choose a lower preset.
- Add an audio-thread automatic leveler after denoising and manual mic gain.
  Its upward gain is limited to 3× and freezes on near-silence, then returns
  towards unity after a pause. A per-quantum peak limiter bounds microphone
  peaks at 0.92 before mixing. These controls affect only the microphone:
  already-clipped hardware input cannot be repaired, and shared system audio
  can still overload the final mix if it is too loud.
- Add a microphone-check window with a 10 Hz post-processing level meter,
  signal/quiet/good/protected-peak feedback, device name and current settings.
  It uses the same processing chain as local screen and region recording.
  Microphone capture begins only on an explicit click and stops during a
  recording handoff or window teardown. No microphone playback is enabled.
- Run `@sapphi-red/web-noise-suppressor` **0.4.2** (RNNoise via
  `@shiguredo/rnnoise-wasm`) in a 48 kHz mono microphone AudioWorklet, before
  volume adjustment. Model/WASM assets ship with the extension and are processed
  locally. Source microphone tracks retain their device identity for reconnect.
- Wait for WASM readiness before connecting the graph, limit initialization
  waits, destroy the processor on context close, and fall back to browser
  processing with a notification on initialization or processing failure.
- The copied worklet has a small readiness/error notification modification;
  dependency licenses and provenance are bundled in `rnnoise/LICENSES.txt`.
- Label the build separately.

The browser may ignore an unsupported audio constraint. The actual improvement
depends on the microphone and noise; no claim of eliminating all fan noise is made.
RNNoise is a general speech denoiser, not a voice-identity isolation model. It can
affect speech tone and does not guarantee removing tonal hum, every background
sound, or another person's speech. Compare a short real recording in both modes.
This build uses upstream's local-only release configuration.

## Rebuild

```bash
npm ci
npm run build:release
```

Then click **Reload** for the local extension in `chrome://extensions` and refresh
the page being recorded. Keep the build folder in its current location.

## Verification

- `npm run lint`: passed.
- `npm run check:i18n`: passed.
- `git diff --check` and source hygiene: passed.
- Microphone acquisition checks: default enabled, explicit disabled, default
  input, unavailable-device fallback, exact-device reconnect, and microphone-off
  sentinel passed using simulated media devices.
- `npm run build:release`, build import check, and `npm run verify:zip`: passed.
- Real Chrome `OfflineAudioContext` rendering: 100%/150%/200% microphone levels,
  microphone mute, unchanged system-audio level, and invalid-setting fallback
  passed using generated audio (no microphone access required).
- Automatic volume tests: quiet voice raised, louder voice reduced, silent
  pauses remain silent, and output peaks stay at or below 0.92 with automatic
  volume enabled or disabled. Existing RNNoise and manual-gain checks pass.
- `node scripts/check-local-mic-ui.cjs`: the built microphone-check page passed
  with Chrome's fake audio device, including live meter delivery, explicit
  activation, Stop/pagehide cleanup, recording handoff, cancellation while
  permissions are pending, and denied-permission feedback. This test requires
  Chrome and uses generated/fake audio, not the user's microphone.
- Real Chrome RNNoise/WASM tests use synthesized speech plus seeded broadband
  noise and hum: speech stays non-silent, volume/mute and shared audio pass,
  master-off/browser mode bypass correctly, and unsupported sample rate or
  corrupt WASM falls back without silencing the microphone. The fixture measured
  about **1.3 dB** noise reduction before speech and **36.4 dB** after speech.
  This illustrates model limitations; it is not a prediction for the laptop fan
  or a measurement of speech intelligibility.
- Reproduce with `node scripts/check-local-mic-filter.cjs` after building. This
  requires Chrome, FFmpeg with the `flite` filter, and the installed dependencies.
  Set `SCREENITY_TEST_CHROME` if Chrome is installed at a different path.
- Upstream build warnings remain for `CropperRef` from `react-advanced-cropper`
  and an expression-based dynamic import. No unrelated editor changes were made.
- The user confirmed good noise reduction with the first build. RNNoise and the
  selected volume level still need a real-microphone comparison.
