'use strict';
/* 检查 Qfalse 却获胜的例外：打印该段棋谱与逐手状态 */
const L = require('./lib.js');
const C = require('./safeland_core.js');
const env = L.H.load();
const { A, G } = env;
const FILE = process.argv[2] || 'out/baseline_hard_hard_s.json';
const data = JSON.parse(require('fs').readFileSync(__dirname + '/' + FILE, 'utf8'));

function init(){
  return { EA: C.makeEA(G), S: new Uint8Array(G.N), W: new Uint8Array(G.N), Good: new Uint8Array(G.N),
           W2: new Uint8Array(G.N), S2: new Uint8Array(G.N), Good2: new Uint8Array(G.N) };
}
function evalState(b, mover, pos, anchor, restrict){
  const cl = C.turnClosure(G, b.EA, mover, pos, anchor, restrict, b.S, null);
  C.buildS(G, b.EA, 1 - mover, b.S2);
  const wo = C.winTable(G, b.EA, 1 - mover, b.S2, b.W2, b.Good2);
  let safe1 = 0, flips = 0;
  for (const e of cl.exits){
    const v = e.v;
    if (wo[v] === 0){ safe1++; continue; }
    const old = b.EA[e.k]; b.EA[e.k] = mover;
    const w2 = C.winTable(G, b.EA, 1 - mover, b.S2, b.W2, b.Good2);
    b.EA[e.k] = old;
    if (w2[v] === 0){ safe1++; flips++; }
  }
  return { win: cl.win, exits: cl.exits, safe1, flips, Q: cl.win || safe1 > 0, cl, wo: Uint8Array.from(wo) };
}

for (const g of data.games){
  if (g.seed !== 36676 && g.seed !== 28757) continue;
  console.log('==== game seed', g.seed, 'winner', g.winner, 'ples', g.plies);
  L.H.newMatch(env, { size: data.size || 's' });
  const b = init();
  let anchor = G.pos;
  const rows = [];
  for (let i = 0; i < g.moves.length; i++){
    if (G.winner !== null) break;
    if (G.chain === 0) anchor = G.pos;
    const mover = G.turn, rec = g.moves[i];
    const m = A.movesAt(G.pos, G.restrict).find(x => x.to === rec.to);
    if (!m) break;
    C.loadEA(G, b.EA, G.owner);
    const st = evalState(b, mover, G.pos, anchor, G.restrict);
    rows.push({ i, ply: G.ply, mover, chain: G.chain, pos: G.pos, to: m.to, k: m.k, isB: C.isB(G, m.to), st });
    L.H.play(env, m);
  }
  for (const r of rows){
    if (!r.st.Q && !r.st.win){
      const p = r.pos, t = r.to;
      console.log(`i=${r.i} ply=${r.ply} mover=${r.mover} chain=${r.chain} pos=(${p % G.W},${(p / G.W) | 0}) to=(${t % G.W},${(t / G.W) | 0}) win=${r.st.win} exits=${r.st.exits.length} safe1=${r.st.safe1} flips=${r.st.flips}`);
    }
  }
  /* 对第一个例外，看它之后 30 行 */
  const idx = rows.findIndex(r => !r.st.Q && !r.st.win && r.mover === g.winner);
  console.log('first exception idx', idx);
  if (idx >= 0){
    for (let j = idx; j < Math.min(rows.length, idx + 40); j++){
      const r = rows[j];
      const p = r.pos, t = r.to;
      console.log(`  [${j}] mover=${r.mover}${r.mover === g.winner ? '*' : ''} chain=${r.chain} pos=(${p % G.W},${(p / G.W) | 0}) to=(${t % G.W},${(t / G.W) | 0})${r.isB ? ' B' : ''} Q=${r.st.Q} win=${r.st.win} exits=${r.st.exits.length} safe1=${r.st.safe1} flips=${r.st.flips}`);
    }
  }
}
process.exit(0);
