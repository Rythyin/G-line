'use strict';
/* 桥点探针 v1：在「桥点存在且预备边可走」的局面里，逐候选用裁判评分
   （aiProbeDepth 固定深度，确定性）比较：走桥 / 走进陷阱点 / AI 实际选择。
   每个候选都从干净局面重放，避免落子污染。 */
const L = require('./lib.js');
const env = L.H.load();
const { A, G } = env;
const data = require('./out/baseline_hard_hard_s.json');
const xy = v => '(' + (v % G.W) + ',' + ((v / G.W) | 0) + ')';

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
function refFrom(seed, at, to, depth){
  if (!replay(seed, at)) return null;
  const turn = G.turn;
  const m = A.movesAt(G.pos, G.restrict).find(x => x.to === to);
  if (!m) return null;
  L.H.play(env, m);
  if (G.winner !== null) return (G.winner === turn) ? 900000 : -900000;
  const r = A.aiProbeDepth(depth);
  return (G.turn === turn) ? r.score : -r.score;
}

const cases = [];
for (const g of data.games){
  L.H.newMatch(env, { size:'s' });
  for (let i = 0; i < g.moves.length; i++){
    const lg = A.movesAt(G.pos, G.restrict).find(x => x.to === g.moves[i].to);
    if (!lg) break;
    if (G.chain === 0 && G.ply >= 6){
      const bm = A.bridgePointMap();
      const pts = (G.turn === 0 ? bm.r : bm.b) || [];
      if (pts.length){
        const cutMap = new Map();
        for (const p of pts) for (const k of (p.cuts || [])){
          if (!cutMap.has(k)) cutMap.set(k, []);
          cutMap.get(k).push(p.v);
        }
        const ms = A.movesAt(G.pos, G.restrict);
        const cuts = ms.filter(m => cutMap.has(m.k));
        if (cuts.length) cases.push({ seed:g.seed, ply:i, turn:G.turn, pos:G.pos,
          cuts:cuts.map(m => ({to:m.to,k:m.k,v:cutMap.get(m.k)})),
          pts:pts.map(p => ({v:p.v,d:p.d})), played:lg.to, playedK:lg.k });
      }
    }
    L.H.play(env, lg);
  }
}
console.log('桥-割候选局面数:', cases.length);
const REFD = 3;
for (const c of cases){
  console.log('\n=== seed', c.seed, 'ply', c.ply, 'turn', c.turn, 'pos', xy(c.pos), 'AI实际走', xy(c.played), '===');
  replay(c.seed, c.ply);
  const ms = A.movesAt(G.pos, G.restrict).map(m => m.to);
  const vals = {};
  for (const to of ms) vals[to] = refFrom(c.seed, c.ply, to, REFD);
  const sorted = ms.slice().sort((a, b) => vals[b] - vals[a]);
  const best = sorted[0];
  const cutVals = c.cuts.map(x => ({ to:x.to, v: x.v, val: vals[x.to] }));
  console.log('  走桥候选:', cutVals.map(x => xy(x.to) + '→val ' + x.val + ' (trap ' + x.v.map(xy).join(',') + ')').join('  '));
  console.log('  裁判最佳:', xy(best), vals[best], '| AI 实际:', xy(c.played), vals[c.played], '| 最佳是否桥:', cutVals.some(x => x.to === best));
  console.log('  前5:', sorted.slice(0, 5).map(t => xy(t) + ':' + vals[t]).join(' '));
}
