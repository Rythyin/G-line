'use strict';
/* 收集「桥割可走」局面并给每个候选打裁判分（固定深度确定性） */
const fs = require('fs');
const L = require('./lib.js');
const env = L.H.load();
const { A, G } = env;
const data = require('./out/baseline_hard_hard_s.json');
const xy = v => '(' + (v % G.W) + ',' + ((v / G.W) | 0) + ')';
const REFD = 3;

function replay(seed, at){
  L.H.newMatch(env, { size:'s' });
  const g = data.games.find(x => x.seed === seed);
  for (let i = 0; i < at; i++){
    const lg = A.movesAt(G.pos, G.restrict).find(x => x.to === g.moves[i].to);
    if (!lg) return false;
    L.H.play(env, lg);
  }
  return G.winner === null;
}
function refAt(seed, at, to){
  if (!replay(seed, at)) return null;
  const turn = G.turn;
  const m = A.movesAt(G.pos, G.restrict).find(x => x.to === to);
  if (!m) return null;
  L.H.play(env, m);
  if (G.winner !== null) return (G.winner === turn) ? 900000 : -900000;
  const r = A.aiProbeDepth(REFD);
  return (G.turn === turn) ? r.score : -r.score;
}

const cases = [];
for (const g of data.games){
  L.H.newMatch(env, { size:'s' });
  for (let i = 0; i < g.moves.length; i++){
    const lg = A.movesAt(G.pos, G.restrict).find(x => x.to === g.moves[i].to);
    if (!lg) break;
    if (G.chain === 0 && G.ply >= 6){
      const rOwn = A.computeBridgePoints(G.owner, G.turn, 24, 80);
      const rOpp = A.computeBridgePoints(G.owner, 1 - G.turn, 24, 80);
      const ownPts = rOwn.pts || [], oppPts = rOpp.pts || [];
      if (ownPts.length || oppPts.length){
        const ownCuts = new Set(); for (const p of ownPts) for (const k of (p.cuts || [])) ownCuts.add(k);
        const oppCuts = new Set(); for (const p of oppPts) for (const k of (p.cuts || [])) oppCuts.add(k);
        const ms = A.movesAt(G.pos, G.restrict);
        const legalOwn = ms.filter(m => ownCuts.has(m.k)).map(m => m.to);
        const legalOpp = ms.filter(m => oppCuts.has(m.k)).map(m => m.to);
        if (legalOwn.length || legalOpp.length){
          cases.push({ seed:g.seed, ply:i, turn:G.turn, pos:G.pos, played:lg.to,
            ownPts:ownPts.length, oppPts:oppPts.length,
            legalOwn, legalOpp });
        }
      }
    }
    L.H.play(env, lg);
  }
}
console.log('cases', cases.length);
const xyL = a => a.map(xy).join(',');
for (const c of cases){
  replay(c.seed, c.ply);
  const ms = A.movesAt(G.pos, G.restrict).map(m => m.to);
  const vals = {};
  for (const to of ms) vals[to] = refAt(c.seed, c.ply, to);
  const sorted = ms.slice().sort((a, b) => vals[b] - vals[a]);
  console.log(JSON.stringify({ seed:c.seed, ply:c.ply, turn:c.turn, pos:xy(c.pos), played:xy(c.played),
    playedVal:vals[c.played], best:xy(sorted[0]), bestVal:vals[sorted[0]],
    legalOwn:xyL(c.legalOwn), ownVals:c.legalOwn.map(t => vals[t]),
    legalOpp:xyL(c.legalOpp), oppVals:c.legalOpp.map(t => vals[t]) }));
}
