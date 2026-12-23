/* ============================================================
   决策点数据集：从已存对局（含逐手 moves）提取「安静换手后的决策点」特征与标签
   ------------------------------------------------------------
   对每个「轮到某方、且不在连锁中」的决策点，记录：
     label = 该方最终是否获胜
     特征见 features()
   输出 out/dataset.json，供 fit_logit.js 拟合胜率模型。
   ============================================================ */
'use strict';
const fs = require('fs');
const path = require('path');
const L = require('./lib.js');

const FILES = process.argv.slice(2).filter(a => !a.startsWith('--'));
const OUT = path.join(__dirname, 'out', 'dataset.json');
const env = L.H.load(process.env.GLINE_HTML || path.join(__dirname, 'index.proto.html'));
const { A, G } = env;

function cheb(a, b){
  const ax = a % G.W, ay = (a / G.W) | 0, bx = b % G.W, by = (b / G.W) | 0;
  return Math.max(Math.abs(ax - bx), Math.abs(ay - by));
}

function features(side){
  const opp = 1 - side;
  A.buildTables(); A.syncSearch();
  const d = A.computeVRT(G.owner, side, 60), wo = A.computeVRT(G.owner, opp, 60);
  const dw = A.exWinForTest(side), dwo = A.exWinForTest(opp);
  const cnt = t => { let c = 0; for (let v = 0; v < G.N; v++) if (t[v] > 0) c++; return c; };
  const ms = A.movesAt(G.pos, G.restrict);
  const bad = G.T[opp], tgt = G.T[side];
  let mob = 0, safe = 0, unsafe = 0, trig = 0;
  for (const m of ms){
    if (m.to === bad) continue;
    mob++;
    if (m.to === tgt){ safe++; continue; }
    const tr = A.pathTriggered(G.pos, m.to, m.k, side, G.owner) || A.isBoundary(m.to);
    if (tr){ trig++; continue; }
    const old = G.owner.get(m.k); G.owner.set(m.k, side);
    const w2 = A.computeVRT(G.owner, opp, 60);
    if (old === undefined) G.owner.delete(m.k); else G.owner.set(m.k, old);
    if (w2[m.to] <= 0) safe++; else unsafe++;
  }
  /* BFS 距离（自由边） */
  const dist = A.distancesFrom(G.pos, G.owner);
  const dMe = dist[tgt], dOp = dist[bad];
  /* 己方/对方边在各自目标附近的“牙”数：端点在目标周围 3 格内且属于 side 的边数 */
  let teethNearOppTgt = 0, teethNearMyTgt = 0;
  const countTeeth = (t) => {
    const c = new Array(G.N).fill(0);
    G.NB[t].forEach(m => { const e = G.owner.get(m.k); if (e === 0 || e === 1) c[e]++; });
    return c;
  };
  /* 己方落在对手目标邻域的边数（敌方牙）/ 敌方落在其目标邻域的边数 */
  let myTeeth = 0, oppTeeth = 0;
  G.owner.forEach((c, k) => {
    const a = Math.floor(k / G.N), b = k % G.N;
    if (c === side){
      if (cheb(a, tgt) <= 2 || cheb(b, tgt) <= 2) myTeeth++;
    } else {
      if (cheb(a, bad) <= 2 || cheb(b, bad) <= 2) oppTeeth++;
    }
  });
  return {
    f_ddiff: (dOp < 0 ? 20 : dOp) - (dMe < 0 ? -20 : dMe) * 0,  // placeholder replaced below
    dMe, dOp, mob, safe, unsafe, trig,
    wMe: cnt(d), wOpp: cnt(wo), wMeN: cnt(dw), wOppN: cnt(dwo),
    posInWMe: dw[G.pos] > 0 ? 1 : 0, posInWOpp: dwo[G.pos] > 0 ? 1 : 0,
    myTeeth, oppTeeth, edgesMe: G.owner.size, ply: G.ply
  };
}

/* 特征向量（固定顺序） */
const NAMES = ['dOp-dMe', 'ddiffClamp', 'mob', 'safe', 'unsafe', 'trig', 'safeFrac',
               'logWme', 'logWopp', 'wDiff', 'myTeeth', 'oppTeeth', 'teethDiff',
               'logEdges', 'plyNorm', 'dMeDead', 'dOpDead', 'inWme', 'inWopp'];
function vec(f){
  const dMe = f.dMe < 0 ? 24 : f.dMe, dOp = f.dOp < 0 ? 24 : f.dOp;
  const m = f.mob || 1;
  return [
    dOp - dMe,
    Math.max(-12, Math.min(12, dOp - dMe)),
    m,
    f.safe, f.unsafe, f.trig, f.safe / m,
    Math.log(1 + f.wMe), Math.log(1 + f.wOpp),
    Math.log((1 + f.wMe) / (1 + f.wOpp)),
    f.myTeeth, f.oppTeeth, f.myTeeth - f.oppTeeth,
    Math.log(1 + f.edgesMe), f.ply / 200,
    f.dMe < 0 ? 1 : 0, f.dOp < 0 ? 1 : 0,
    f.posInWMe, f.posInWOpp
  ];
}

const rows = [];
for (const file of FILES){
  const data = JSON.parse(fs.readFileSync(path.join(__dirname, file), 'utf8'));
  if (!data.games || !data.games[0] || !data.games[0].moves) { console.log('skip (no moves)', file); continue; }
  for (const g of data.games){
    if (g.winner === null || g.winner < 0 || !g.moves) continue;
    L.H.newMatch(env, { size:data.size || 's', cover:data.cover, life:data.life, lastStand:data.lastStand });
    const N = g.moves.length;
    for (let i = 0; i < N; i++){
      const lg = A.movesAt(G.pos, G.restrict).find(x => x.to === g.moves[i].to);
      if (!lg) break;
      const mover = G.turn;
      if (G.chain === 0 && G.ply >= 6 && G.ply <= 150){
        const f = features(mover);
        rows.push({ file, seed:g.seed, ply:G.ply, side:mover, win:(mover === g.winner) ? 1 : 0, f, x:vec(f) });
      }
      L.H.play(env, lg);
    }
  }
}
fs.writeFileSync(OUT, JSON.stringify({ NAMES, rows }));
const winRate = rows.reduce((s, r) => s + r.win, 0) / rows.length;
console.log('决策点', rows.length, '先手方胜率', winRate.toFixed(3));
