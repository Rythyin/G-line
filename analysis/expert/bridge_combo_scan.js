'use strict';
/* 桥组合扫描：存在「桥割 → 同回合交付陷阱」的两步连招吗？
   · 合法桥割 = 当前着法里 edgeKey ∈ 己方桥点 cuts 的那些
   · 桥割后若触发（同回合续走），检查此时 vrtFindTrapMove 能否找到真陷阱交付
   统计 quiet / chain 两类的可用频率。 */
const fs = require('fs');
const L = require('./lib.js');
const env = L.H.load();
const { A, G } = env;
const files = ['out/baseline_hard_hard_s.json','out/final_official_expert1600_vs_hard800_64.json','out/proto20_turn1600_fixed_32.json'];
const res = { quiet:{cut:0, combo:0, tot:0}, chain:{cut:0, combo:0, tot:0} };
const samples = [];
for (const f of files){
  const data = JSON.parse(fs.readFileSync(f, 'utf8'));
  for (const g of data.games){
    L.H.newMatch(env, { size:'s' });
    for (let i = 0; i < g.moves.length; i++){
      const lg = A.movesAt(G.pos, G.restrict).find(x => x.to === g.moves[i].to);
      if (!lg) break;
      const kind = G.chain === 0 ? 'quiet' : 'chain';
      res[kind].tot++;
      if (G.ply >= 4){
        const rO = A.computeBridgePoints(G.owner, G.turn, 24, 25);
        if (!rO.cut && (rO.pts||[]).length){
          const cO = new Set(); for (const p of rO.pts) for (const k of (p.cuts||[])) cO.add(k);
          if (cO.size){
            const ms = A.movesAt(G.pos, G.restrict);
            const legal = ms.filter(m => cO.has(m.k));
            if (legal.length){
              res[kind].cut++;
              // 对每个合法桥割，模拟：画边 → 是否触发 → 若续走，vrtFindTrapMove 能否交付
              let comboAny = false;
              const oldPos = G.pos, oldRestrict = G.restrict;
              for (const m of legal){
                const prev = G.owner.get(m.k);
                G.owner.set(m.k, G.turn);
                const pT = A.pathTriggered(oldPos, m.to, m.k, G.turn, G.owner);
                const bT = A.isBoundary(m.to);
                if (pT || bT){
                  G.pos = m.to; G.restrict = bT;
                  let tm = null;
                  try { tm = A.vrtFindTrapMove(G.owner, G.turn, 24); } catch(e){}
                  G.pos = oldPos; G.restrict = oldRestrict;
                  if (tm){ comboAny = true; if (samples.length < 20) samples.push({seed:g.seed, ply:i, kind, cut:m.to, deliver:tm.to}); }
                }
                if (prev === undefined) G.owner.delete(m.k); else G.owner.set(m.k, prev);
              }
              if (comboAny) res[kind].combo++;
            }
          }
        }
      }
      L.H.play(env, lg);
    }
  }
}
console.log(JSON.stringify(res));
for (const s of samples) console.log(JSON.stringify(s));
