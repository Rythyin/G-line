'use strict';
/* 桥点频率扫描：在既有对局（所有 ply，含连锁）上统计
   · 当前方存在桥点（cuts 非空）的局面比例
   · 预备边合法的局面
   · 每步 computeBridgePoints 的耗时（计时用 turn 单方） */
const L = require('./lib.js');
const env = L.H.load();
const { A, G } = env;
const data = require('./out/baseline_hard_hard_s.json');
let tot = 0, hasPts = 0, legalCut = 0, quietHas = 0, quietTot = 0, chainHas = 0, chainTot = 0;
let msSum = 0, msMax = 0, cut = 0;
for (const g of data.games){
  L.H.newMatch(env, { size:'s' });
  for (let i = 0; i < g.moves.length; i++){
    const lg = A.movesAt(G.pos, G.restrict).find(x => x.to === g.moves[i].to);
    if (!lg) break;
    const t0 = process.hrtime.bigint();
    const r = A.computeBridgePoints(G.owner, G.turn, 24, 80);
    const ms = Number(process.hrtime.bigint() - t0) / 1e6;
    msSum += ms; if (ms > msMax) msMax = ms; if (r.cut) cut++;
    tot++;
    const pts = r.pts || [];
    if (G.chain === 0){ quietTot++; if (pts.length){ quietHas++; } } else { chainTot++; if (pts.length){ chainHas++; } }
    if (pts.length){
      hasPts++;
      const cuts = new Set();
      for (const p of pts) for (const k of (p.cuts || [])) cuts.add(k);
      const ms2 = A.movesAt(G.pos, G.restrict);
      if (ms2.some(m => cuts.has(m.k))) legalCut++;
    }
    L.H.play(env, lg);
  }
}
console.log('plies', tot, 'bridge-point positions', hasPts, (hasPts/tot*100).toFixed(1)+'%',
  '| legal cut playable', legalCut, '| quiet:', quietHas+'/'+quietTot, 'chain:', chainHas+'/'+chainTot);
console.log('computeBridgePoints ms avg', (msSum/tot).toFixed(2), 'max', msMax.toFixed(1), 'capHit', cut);
