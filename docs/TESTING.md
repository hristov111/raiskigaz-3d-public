# Testing

All tools run against a built preview:

    npx astro build
    npx astro preview --host 127.0.0.1 --port 4322 &

| Tool | Command | What it checks |
|---|---|---|
| Page matrix | `PREVIEW_URL=http://127.0.0.1:4322/ npx playwright test --project=chromium` | 45 tests: 21 viewports, 4 landscape sizes, axe WCAG AA, keyboard, tap targets, no-JS, reduced motion, content rules |
| Animation audit | `pnpm test:anim` | Every animation on 19 screen setups: position, clipping, overlap, overflow, layout shift, that it runs (or is still under reduced motion), frame pacing |
| Weight on slow connections | `pnpm test:weight` | Loads the page on emulated slow 4G and 3G, phone and laptop: time to first paint, time until the 3D bottle is on screen, and what the first screen downloads, by kind. Writes `tests/artifacts/weight.json` |
| Speed profile | `pnpm test:perf` | Loading on a slowed CPU (how long the page is frozen, long tasks, slow frames in the first seconds), then every stretch of the page at rest and while scrolling: frame rate, slowest frame, milliseconds of script, style and layout per frame, WebGL draw calls. Five device setups; `ONLY=phone,laptop` limits them |
| Phone address bar | `pnpm test:phone` | Five phone sizes, in the worst browser there is: screen units that follow the address bar, and no scroll anchoring. The bar folds in every chapter and neither page nor text may move; the chapters are flicked through on a slowed processor and the text must keep its place on the page in every frame; then the phone is turned, and the page is opened with the bar folded |
| Brave | `pnpm test:brave` | The page matrix in the installed Brave (`BROWSERS=brave,firefox,webkit` adds projects; Firefox and WebKit there need the test runner's own builds). The audit and the profiler run in Brave with `CHROMIUM_PATH=/usr/bin/brave-browser` |
| Firefox | `pnpm test:firefox` | The installed Firefox through geckodriver, three window sizes: starts, draws in 3D, features present, chapters readable, running text moves, no stall on a fast scroll, no script error. Pictures in `tests/artifacts/firefox/` |
| First-screen shots | `PREVIEW_URL=http://127.0.0.1:4322/ node tests/hero-shots.mjs` | The first screen at 6 sizes: mid-intro, settled, 40% and 80% scrolled out, plus no-WebGL and reduced-motion captures, into `tests/artifacts/hero/`. `SEQ=1` captures the intro as 14 frames |
| Screenshots | `pnpm test:shots` | Every scene at 13 sizes into `tests/artifacts/shots/` for looking at. `ONLY=375x812,1440x900` limits the sizes |

Notes:

- The audit and the screenshots start Chrome with the real GPU (`--use-gl=angle --use-angle=gl-egl`). Set
  `GL_ARGS=""` to use software WebGL; frame pacing is then reported as not applicable for 3D screens.
- Phones and tablets are measured with the CPU slowed 4x, but with this machine's GPU. A real phone has not
  been measured.
- Two audit cases switch WebGL off to keep the frame fallback covered; three use reduced motion.
- The browser is the first that exists of `CHROMIUM_PATH`, the VPS build, `/usr/bin/google-chrome`.
- `tests/artifacts/` and `test-results/` are not committed.
- Results of the last full audit: `ANIMATION-REPORT.md`. Speed: `PERFORMANCE-AUDIT.md`.
- Firefox from a snap has to be driven outside a command sandbox, and its geckodriver only takes signals from
  inside its own confinement (`snap run --shell firefox.geckodriver -c 'kill <pid>'`); the script does this itself.
  Headless Firefox draws without the graphics card: its frame rates show stalls, not real speed.
- Weight budget to hold: first screen under 700 KB, 3D bottle on screen within 3 s on slow 4G. Last measured
  about 450 KB and 2.7 to 2.9 s (14.12.2026), so there is little room left on the time. A new dependency in `src/stage/` or a larger label is what moves it.
