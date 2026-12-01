# GrayMatter landing page

Standalone, dependency-free landing-page implementation. Ivory, olive, and electric-blue art direction pairs a rotating memory constellation with an explicitly illustrative memory-scope demo.

## Preview

From the repository root:

```sh
python3 -m http.server 4173 --directory samples/graymatter
```

Open http://localhost:4173. No bundler, CDN, external fonts, or image downloads are required.

## Files

- `index.html`: semantic content, navigation, example scope controls, and outbound product links.
- `style.css`: responsive layout, typography, focus states, and reduced-motion styles.
- `main.js`: deterministic 3D point-cloud projection and local example interactions.
- `main.test.cjs`: interaction and animation-lifecycle tests using the repository's existing jsdom installation.

## Motion contract

| Sequence | Purpose and driver | Behavior |
| --- | --- | --- |
| Memory constellation | Show connected context through actual 3D coordinates projected onto a 2D canvas; time-driven rotation with pointer tilt | One requestAnimationFrame owner; rotation runs until paused. Pointer tilt returns toward neutral on pointer exit. ResizeObserver updates canvas geometry, with device-pixel ratio capped at 2. |
| Pause/resume | Explicit user control | Preserves orientation and resumes from it. Offscreen and hidden-document rendering stops. Back/forward-cache restoration resumes eligible animation; permanent page exit disconnects observers and animation listeners. |
| Reduced motion | Respect OS preference | Starts with a static rendered constellation. Explicit play remains available; pointer tilt stays disabled under reduced motion. Preference changes reset tilt and synchronize playback. |
| Memory scope example | Explain project, team, and personal context | Native buttons update local text and exclusive pressed state immediately. No network request or real user memory is involved. |

No scroll-linked animation or scroll interception is used. Touch does not drive pointer tilt. The responsive CSS changes the composition for smaller viewports; semantic content and native anchor navigation remain independent of canvas rendering.

## Verification

Executed:

```sh
node --check samples/graymatter/main.js
node --test samples/graymatter/main.test.cjs
```

Five tests passed: scope selection and builder shortcuts; pause/viewport/back-navigation lifecycle; reduced-motion behavior; unavailable-canvas behavior; and local anchor destinations. Canvas and browser APIs are mocked in these tests: they establish control logic, not rendering performance or visual fidelity.

Desktop browser screenshots confirmed that the hero constellation and example section render at 1280 × 800. The browser reported a 404 resource request whose URL was not identified; this remains untriaged.

Still required before release: mobile/touch and keyboard walkthroughs, real-browser reduced-motion and resize checks, back-navigation testing, performance measurements, outbound destination verification, human review, and staging validation. No production deployment was performed.

## Integration boundary

This is a standalone sample, not an extension-webview route or a live GrayMatter client. Example copy is explicitly labeled as illustrative. It does not hydrate, store, or authorize real memory and makes no backend access-control claims based on runtime evidence. Integrate through existing generated clients and authorization boundaries if live functionality is added.