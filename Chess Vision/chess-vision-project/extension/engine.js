/*
 * Chess Vision — attack/influence engine
 * Computes per-square control maps, sight-line rays, and hanging-piece flags.
 * Works in browser (window.ChessVisionEngine) and Node (module.exports).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ChessVisionEngine = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const PIECE_VALUES = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };

  const KNIGHT_OFFSETS = [[1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2]];
  const KING_OFFSETS = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];
  const BISHOP_DIRS = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
  const ROOK_DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];

  function emptyBoard() {
    return Array.from({ length: 8 }, () => Array(8).fill(null));
  }

  function inBounds(f, r) {
    return f >= 0 && f < 8 && r >= 0 && r < 8;
  }

  /**
   * Parse the piece-placement field of a FEN string into board[rank][file],
   * where rank 0 = rank 1 (white's back rank) and file 0 = the a-file.
   * Pieces are 2-char strings like "wp", "bn", "wk".
   */
  function parseFEN(fen) {
    const board = emptyBoard();
    const rows = fen.trim().split(/\s+/)[0].split('/');
    if (rows.length !== 8) throw new Error('Invalid FEN: ' + fen);
    for (let i = 0; i < 8; i++) {
      const rank = 7 - i;
      let file = 0;
      for (const ch of rows[i]) {
        if (/\d/.test(ch)) {
          file += parseInt(ch, 10);
        } else {
          board[rank][file] = (ch === ch.toUpperCase() ? 'w' : 'b') + ch.toLowerCase();
          file++;
        }
      }
    }
    return board;
  }

  /**
   * Analyze a board position.
   * @param board 8x8 array (board[rank][file]) of null | "wp"|"bn"|...
   * @returns {
   *   counts: { w: number[8][8], b: number[8][8] },       // attack counts per square
   *   attackers: {color,type,fromF,fromR}[][8][8],        // who attacks each square
   *   rays: {color,type,fromF,fromR,toF,toR}[],           // sight-line beams
   *   hanging: {f,r,piece,level,attackers,defenders}[],   // level: 'hanging'|'threatened'
   *   pieces: {f,r,piece}[]
   * }
   */
  function analyze(board) {
    const counts = {
      w: Array.from({ length: 8 }, () => Array(8).fill(0)),
      b: Array.from({ length: 8 }, () => Array(8).fill(0)),
    };
    const attackers = Array.from({ length: 8 }, () =>
      Array.from({ length: 8 }, () => [])
    );
    const rays = [];
    const pieces = [];

    function addAttack(color, type, fromF, fromR, toF, toR) {
      counts[color][toR][toF]++;
      attackers[toR][toF].push({ color, type, fromF, fromR });
    }

    for (let r = 0; r < 8; r++) {
      for (let f = 0; f < 8; f++) {
        const piece = board[r][f];
        if (!piece) continue;
        const color = piece[0];
        const type = piece[1];
        pieces.push({ f, r, piece });

        if (type === 'p') {
          const dr = color === 'w' ? 1 : -1;
          for (const df of [-1, 1]) {
            const tf = f + df, tr = r + dr;
            if (inBounds(tf, tr)) {
              addAttack(color, type, f, r, tf, tr);
              rays.push({ color, type, fromF: f, fromR: r, toF: tf, toR: tr });
            }
          }
        } else if (type === 'n') {
          for (const [df, dr] of KNIGHT_OFFSETS) {
            const tf = f + df, tr = r + dr;
            if (inBounds(tf, tr)) {
              addAttack(color, type, f, r, tf, tr);
              rays.push({ color, type, fromF: f, fromR: r, toF: tf, toR: tr });
            }
          }
        } else if (type === 'k') {
          for (const [df, dr] of KING_OFFSETS) {
            const tf = f + df, tr = r + dr;
            if (inBounds(tf, tr)) addAttack(color, type, f, r, tf, tr);
          }
        } else {
          // sliding pieces
          let dirs = [];
          if (type === 'b') dirs = BISHOP_DIRS;
          else if (type === 'r') dirs = ROOK_DIRS;
          else if (type === 'q') dirs = BISHOP_DIRS.concat(ROOK_DIRS);
          for (const [df, dr] of dirs) {
            let tf = f + df, tr = r + dr;
            let lastF = null, lastR = null;
            while (inBounds(tf, tr)) {
              addAttack(color, type, f, r, tf, tr);
              lastF = tf; lastR = tr;
              if (board[tr][tf]) break; // blocked (blocker square is still attacked/defended)
              tf += df; tr += dr;
            }
            if (lastF !== null) {
              rays.push({ color, type, fromF: f, fromR: r, toF: lastF, toR: lastR });
            }
          }
        }
      }
    }

    // Hanging / threatened piece detection
    const hanging = [];
    for (const { f, r, piece } of pieces) {
      const color = piece[0];
      const type = piece[1];
      if (type === 'k') continue; // kings handled by check, not "hanging"
      const atts = attackers[r][f].filter((a) => a.color !== color);
      const defs = attackers[r][f].filter((a) => a.color === color);
      if (atts.length === 0) continue;
      let level = null;
      const minAttackerValue = Math.min(...atts.map((a) => PIECE_VALUES[a.type]));
      if (defs.length === 0) level = 'hanging';
      else if (minAttackerValue < PIECE_VALUES[type]) level = 'threatened';
      else if (atts.length > defs.length) level = 'threatened';
      if (level) {
        hanging.push({ f, r, piece, level, attackers: atts.length, defenders: defs.length });
      }
    }

    return { counts, attackers, rays, hanging, pieces };
  }

  return { parseFEN, analyze, emptyBoard, PIECE_VALUES };
});
