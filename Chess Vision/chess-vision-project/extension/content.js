/*
 * Chess Vision — chess.com content script
 * Observes the chess.com board DOM, extracts piece positions, and renders
 * an SVG overlay (vision heatmap, sight-line beams, hanging-piece radar)
 * plus a draggable glassmorphic HUD.
 */
(function () {
  'use strict';

  const api = typeof browser !== 'undefined' ? browser : chrome;
  const Engine = window.ChessVisionEngine;
  if (!Engine) return;

  const DEFAULTS = {
    enabled: true,
    myVision: true,
    oppVision: true,
    contested: true,
    hanging: true,
    rays: true,
    opacity: 0.45,
  };

  let settings = Object.assign({}, DEFAULTS);
  let boardEl = null;
  let svg = null;
  let hud = null;
  let observer = null;
  let renderQueued = false;

  const SVG_NS = 'http://www.w3.org/2000/svg';
  const BOARD_SELECTORS = [
    'wc-chess-board',
    'chess-board',
    '#board-single',
    '#board-play-computer',
    '#board-analysis-board',
  ].join(', ');

  /* ---------------- settings ---------------- */

  function loadSettings() {
    return new Promise((resolve) => {
      try {
        api.storage.local.get(DEFAULTS, (stored) => {
          settings = Object.assign({}, DEFAULTS, stored || {});
          resolve();
        });
      } catch (e) {
        resolve();
      }
    });
  }

  function saveSettings() {
    try {
      api.storage.local.set(settings);
    } catch (e) {
      /* noop */
    }
  }

  try {
    api.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local') return;
      let dirty = false;
      for (const key of Object.keys(changes)) {
        if (key in settings && settings[key] !== changes[key].newValue) {
          settings[key] = changes[key].newValue;
          dirty = true;
        }
      }
      if (dirty) {
        syncHud();
        scheduleRender();
      }
    });
  } catch (e) {
    /* noop */
  }

  /* ---------------- board reading ---------------- */

  function findBoard() {
    return document.querySelector(BOARD_SELECTORS);
  }

  function isFlipped() {
    return !!(boardEl && boardEl.classList.contains('flipped'));
  }

  // My color heuristic: chess.com flips the board when you play black.
  function myColor() {
    return isFlipped() ? 'b' : 'w';
  }

  function readBoard() {
    const board = Engine.emptyBoard();
    if (!boardEl) return board;
    const pieceEls = boardEl.querySelectorAll('.piece');
    for (const el of pieceEls) {
      let piece = null;
      let file = -1;
      let rank = -1;
      for (const cls of el.classList) {
        let m;
        if ((m = cls.match(/^(w|b)([pnbrqk])$/))) piece = m[1] + m[2];
        else if ((m = cls.match(/^square-(\d)(\d)$/))) {
          file = parseInt(m[1], 10) - 1;
          rank = parseInt(m[2], 10) - 1;
        }
      }
      if (piece && file >= 0 && file < 8 && rank >= 0 && rank < 8) {
        board[rank][file] = piece;
      }
    }
    return board;
  }

  /* ---------------- overlay rendering ---------------- */

  function squareXY(f, r) {
    const flipped = isFlipped();
    const x = (flipped ? 7 - f : f) * 100;
    const y = (flipped ? r : 7 - r) * 100;
    return [x, y];
  }

  function el(name, attrs, parent) {
    const node = document.createElementNS(SVG_NS, name);
    for (const k in attrs) node.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(node);
    return node;
  }

  function ensureSvg() {
    if (svg && svg.isConnected && svg.parentElement === boardEl) return;
    if (svg) svg.remove();
    svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 800 800');
    svg.setAttribute('preserveAspectRatio', 'none');
    svg.classList.add('cv-overlay');
    const cs = getComputedStyle(boardEl);
    if (cs.position === 'static') boardEl.style.position = 'relative';
    boardEl.appendChild(svg);
  }

  function buildDefs(parent) {
    const defs = el('defs', {}, parent);
    for (const [id, color] of [
      ['cv-arrow-w', 'rgba(34,211,168,0.9)'],
      ['cv-arrow-b', 'rgba(244,63,94,0.9)'],
    ]) {
      const marker = el(
        'marker',
        {
          id,
          viewBox: '0 0 10 10',
          refX: '8',
          refY: '5',
          markerWidth: '4.5',
          markerHeight: '4.5',
          orient: 'auto-start-reverse',
        },
        defs
      );
      el('path', { d: 'M 0 0 L 10 5 L 0 10 z', fill: color }, marker);
    }
  }

  function render() {
    renderQueued = false;
    if (!boardEl || !boardEl.isConnected) return;
    ensureSvg();
    svg.textContent = '';
    if (!settings.enabled) return;

    buildDefs(svg);

    const board = readBoard();
    const { counts, rays, hanging } = Engine.analyze(board);
    const me = myColor();
    const opp = me === 'w' ? 'b' : 'w';
    const op = settings.opacity;

    // --- vision heatmap ---
    const gSquares = el('g', {}, svg);
    for (let r = 0; r < 8; r++) {
      for (let f = 0; f < 8; f++) {
        const mine = counts[me][r][f];
        const theirs = counts[opp][r][f];
        if (!mine && !theirs) continue;
        let fill = null;
        let cls = 'cv-sq';
        if (mine && theirs && settings.contested) {
          fill = 'rgba(245,180,20,VAL)';
          cls += ' cv-contested';
        } else if (mine && !theirs && settings.myVision) {
          fill = 'rgba(30,220,170,VAL)';
        } else if (theirs && !mine && settings.oppVision) {
          fill = 'rgba(240,60,90,VAL)';
        } else if (mine && theirs) {
          // contested toggle off: show whichever single layers are on
          if (settings.myVision && !settings.oppVision) fill = 'rgba(30,220,170,VAL)';
          else if (settings.oppVision && !settings.myVision) fill = 'rgba(240,60,90,VAL)';
          else if (settings.myVision && settings.oppVision) fill = 'rgba(245,180,20,VAL)';
        }
        if (!fill) continue;
        const intensity = Math.min(1, 0.55 + 0.15 * Math.max(mine, theirs));
        const [x, y] = squareXY(f, r);
        el(
          'rect',
          {
            x: x + 5,
            y: y + 5,
            width: 90,
            height: 90,
            rx: 14,
            class: cls,
            fill: fill.replace('VAL', (op * intensity).toFixed(3)),
          },
          gSquares
        );
      }
    }

    // --- sight-line beams ---
    if (settings.rays) {
      const gRays = el('g', {}, svg);
      for (const ray of rays) {
        const show =
          (ray.color === me && settings.myVision) ||
          (ray.color === opp && settings.oppVision);
        if (!show) continue;
        if (ray.type === 'p' || ray.type === 'k') continue; // keep beams uncluttered
        const [x1, y1] = squareXY(ray.fromF, ray.fromR);
        const [x2, y2] = squareXY(ray.toF, ray.toR);
        const stroke = ray.color === me ? 'rgba(34,211,168,0.5)' : 'rgba(244,63,94,0.5)';
        el(
          'line',
          {
            x1: x1 + 50,
            y1: y1 + 50,
            x2: x2 + 50,
            y2: y2 + 50,
            stroke,
            'stroke-width': ray.type === 'n' ? 4 : 6,
            'stroke-linecap': 'round',
            'stroke-dasharray': ray.type === 'n' ? '4 10' : 'none',
            'marker-end': `url(#cv-arrow-${ray.color === me ? 'w' : 'b'})`,
            class: 'cv-ray',
          },
          gRays
        );
      }
    }

    // --- hanging piece radar ---
    if (settings.hanging) {
      const gHang = el('g', {}, svg);
      for (const h of hanging) {
        const [x, y] = squareXY(h.f, h.r);
        const danger = h.level === 'hanging';
        const stroke = danger ? 'rgba(255,45,85,0.95)' : 'rgba(255,159,10,0.95)';
        el(
          'circle',
          {
            cx: x + 50,
            cy: y + 50,
            r: 44,
            fill: 'none',
            stroke,
            'stroke-width': 5,
            class: 'cv-pulse',
          },
          gHang
        );
        const badge = el('g', { class: 'cv-badge' }, gHang);
        el('circle', { cx: x + 82, cy: y + 18, r: 15, fill: stroke }, badge);
        const txt = el(
          'text',
          {
            x: x + 82,
            y: y + 24,
            'text-anchor': 'middle',
            'font-size': '22',
            'font-weight': '800',
            fill: '#fff',
            'font-family': 'Inter, Arial, sans-serif',
          },
          badge
        );
        txt.textContent = '!';
      }
    }
  }

  function scheduleRender() {
    if (renderQueued) return;
    renderQueued = true;
    requestAnimationFrame(render);
  }

  /* ---------------- HUD ---------------- */

  const HUD_TOGGLES = [
    ['myVision', 'My Vision', 'cv-dot-green'],
    ['oppVision', 'Opponent', 'cv-dot-red'],
    ['contested', 'Contested', 'cv-dot-gold'],
    ['hanging', 'Threat Radar', 'cv-dot-orange'],
    ['rays', 'Sight Lines', 'cv-dot-cyan'],
  ];

  function buildHud() {
    if (hud && hud.isConnected) return;
    hud = document.createElement('div');
    hud.id = 'cv-hud';
    hud.innerHTML = `
      <div class="cv-hud-header" id="cv-hud-drag">
        <span class="cv-hud-title">&#9823; Chess Vision</span>
        <button class="cv-hud-power" id="cv-power" title="Toggle overlays (V)">&#x23FB;</button>
      </div>
      <div class="cv-hud-body" id="cv-hud-body">
        ${HUD_TOGGLES.map(
          ([key, label, dot]) => `
          <button class="cv-toggle" data-key="${key}">
            <span class="cv-dot ${dot}"></span>${label}
          </button>`
        ).join('')}
        <label class="cv-opacity">
          Opacity
          <input type="range" id="cv-opacity" min="0.1" max="0.9" step="0.05">
        </label>
        <div class="cv-hint">Press <b>V</b> to toggle</div>
      </div>`;
    document.body.appendChild(hud);

    hud.querySelectorAll('.cv-toggle').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.key;
        settings[key] = !settings[key];
        saveSettings();
        syncHud();
        scheduleRender();
      });
    });
    hud.querySelector('#cv-power').addEventListener('click', () => {
      settings.enabled = !settings.enabled;
      saveSettings();
      syncHud();
      scheduleRender();
    });
    const slider = hud.querySelector('#cv-opacity');
    slider.addEventListener('input', () => {
      settings.opacity = parseFloat(slider.value);
      saveSettings();
      scheduleRender();
    });

    // dragging
    const handle = hud.querySelector('#cv-hud-drag');
    let drag = null;
    handle.addEventListener('pointerdown', (e) => {
      if (e.target.id === 'cv-power') return;
      drag = { dx: e.clientX - hud.offsetLeft, dy: e.clientY - hud.offsetTop };
      handle.setPointerCapture(e.pointerId);
    });
    handle.addEventListener('pointermove', (e) => {
      if (!drag) return;
      hud.style.left = Math.max(0, e.clientX - drag.dx) + 'px';
      hud.style.top = Math.max(0, e.clientY - drag.dy) + 'px';
      hud.style.right = 'auto';
    });
    handle.addEventListener('pointerup', () => (drag = null));

    syncHud();
  }

  function syncHud() {
    if (!hud) return;
    hud.classList.toggle('cv-off', !settings.enabled);
    hud.querySelectorAll('.cv-toggle').forEach((btn) => {
      btn.classList.toggle('cv-active', !!settings[btn.dataset.key]);
    });
    hud.querySelector('#cv-opacity').value = settings.opacity;
  }

  /* ---------------- keyboard shortcut ---------------- */

  document.addEventListener('keydown', (e) => {
    if (e.key.toLowerCase() !== 'v' || e.ctrlKey || e.metaKey || e.altKey) return;
    const t = e.target;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
    settings.enabled = !settings.enabled;
    saveSettings();
    syncHud();
    scheduleRender();
  });

  /* ---------------- lifecycle ---------------- */

  function attach(newBoard) {
    boardEl = newBoard;
    if (observer) observer.disconnect();
    observer = new MutationObserver(scheduleRender);
    observer.observe(boardEl, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['class', 'style'],
    });
    buildHud();
    scheduleRender();
  }

  async function init() {
    await loadSettings();
    setInterval(() => {
      const found = findBoard();
      if (found && found !== boardEl) attach(found);
      else if (!found && svg) {
        svg.remove();
        svg = null;
        boardEl = null;
      }
    }, 1200);
    const found = findBoard();
    if (found) attach(found);
  }

  init();
})();
