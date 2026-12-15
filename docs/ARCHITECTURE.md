# Architecture

## One page, three ways to draw the bottles

`src/scripts/page.ts` decides once, at load:

| Mode | When | Class on `<html>` | Bottles |
|---|---|---|---|
| Live 3D | WebGL2 present, motion allowed, any screen size | `is-3d` | `src/stage/stage.ts` |
| Frames | no WebGL2, motion allowed | `scrub` | 36 Blender frames per bottle on a 2D canvas |
| Stills | reduced motion, or no JavaScript | none | plain images |

`stage-ready` is added when the 3D code and the first bottle's label have arrived; until then the stills hold
their places, so the page is complete from the first paint.

## The page lays out the 3D

The 3D canvas is one fixed layer over the page (`.stage`, as tall as the largest viewport so a phone's toolbar
never resizes it). It does not decide where things go. Three ordinary boxes in the CSS layout do:

- `.hero-stage` and `.hero-stage2`: where the two first-screen bottles stand (a still fills each until the 3D takes over); `S.zHero`, `S.zHero2`.
- `.travel-stage`: the sticky box a travelling bottle floats in. On phones the chapter text scrolls past behind it.
- `.wholesale-visual`: the pallet's box in the flowing layout (on wide screens the pallet is pinned to the
  right instead and this box is hidden).

`page.ts` measures those boxes and writes them into `S` (`src/scripts/stage-state.ts`) in screen pixels. Each
frame the stage converts pixels to world units and moves the bottles, the pallet and the camera aim to match.
So phones, tablets and desktops share one set of layout rules, and a media query is all it takes to move a
bottle.

## Scroll state

`measure()` in `page.ts` runs at most once per frame, reads every rectangle first, then writes:

| Field | Meaning |
|---|---|
| `S.hero` | 0..1, release of the first screen (left bottle tumbles into the first chapter, right one leaves, marigold sprays over the wall) |
| `S.cf` | position in the travel, in chapters (1.5 = middle of the second bottle) |
| `S.chapter` | bottle on stage |
| `S.build` | 0..1, the wholesale pallet assembling |
| `S.vel` | scroll speed, drives marquee and drifting-shape speed |
| `S.live` | false once a solid section covers the stage, so the render loop stops |

It also sets CSS custom properties: `--h` on the first-screen elements that move with the scroll, `--o` and
`--p` on each chapter's text and big number, `--w` per wholesale piece, `--presence` on the room's light and
shadow. Writes are cached (`setVar`) so an idle frame costs nothing. See "Keeping it fast" for why each value
is written on the element that reads it and not on a parent.

## Rooms

`.room` is a fixed layer behind everything. When the chapter changes, `paintRoom()` sets the ground and light
colours (`--room`, `--glow`) on `.room` and the ground on the travel section, and `paint()` sets the full set
on `.bar`, so the top bar takes the room under it. Each chapter carries its own text, plate and button colours,
set once at start. Nothing is written on `<html>`: a custom property changed there, or an inherited property
transitioned there, restyles the whole page every frame.

## Layers

`z0` the room, its light and the big numbers · `z1` the 3D canvas (no pointer events) · `z2` solid sections
(quote, FAQ, footer, ticker) · `z40` the top bar.

## The 3D scene (`src/stage/`)

Plain three.js, no React. `boot.ts` is its own `<script>`, so the browser fetches the 3D code alongside the page
script, not after it; whichever arrives first waits for the other (`window.__stage`, `window.__stageMount`).

- `bottle.ts` builds each bottle's shape from `tools/cylinders.json` (lathe profiles, the same numbers Blender
  uses), so no model files are downloaded. The only download per bottle is its label, `public/labels/<id>.webp`.
  The two first-screen labels are fetched first and are on the bottles when the 3D takes over; the other two
  follow a few seconds later, and their sleeves are plain black until the print fades in.
- The studio light is seven bright panels rendered once into an environment map (`studio()`), not an HDR file.
- The pallet's copies, the drifting shapes and the confetti are instanced: one draw call per shape or bottle part.
- All shaders are compiled at start, so the first sight of the pallet does not stall a frame.
- The loop does nothing while the 3D is off screen (`S.live`) or the tab is hidden.

In `stage.ts`'s frame loop:

- Bottles: the four bottles. Each blends between three poses: on the first screen (the first two bottles), floating in
  its chapter, and in the front rank of the pallet. Label shapes (`scatter`) drift around a bottle while it
  floats alone.
- Pallet: six ranks of copies drop in behind the four, with a ripple and a turn that sweeps through.
- Confetti, dust: atmosphere.
- Camera and lights: camera (level, then a crane move over the pallet; in the flowing layout it aims so the pallet lands in
  its box), studio light sweep, a key lamp and two rim lamps that become the wholesale room's pink and cyan.
- Resolution guard: frame times are averaged over 45 frames; two slow averages in a row (over 24 ms) lower the
  render resolution by a quarter step, down to 0.75.

## The first screen

Markup, back to front: `.hero-wall` (grain and dirt), `.cash` (doodle notes and coins falling, SVG), `.hero-top`
and `.hero-bottom` (the text), and two bottle boxes, `.hero-stage` (2000G, left) and `.hero-stage2` (Carbon 1400G,
right). Each box holds its spray paint (`.hero-spray`), its marker doodles and handwritten notes (`.doodles`), the
still picture and the drag strip (`.hero-spin`); the left one also holds the tape behind the bottles (`.tape-a`)
and the "Завърти" hint. `.hero-front` sits above the 3D canvas and carries the two tape strips that cross in front
of the bottles (`.tape-b`, `.tape-c`). `.hero-flood` is the marigold that sprays over everything on the way out.
On wide screens the boxes run down each side with the text centred between them; on phones the text is on top
and the bottles stand side by side under it.

- Doodles are made at build time by `src/hero/doodles.ts`: every stroke exists in three slightly shaken copies
  and CSS shows one at a time about eight times a second (`boil0..2`), so the lines boil. Nothing of it runs in
  the browser.
- Money: `src/hero/cash.ts` holds an invented note and coin (no real banknote's design). The page uses the paths
  for the falling notes; `stage.ts` draws the same paths onto a canvas for the notes that fly around the bottles.
- Handwriting is Caveat (OFL), cut down to the glyphs used: two files, about 5 KB together, in
  `src/assets/fonts/`. A new handwritten word needs its letters added to that subset.
- Colours live in the CSS (`.hero`) and in `rooms.hero` in `src/config/site.ts`; keep the two in step.
- All decorative words (`data-t`) are generated content, so screen readers and the contrast check skip them.

What happens, and where it lives:

| Moment | What | Where |
|---|---|---|
| Load | headline words rise out of their slots, the plate wipes in, the spray flickers on like a tube, stickers slap on, tape slides in, money starts to fall | CSS in `global.css` (`rise`, `wipe`, `tube`, `slap`, `tape-in`, `fall`, `flutter`) |
| 3D ready | the 3D bottles take the stills' places, hop with one turn (the right one a beat later) and land; label shapes and notes burst out | `stage.ts`: per-bottle `hopU`, `air`, `give`, `burst`; adds `html.hero-landed` |
| Landing | the spray thumps, then the doodles draw themselves in order and the notes are written | CSS on `html.hero-landed` (`thump`, `draw`, `write`) |
| Idle | light travels over the lacquer, bottles sway, shapes and notes orbit, doodles boil, spray breathes | `stage.ts`, CSS (`boil*`, `breath`) |
| Drag | sideways drag on a bottle's `.hero-spin` turns it; it spins on, then springs back; the pieces around it follow | `stage.ts`: `spin`, `vel`, `swirl`; `touch-action:pan-y` keeps scrolling free |
| Scroll | text and doodles go, the left bottle lifts and tumbles into the first chapter, the right one leaves to the right, marigold sprays over the wall and the room under it becomes the first chapter's | CSS on `--h` (`.hero-flood`), `stage.ts`, `page.ts` (room key) |

The page script starts downloading the two first-screen labels as soon as it knows 3D will be used, alongside the
3D code; the stage starts once both are in, because both bottles take over from a still.

The still is scaled (`scale:1.2` on `.hero-bottle`) to the size the 3D bottle has in the same box, so page.ts
measures `.hero-stage`, not the picture. Without WebGL2, with reduced motion and without JavaScript the first
screen is the same layout with the still and no movement.

## Keeping it fast

Rules the page follows; `PERFORMANCE-AUDIT.md` has the measurements behind them.

- **Scroll values do not inherit.** `--h`, `--o`, `--p`, `--so`, `--presence`, `--mx`, `--my` are registered with
  `inherits:false` and written by `page.ts` on exactly the elements whose rules read them. A value written on a
  section restyles everything in it on every frame.
- **Room colours go where they are read:** `paintRoom()` sets them on the fixed `.room` layer and on the travel
  section. Each chapter gets its own text colours once at start; the other sections have theirs in the stylesheet.
- **On phones and tablets the chapters' text is not pinned.** Up to 899 px wide, and on any touch screen, a chapter's
  text and its big number are ordinary page content: they move with the finger and pass behind the bottle, which is
  the only thing that stays. `page.ts` only fades the text out as it goes. Pinned text stopped and started during a
  flick, and iPhones have open bugs that shift pinned elements while the browser's bars fold (WebKit 297779). On a
  computer the text is still pinned. `holdPx` is the foot of the bottle's box in the first case, the text's resting
  line in the second.
- **The height of the screen is held still.** `holdHeight()` in `page.ts` reads it once and gives it to the stylesheet
  in pixels: `--sv`, a hundredth of the height with the address bar showing, and `--lv`, the full height. It is read
  again when the width changes, when the height changes by more than a bar's worth, or at the top of the page. Safari
  and Chrome on Android keep `svh` still by themselves; other iPhone browsers and those inside apps may not, and
  iPhones before iOS 27 do not hold the reader's place when something above changes height. Before this, one fold of
  the bar moved a chapter's text by up to 674 px. `.pin-hero` and `.pin-wholesale` on `<html>` replace the media
  queries that asked for a height, for the same reason.
- **Nothing animates off screen.** An IntersectionObserver marks sections `.off`, which pauses every animation in
  them; the light behind a bottle pauses unless `.room.lit`; a released first screen pauses its own.
- **Only transform and opacity animate continuously.** No growing box-shadows, no filters on moving layers, no
  SVG-filter masks on anything that changes size (Firefox recomputes them every frame; see `tools/make_spray.mjs`).
- **Running text is a Web Animation** (`run()` in `page.ts`); the script changes its speed while the page scrolls
  and pauses a track that is off screen.
- **The 3D stage starts in pieces** (`setUp()`): context, labels asked for, studio light, one bottle at a time,
  shaders compiled in the background, one invisible warm-up frame, then `stage-ready`. Nothing the visitor will
  see later is met by the graphics card for the first time on the frame that shows it.
- **Pixel budget:** the 3D draws at most 2.6 million pixels on touch devices and 5.2 million elsewhere, and steps
  its resolution down if frames stay slow.
- **The lower sections wait:** quote, questions and footer are `content-visibility:auto` until `html.settled`,
  a few seconds after load.

## Loading order on a slow connection

1. Page, styles, the heading font (preloaded) and the hero still: the first screen is readable and
   complete without any 3D. About 0.7 s on slow 4G.
2. Page script (10 KB) and 3D code (about 150 KB gzipped), in parallel.
3. The two first-screen labels (95 KB), which the page script starts fetching alongside the 3D code. The 3D
   bottles take over from the stills: about 2.8 s on slow 4G, 10 s on 3G.
4. The other two labels, a few seconds later, and the flood's picture once the 3D is up.
5. The footer film and its poster only when the footer nears the screen, after the browser has been idle.

The film is skipped on a data-saver or 2G connection. Chapter
stills are created only under reduced motion; without JavaScript `<noscript>` carries them. `pnpm test:weight`
measures all of this (see TESTING.md).

## Content Security Policy

`public/_headers` allows only same-origin scripts, styles, media and connections. Inline scripts are not
allowed, so everything goes through bundled modules; inline `style` attributes are allowed and used for
per-element values such as `--d`.
