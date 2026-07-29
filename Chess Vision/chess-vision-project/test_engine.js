/* Automated verification of the Chess Vision attack engine. */
const E = require('./extension/engine.js');

let passed = 0, failed = 0;
function assert(cond, msg) {
  if (cond) { passed++; console.log('  PASS:', msg); }
  else { failed++; console.error('  FAIL:', msg); }
}

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

// helpers: file a=0..h=7, rank 1=0..8=7
const sq = (name) => [name.charCodeAt(0) - 97, parseInt(name[1], 10) - 1];

console.log('\n[1] Start position');
{
  const a = E.analyze(E.parseFEN(START));
  const [f, r] = sq('d3');
  assert(a.counts.w[r][f] === 2, 'd3 attacked twice by white (c2+e2 pawns)');
  const [f2, r2] = sq('f3');
  assert(a.counts.w[r2][f2] === 3, 'f3 attacked 3x by white (e2, g2 pawns + g1 knight)');
  const [f3, r3] = sq('d6');
  assert(a.counts.b[r3][f3] === 2, 'd6 attacked twice by black pawns');
  const [f4, r4] = sq('e4');
  assert(a.counts.w[r4][f4] === 0, 'e4 not attacked by white at start');
  assert(a.hanging.length === 0, 'no hanging pieces at start');
  // c1 bishop is blocked by b2/d2 pawns: attacks exactly b2 and d2
  const bishopAtt = [];
  for (let r = 0; r < 8; r++) for (let f = 0; f < 8; f++)
    for (const at of a.attackers[r][f])
      if (at.type === 'b' && at.color === 'w' && at.fromF === 2 && at.fromR === 0)
        bishopAtt.push([f, r]);
  assert(bishopAtt.length === 2, 'c1 bishop blocked: attacks only b2 & d2');
}

console.log('\n[2] Lone knight coverage');
{
  const a = E.analyze(E.parseFEN('8/8/8/3N4/8/8/8/8 w - - 0 1'));
  let total = 0;
  for (let r = 0; r < 8; r++) for (let f = 0; f < 8; f++) total += a.counts.w[r][f];
  assert(total === 8, 'knight on d5 attacks exactly 8 squares');
  const [f, r] = sq('e7');
  assert(a.counts.w[r][f] === 1, 'knight d5 attacks e7');
}

console.log('\n[3] Slider blocking & rays');
{
  // Rook a1, own pawn a4: rook ray up the a-file must stop at a4 (defended)
  const a = E.analyze(E.parseFEN('8/8/8/8/P7/8/8/R7 w - - 0 1'));
  const [fa4, ra4] = sq('a4');
  const [fa5, ra5] = sq('a5');
  assert(a.counts.w[ra4][fa4] === 1, 'rook defends own pawn on a4 (blocker attacked)');
  assert(a.attackers[ra5][fa5].every((x) => x.type !== 'r'), 'rook does NOT see past a4 to a5');
}

console.log('\n[4] Hanging piece detection');
{
  // Black queen a8 vs white rook a1 — both attacked, both undefended
  const a = E.analyze(E.parseFEN('q7/8/8/8/8/8/8/R7 w - - 0 1'));
  assert(a.hanging.length === 2, 'undefended rook & queen both flagged');
  assert(a.hanging.every((h) => h.level === 'hanging'), 'both flagged as hanging');
}
{
  // Rook a2 defended by king a1, attacked by queen a8 (q>r value): not flagged
  const a = E.analyze(E.parseFEN('q7/8/8/8/8/8/R7/K7 w - - 0 1'));
  const rookFlag = a.hanging.find((h) => h.piece === 'wr');
  assert(!rookFlag, 'defended rook attacked by higher-value queen NOT flagged');
}
{
  // Knight e5 attacked by pawn d6->? black pawn d6 attacks c5,e5. White knight e5 defended by pawn d4.
  // Lower-value attacker (pawn 1 < knight 3) => threatened even though defended.
  const a = E.analyze(E.parseFEN('8/8/3p4/4N3/3P4/8/8/8 w - - 0 1'));
  const kn = a.hanging.find((h) => h.piece === 'wn');
  assert(kn && kn.level === 'threatened', 'defended knight attacked by pawn flagged as threatened');
}

console.log('\n[5] Pawn attack directions');
{
  const a = E.analyze(E.parseFEN('8/8/8/8/8/8/4P3/8 w - - 0 1'));
  const [fd3, rd3] = sq('d3'); const [ff3, rf3] = sq('f3'); const [fe3, re3] = sq('e3');
  assert(a.counts.w[rd3][fd3] === 1 && a.counts.w[rf3][ff3] === 1, 'white pawn e2 attacks d3 & f3');
  assert(a.counts.w[re3][fe3] === 0, 'white pawn e2 does not attack e3 (push square)');
}
{
  const a = E.analyze(E.parseFEN('8/4p3/8/8/8/8/8/8 w - - 0 1'));
  const [fd6, rd6] = sq('d6');
  assert(a.counts.b[rd6][fd6] === 1, 'black pawn e7 attacks d6 (moves down-board)');
}

console.log('\n[6] Queen open-board coverage');
{
  const a = E.analyze(E.parseFEN('8/8/8/3Q4/8/8/8/8 w - - 0 1'));
  let total = 0;
  for (let r = 0; r < 8; r++) for (let f = 0; f < 8; f++) total += a.counts.w[r][f];
  assert(total === 27, 'queen on d5 attacks exactly 27 squares');
  const qRays = a.rays.filter((x) => x.type === 'q');
  assert(qRays.length === 8, 'queen emits 8 sight-line rays');
}

console.log(`\n==== ${passed} passed, ${failed} failed ====`);
process.exit(failed ? 1 : 0);
