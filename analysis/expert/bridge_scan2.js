'use strict';
/* 多文件扫描：桥点频率、合法桥割、以及「差一步桥」的位置、耗时 */
const fs = require('fs');
const L = require('./lib.js');
const env = L.H.load();
const { A, G } = env;
const files = ['out/baseline_hard_hard_s.json','out/final_official_expert1600_vs_hard800_64.json','out/proto20_turn1600_fixed_32.json'];
let tot = 0, hasPts = 0, legalCut = 0, quietTot = 0, quietHas = 0, chainTot = 0, chainHas = 0, msSum = 0, msMax = 0, cut = 0;
let bridgeCutPts = 0, anyCut = 0;
for (const f of files){
  const data = JSON.parse(fs.readFileSync(f, 'utf8'));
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
      if (G.chain === 0){ quietTot++; if (pts.length) quietHas++; } else { chainTot++; if (pts.length) chainHas++; }
      if (pts.length){
        hasPts++;
        const cuts = new Set();
        for (const p of pts) for (const k of (p.cuts || [])) cuts.add(k);
        if (cuts.size) anyCut++;
        const ms2 = A.movesAt(G.pos, G.restrict);
        if (ms2.some(m => cuts.has(m.k))) legalCut++;
      }
      L.H.play(env, lg);
    }
  }
}
console.log('files', files.length, 'plies', tot, 'with bridge pts', hasPts, (hasPts/tot*100).toFixed(1)+'%', '| with cuts', anyCut, '| legal cut', legalCut);
console.log('quiet', quietHas+'/'+quietTot, 'chain', chainHas+'/'+chainTot);
console.log('ms avg', (msSum/tot).toFixed(2), 'max', msMax.toFixed(1), 'capHit', cut);
