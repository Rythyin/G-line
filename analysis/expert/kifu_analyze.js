'use strict';
/* 分析一局棋谱码：逐手用安全落点理论核查 */
const L = require('./lib.js');
const C = require('./safeland_core.js');
const env = L.H.load();
const { A, G } = env;
const code = process.argv[2] || '37f0132k.OedIBIf9JDXqb-xeqAwGZFobkUFPq-0BqXhq0R8H6qPZ02';
const d = A.decodeKifu(code);
L.H.newMatch(env, { size: 's', lastStand: d.lastStand, cover: d.cover, life: d.life });
const EA = C.makeEA(G), S = new Uint8Array(G.N), S2 = new Uint8Array(G.N), W2 = new Uint8Array(G.N), G2 = new Uint8Array(G.N);
function stateInfo(mover, pos, anchor, restrict){
  const cl = C.turnClosure(G, EA, mover, pos, anchor, restrict, S, null);
  C.buildS(G, EA, 1 - mover, S2);
  const wo = C.winTable(G, EA, 1 - mover, S2, W2, G2);
  let safe1 = 0, flips = 0;
  for (const e of cl.exits){
    const v = e.v;
    if (wo[v] === 0){ safe1++; continue; }
    const old = EA[e.k]; EA[e.k] = mover;
    const w2 = C.winTable(G, EA, 1 - mover, S2, W2, G2);
    EA[e.k] = old;
    if (w2[v] === 0){ safe1++; flips++; }
  }
  return { win: cl.win, Q: cl.win || safe1 > 0, exits: cl.exits.length, safe1, flips };
}
function oppDoomedAfterQuiet(mover, c, trig){
  if (trig) return false;
  const old = EA[c.k]; EA[c.k] = mover;
  const r = stateInfo(1 - mover, c.to, c.to, false);
  EA[c.k] = old;
  return !r.Q;
}
function pt(v){ return '(' + (v % G.W) + ',' + ((v / G.W) | 0) + ')'; }

let anchor = G.pos;
const rows = [];
for (let i = 0; i < d.moves.length; i++){
  if (G.winner !== null) break;
  if (G.chain === 0) anchor = G.pos;
  const mover = G.turn;
  const ms = A.movesAt(G.pos, G.restrict);
  const rec = d.moves[i];
  const m = ms.find(x => x.to === rec.to);
  if (!m) { console.log('move', i, 'illegal'); break; }
  C.loadEA(G, EA, G.owner);
  const st = stateInfo(mover, G.pos, anchor, G.restrict);
  // killer candidates (quiet -> opponent L)
  let killers = [];
  for (const c of ms){
    if (c.to === G.T[1 - mover] || c.to === G.T[mover]) continue;
    const old = EA[c.k]; EA[c.k] = mover;
    let trig = C.isB(G, c.to);
    if (!trig){ for (const x of G.NB[c.to]) if (x.k !== c.k && EA[x.k] === mover){ trig = true; break; } }
    if (!trig && oppDoomedAfterQuiet(mover, c, false)) killers.push(c);
    EA[c.k] = old;
  }
  const old = EA[m.k]; EA[m.k] = mover;
  const trig = C.isB(G, m.to) || (() => { for (const x of G.NB[m.to]) if (x.k !== m.k && EA[x.k] === mover) return true; return false; })();
  let actual = '';
  if (m.to === G.T[mover]) actual = 'WIN';
  else if (m.to === G.T[1 - mover]) actual = 'SUICIDE';
  else if (trig) {
    const st2 = stateInfo(mover, m.to, anchor, C.isB(G, m.to));
    actual = 'trig->' + (st2.win ? 'WIN' : (st2.Q ? 'Q+' : 'Q-'));
  } else {
    const osti = stateInfo(1 - mover, m.to, m.to, false);
    actual = 'quiet->opp' + (osti.win ? 'W' : (osti.Q ? 'Q' : 'L'));
  }
  EA[m.k] = old;
  rows.push({ i, ply: G.ply, mover, chain: G.chain, from: G.pos, to: m.to, k: m.k, trig, st, actual, killers, nCand: ms.length });
  L.H.play(env, m);
}
console.log('winner', G.winner, 'reason', G.reason, 'plies', G.ply, 'moves', d.moves.length, 'W', G.W, 'H', G.H);
console.log('idx ply side chain from->to   cand  Q  win exits safe1 flips  actual            killers');
for (const r of rows){
  const flag = (r.actual.includes('Q-') || r.actual.includes('SUICIDE') || r.actual.includes('->oppL') || (!r.st.Q && !r.st.win)) ? ' <<<' : '';
  console.log(`${String(r.i).padStart(3)} ${String(r.ply).padStart(3)} ${r.mover} ${String(r.chain).padStart(2)} ${pt(r.from)}->${pt(r.to)}  ${String(r.nCand).padStart(2)}  ${r.st.Q ? 'Q+' : 'Q-'} ${r.st.win ? 'W' : '-'} ${String(r.st.exits).padStart(3)} ${String(r.st.safe1).padStart(3)} ${String(r.st.flips).padStart(2)}  ${r.actual.padEnd(16)} ${r.killers.length}${flag}`);
}
// 关键事件
const loser = 1 - G.winner;
const firstL = rows.find(r => r.mover === loser && !r.st.Q && !r.st.win);
console.log('\nloser', loser, 'first L state:', firstL ? JSON.stringify({ i:firstL.i, ply:firstL.ply, chain:firstL.chain, pos:pt(firstL.from) }) : null);
if (firstL){
  const prev = rows[firstL.i - 1];
  console.log('prev move by', prev.mover, prev.actual, pt(prev.from), '->', pt(prev.to), 'Q:', prev.st.Q, 'killers:', prev.killers.length);
}
// hard blunders: Q+ state but chose move leading to opp not L and something worse?
for (const r of rows){
  if (r.mover !== loser) continue;
  if (r.st.Q && (r.actual.includes('Q-') || r.actual === 'SUICIDE' || r.actual.includes('->oppL'))) console.log('BLUNDER?', JSON.stringify(r));
  if (r.killers.length && !r.killers.some(x => x.to === r.to)) console.log('MISSED KILLER', r.i, r.ply, 'killers', r.killers.map(x => pt(x.to)).join(','), 'chose', pt(r.to));
}
process.exit(0);
