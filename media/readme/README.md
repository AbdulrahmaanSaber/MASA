# MASA README artwork

The images use MASA's existing mark and palette. Their backgrounds are part of
the image, so they work on both light and dark GitHub themes.

- `hero.png`: illustrative recording scene, explicitly labelled as an illustration.
- `audio.png`: MASA's microphone additions and a screenshot of the real MicCheck UI.
- `microphone-check.png`: the original, full-size UI screenshot.
- `install.png`: the three main steps for installing the ready ZIP.
- `design.html`: editable HTML/CSS source for the three artwork panels.

Regenerate from the repository root, after installing dependencies and building:

```bash
npm ci
npm run build:release
node scripts/generate-readme-visuals.cjs
```

Requirements: Chrome and FFmpeg with the `flite` speech filter. Set
`SCREENITY_TEST_CHROME` to change the Chrome executable. Cairo is used when
installed; Arial is the fallback. Fonts are not bundled in this directory.

The script serves the files on an ephemeral loopback port, generates synthetic
speech locally, and feeds that WAV into Chrome's fake audio capture device.
The UI's real RNNoise and level processing update the meter. The script waits
for a good speech level before taking the screenshot; it does not replace
status text or meter readings. It never opens the physical microphone or
uploads recordings. Values can vary between runs and are not a microphone
quality benchmark or a guarantee of noise removal.

Artwork and its sources follow the repository's GPLv3 license. The underlying
Screenity project and RNNoise component retain their existing notices.
