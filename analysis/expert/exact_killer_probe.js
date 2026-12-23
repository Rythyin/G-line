'use strict';
/* 精确 killer 机会盘点：立即安静候选 e，走后对手状态 exactQ=false ⇒ 我方两步内必胜 */
const fs = require('fs');
const L = require('./lib.js');
const C = require('./safeland_core.js');
const Q = require('./qopt_lib.js');
const env = L.H.load();
const { A, G } = env;
const FILE = process.argv[2] || 'out/baseline_hard_hard_s.json';
const data = JSON.parse(fs.readFileSync(__dirname + '/' + FILE, 'utf8'));
const N = G.N;
const EA = C.makeEA(G);
const b0 = Q.mkBuf(G), b1 = Q.mkBuf(G);
const S_t = new Uint8Array(N), Aflag = new Uint8Array(N);
const S_o = new Uint8Array(N), G_o = new Uint8Array(N);
const W0 = new Uint8Array(N), W1 = new Uint8Array(N);
const isB = v => C.isB(G, v), along = (a,b) => C.along(G, a, b);

/* 精确 Q：移到当前 EA 下 mover 是否有「胜或安全出口」 */
function exactQ(mover, pos, anchor, restrict, cap){
  const tgt = G.T[mover], bad = G.T[1 - mover], o = 1 - mover;
  C.buildS(G, EA, mover, S_t);
  for (let v = 0; v < N; v++) Aflag[v] = S_t[v];
  if (anchor >= 0) Aflag[anchor] = 1;
  /* 对手 S_o 固定：只由边界 + o 边决定 */
  C.buildS(G, EA, o, S_o);
  let nodes = 0, aborted = false;

  /* 对手 W（EA 当前，含未来 trail 边）写到 Wdst */
  function oppW(Wdst){
    /* winTable 会重写 S？传 S_o 与 Good 缓冲 */
    C.winTable(G, EA, o, S_o, Wdst, G_o);
  }
  function safeExitNow(u){
    oppW(W0);
    const nb = G.NB[u];
    for (let i = 0; i < nb.length; i++){
      const v = nb[i].to, k = nb[i].k;
      if (EA[k] !== -1) continue;
      if (v === bad) continue;
      if (isB(u) && along(u, v)) continue;
      if (v === tgt) return true;
      if (Aflag[v]) continue;
      if (W0[v] === 0) return true;
      EA[k] = mover;
      oppW(W1);
      const ok = (W1[v] === 0);
      EA[k] = -1;
      if (ok) return true;
    }
    return false;
  }
  function optimisticPossible(u){
    const vis = new Uint8Array(N), q = [u]; vis[u] = 1;
    for (let h = 0; h < q.length; h++){
      const x = q[h], nb = G.NB[x];
      for (let i = 0; i < nb.length; i++){
        const v = nb[i].to, k = nb[i].k;
        if (EA[k] !== -1) continue;
        if (isB(x) && along(x, v)) continue;
        if (v === bad) continue;
        if (v === tgt) return true;
        if (Aflag[v] && !vis[v]){ vis[v] = 1; q.push(v); }
      }
    }
    const bl = [];
    for (let x = 0; x < N; x++){
      if (!vis[x]) continue;
      const nb = G.NB[x];
      for (let i = 0; i < nb.length; i++){
        const y = nb[i].to, k = nb[i].k;
        if (y < x) continue;
        if (EA[k] !== -1) continue;
        if (!vis[y]) continue;
        EA[k] = mover; bl.push(k);
      }
    }
    oppW(W0);
    let possible = false;
    for (let h = 0; h < q.length && !possible; h++){
      const x = q[h], nb = G.NB[x];
      for (let i = 0; i < nb.length; i++){
        const v = nb[i].to, k = nb[i].k;
        if (EA[k] !== -1) continue;
        if (v === bad) continue;
        if (v === tgt){ possible = true; break; }
        if (Aflag[v]) continue;
        if (isB(x) && along(x, v)) continue;
        if (W0[v] === 0){ possible = true; break; }
        EA[k] = mover;
        oppW(W1);
        const ok = (W1[v] === 0);
        EA[k] = -1;
        if (ok){ possible = true; break; }
      }
    }
    for (let i = 0; i < bl.length; i++) EA[bl[i]] = -1;
    return possible;
  }
  function dfs(u, isRoot){
    nodes++;
    if (nodes > cap){ aborted = true; return false; }
    if (safeExitNow(u)) return true;
    if (aborted) return false;
    const nb = G.NB[u];
    for (let i = 0; i < nb.length; i++){
      const v = nb[i].to, k = nb[i].k;
      if (EA[k] !== -1) continue;
      if (!Aflag[v]) continue;
      if (v === bad) continue;
      if (v === tgt) return true;
      if (isB(u) && along(u, v)) continue;
      EA[k] = mover;
      if (optimisticPossible(v) && dfs(v, false)){ EA[k] = -1; return true; }
      EA[k] = -1;
      if (aborted) return false;
    }
    return false;
  }
  const ok = dfs(pos, true);
  return { ok, nodes, aborted };
}

function isQuiet(mover, to, k){
  if (isB(to)) return false;
  for (const x of G.NB[to]) if (x.k !== k && EA[x.k] === mover) return false;
  return true;
}
const agg = { decisions:0, statesExactK:0, statesExactKWin:0, statesQoptK:0, statesQoptKWin:0,
  chosenExactK:0, chosenExactKWin:0, extraKStates:0, extraKWin:0, callsExact:0, exactTrue:0, exactFalse:0,
  totalNodes:0, maxNodes:0, aborted:0 };
const samples = [];
const t0 = Date.now();
for (const g of data.games){
  if (g.winner === null || g.winner < 0) continue;
  L.H.newMatch(env, { size: data.size || 's' });
  let anchor = G.pos;
  for (let i = 0; i < g.moves.length; i++){
    if (G.winner !== null) break;
    if (G.chain === 0) anchor = G.pos;
    const mover = G.turn, rec = g.moves[i];
    const ms = A.movesAt(G.pos, G.restrict);
    const m = ms.find(x => x.to === rec.to); if (!m) break;
    if (G.ply >= 4){
      Q.loadEA(G, EA, G.owner);
      const moverWin = (g.winner === mover);
      agg.decisions++;
      let qoptK = null, exactK = null, extra = false;
      for (const c of ms){
        if (c.to === G.T[1 - mover]) continue;
        if (!isQuiet(mover, c.to, c.k) || c.to === G.T[mover]) continue;
        const old = EA[c.k]; EA[c.k] = mover;
        /* Q_pess check of opponent */
        const oppP = Q.qoptState(G, EA, 1 - mover, c.to, c.to, false, b1);
        let doomedQopt = false, doomedExact = false;
        if (!oppP.win){
          if (oppP.safeOpt === 0) doomedQopt = true;
          else if (oppP.safeP === 0){
            /* 窄带：精确计算 */
            agg.callsExact++;
            const r = exactQ(1 - mover, c.to, c.to, false, 30000);
            agg.totalNodes += r.nodes; if (r.nodes > agg.maxNodes) agg.maxNodes = r.nodes;
            if (r.aborted) agg.aborted++;
            if (r.ok) agg.exactTrue++; else agg.exactFalse++;
            if (!r.ok){ doomedExact = true; }
          }
        }
        EA[c.k] = old;
        if (doomedQopt && !qoptK) qoptK = c;
        if ((doomedQopt || doomedExact) && !exactK){ exactK = c; if (!doomedQopt) extra = true; }
      }
      if (qoptK){ agg.statesQoptK++; if (moverWin) agg.statesQoptKWin++; }
      if (exactK){
        agg.statesExactK++; if (moverWin) agg.statesExactKWin++;
        if (extra){ agg.extraKStates++; if (moverWin) agg.extraKWin++; }
        const chosen = (m.to === exactK.to && m.k === exactK.k);
        if (chosen){ agg.chosenExactK++; if (moverWin) agg.chosenExactKWin++; }
        if (samples.length < 25) samples.push({ seed:g.seed, ply:G.ply, chain:G.chain, exactTo:exactK.to, chosen:m.to, chosenIsK:chosen, extra, moverWin });
      }
    }
    L.H.play(env, m);
  }
}
agg.sec = ((Date.now() - t0) / 1000).toFixed(1);
console.log(JSON.stringify(agg, null, 1));
console.log(JSON.stringify(samples));
process.exit(0);
