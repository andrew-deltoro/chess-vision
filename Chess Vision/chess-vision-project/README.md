# Chess Vision ♟👁 — Firefox Add-on

Training-wheels overlay for **chess.com**. Renders real-time visual overlays on the live board:

| Mode | What it shows | Style |
| :--- | :--- | :--- |
| 🟢 My Vision | Every square your pieces control or defend | Glowing emerald |
| 🔴 Opponent Vision | Every square the opponent attacks | Glowing crimson |
| ⚔️ Contested Squares | Squares fought over by both sides | Pulsing gold |
| 🛡️ Threat Radar | Hanging (red ring) and threatened (orange ring) pieces | Pulsing alert rings + "!" badges |
| 🏹 Sight Lines | Beams for bishops/rooks/queens, dashed hops for knights | Directional arrows |

A draggable glassmorphic HUD floats on chess.com with instant toggles and an opacity slider. Press **V** to toggle all overlays. The toolbar popup mirrors the same settings.

## Install (Firefox)

**Temporary (instant, unloads when Firefox closes):**
1. Open `about:debugging#/runtime/this-firefox`
2. Click **Load Temporary Add-on…**
3. Select `extension/manifest.json` (or any file inside the unzipped folder)
4. Go to chess.com — play a live game, computer match, or open the analysis board

**Permanent:**
- Submit `chess-vision-firefox.zip` at [addons.mozilla.org](https://addons.mozilla.org/developers/) using the free *unlisted / self-distribution* channel; Mozilla signs it and you install the signed `.xpi`, **or**
- Use Firefox Developer Edition / Nightly / ESR, set `xpinstall.signatures.required = false` in `about:config`, then install the zip via `about:addons` → gear icon → *Install Add-on From File…*

Also works on Chrome/Edge/Brave via `chrome://extensions` → Developer mode → *Load unpacked* (Chrome ignores the Firefox-specific manifest keys).

## Project layout

```
extension/           the Firefox add-on (Manifest V3)
  manifest.json      MV3 + browser_specific_settings.gecko
  engine.js          chess attack/influence engine (shared with sandbox & tests)
  content.js         chess.com DOM observer, SVG overlay renderer, floating HUD
  overlay.css        glassmorphism HUD + pulse animations
  popup.html/js      toolbar popup settings (synced via storage.local)
  icons/             generated icons (16/32/48/128)
sandbox/             standalone interactive web demo (no build step)
test_engine.js       automated engine tests — run: node test_engine.js
harness/             fake chess.com page for content-script smoke tests
```

## How it works

- `content.js` polls for the board (`wc-chess-board`, `chess-board`, `#board-single`, …), then a `MutationObserver` watches piece elements (`.piece.wp.square-52` → white pawn on e2) and re-renders on every move.
- `engine.js` computes attack counts per square for both colors, sight-line rays (sliders stop at blockers, which still count as defended), and hanging/threatened piece flags (undefended & attacked → **hanging**; defended but attacked by a cheaper piece, or more attackers than defenders → **threatened**).
- The overlay is an injected 800×800 SVG scaled to the board; board flip is handled automatically (playing black flips coordinates and "My Vision" follows your color).

## Verification

- `node test_engine.js` — 19 assertions covering pawn directions, knight/queen coverage, slider blocking, and hanging-piece logic (all passing).
- `npx web-ext lint --source-dir extension` — 0 errors.
