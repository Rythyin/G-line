'use strict';
const L = require('./lib.js');
const C = require('./safeland_core.js');
const env = L.H.load('index.sl.html');
const { A, G } = env;
A.SL_OPTS.kill2 = false;
const EA = C.makeEA(G), S = new Uint8Array(G.N), S2 = new Uint8Array(G.N), W2 = new Uint8Array(G.N), Good2 = new Uint8Array(G.N);
function probeQ(mover, pos, anchor, restrict){
  const cl = C.turnClosure(G, EA, mover, pos, anchor, restrict, S, null);
  if (cl.win) return true;
  C.buildS(G, EA, 1 - mover, S2);
  C.winTable(G, EA, 1 - mover, S2, W2, Good2);
  for (const e of cl.exits){
    const v = e.v;
    if (W2[v] === 0) return true;
    const old = EA[e.k]; EA[e.k] = mover;
    C.winTable(G, EA, 1 - mover, S2, W2, Good2);
    const sf = (W2[v] === 0);
    EA[e.k] = old;
    if (sf) return true;
  }
  return false;
}
let n=0, cands=0, killers=0, dis=0, calls=0, hits=0;
for (let s = 1010; s < 1014; s++){
  L.H.newMatch(env, { size: 's' });
  const rng = L.mulberry32(s);
  let guard = 0;
  while (G.winner === null && guard++ < 300){
    const ms = A.movesAt(G.pos, G.restrict);
    let m;
    if (G.ply < 4){ const cs = L.openCandidates(env); m = cs[Math.floor(rng() * cs.length)]; }
    else {
      G.diff = 'hard'; G.budgetOverride = 60;
      const t0 = performance.now();
      m = A.aiThink();
      n++;
    }
    if (!m) break;
    // compare on some decisions: (sample every 5th ai decision)
    if (n % 5 === 0 && guard > 4){
      C.loadEA(G, EA, G.owner);
      const kres = A.slKill2Move(ms, G.pos, G.turn, G.restrict, null);
      calls++;
      if (kres) hits++;
      // probe all quiet candidates
      for (const c of ms){
        if (c.to === G.T[G.turn] || c.to === G.T[1-G.turn]) continue;
        const old = EA[c.k]; EA[c.k] = G.turn;
        let trig = C.isB(G, c.to);
        if (!trig){ for (const x of G.NB[c.to]) if (x.k !== c.k && EA[x.k] === G.turn){ trig = true; break; } }
        let isK = false;
        if (!trig){ cands++; isK = !probeQ(1 - G.turn, c.to, c.to, false); if (isK) killers++; }
        EA[c.k] = old;
        if (isK && (!kres || kres.to !== c.to)){ dis++; console.log('discrepancy: probe killer', c.to, 'but sl returned', kres && kres.to); }
      }
      if (kres){
        // verify kres really killer by probe
        C.loadEA(G, EA, G.owner);
        const old = EA[kres.k]; EA[kres.k] = G.turn;
        let trig = C.isB(G, kres.to);
        if (!trig){ for (const x of G.NB[kres.to]) if (x.k !== kres.k && EA[x.k] === G.turn){ trig = true; break; } }
        const isK = !trig && !probeQ(1 - G.turn, kres.to, kres.to, false);
        EA[kres.k] = old;
        if (!isK){ dis++; console.log('sl returned non-killer', kres.to); }
      }
    }
    L.H.play(env, m);
  }
}
console.log(JSON.stringify({ n, calls, hits, cands, killers, dis }));
process.exit(0);
