'use strict';
const L = require('./lib.js');
const C = require('./safeland_core.js');
const env = L.H.load();
const { A, G } = env;
const code = '37f0132k.OedlBIf9JDXqb-xeqAwGZFobkUFPq-0BqXhq0R8H6qPZ02';
const d = A.decodeKifu(code);
L.H.newMatch(env, { size: 's' });
const EA = C.makeEA(G), S = new Uint8Array(G.N), S2 = new Uint8Array(G.N), W2 = new Uint8Array(G.N), G2 = new Uint8Array(G.N);
function sv(mover, pos, anchor, restrict){
  const cl = C.turnClosure(G, EA, mover, pos, anchor, restrict, S, null);
  C.buildS(G, EA, 1 - mover, S2);
  const wo = C.winTable(G, EA, 1 - mover, S2, W2, G2);
  let safe1 = 0;
  const exits = [];
  for (const e of cl.exits){
    const v = e.v;
    let sf;
    if (wo[v] === 0) sf = true;
    else { const old = EA[e.k]; EA[e.k] = mover; const w2 = C.winTable(G, EA, 1 - mover, S2, W2, G2); EA[e.k] = old; sf = w2[v] === 0; }
    if (sf) safe1++;
    exits.push({ v, u:e.u, k:e.k, sf });
  }
  return { win: cl.win, Q: cl.win || safe1 > 0, safe1, exits };
}
function pt(v){ return '(' + (v % G.W) + ',' + ((v / G.W) | 0) + ')'; }
const FROM = +(process.argv[2] || 58), TO = +(process.argv[3] || 82);
let anchor = G.pos;
for (let i = 0; i < d.moves.length && G.winner === null; i++){
  if (G.chain === 0) anchor = G.pos;
  const mover = G.turn;
  const ms = A.movesAt(G.pos, G.restrict);
  const rec = d.moves[i];
  const m = ms.find(x => x.to === rec.to);
  if (!m) break;
  if (i >= FROM && i <= TO){
    C.loadEA(G, EA, G.owner);
    const st = sv(mover, G.pos, anchor, G.restrict);
    console.log(`- [${i}] mover=${mover} chain=${G.chain} pos=${pt(G.pos)} Q=${st.Q?'+':'-'} win=${st.win} safe=${st.safe1}/${st.exits.length}`);
    // broken down candidates
    if (i >= 61 && i <= 67 || i >= 77 && i <= 80){
      for (const c of ms){
        if (c.to === G.T[1 - mover]) { console.log(`     ${pt(c.to)} SUICIDE`); continue; }
        const old = EA[c.k]; EA[c.k] = mover;
        let trig = C.isB(G, c.to);
        if (!trig){ for (const x of G.NB[c.to]) if (x.k !== c.k && EA[x.k] === mover){ trig = true; break; } }
        let line;
        if (c.to === G.T[mover]) line = 'WIN';
        else if (trig){ const s2 = sv(mover, c.to, anchor, C.isB(G, c.to)); line = 'trig->' + (s2.win ? 'WIN' : (s2.Q ? 'Q+' : 'Q-')); }
        else {
          const o = sv(1 - mover, c.to, c.to, false);
          // does opponent have a killer? (only if opp Q+, skip for speed maybe compute)
          line = 'quiet -> opp ' + (o.win ? 'W!' : (o.Q ? ('Q+ safe=' + o.safe1) : 'L(killer)'));
        }
        EA[c.k] = old;
        console.log(`     cand ${pt(c.to)}${c.to===m.to?' <== chosen':''}: ${line}`);
      }
    }
  }
  L.H.play(env, m);
}
process.exit(0);
