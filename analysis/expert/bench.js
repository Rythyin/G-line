/* ============================================================
   局面级基准：同局面、同裁判、确定性比较各引擎的选着质量
   ------------------------------------------------------------
   用法：node bench.js <sheet.json> <maxPositions> <refDepth> <budgetMs> [engineSpec ...]
     engineSpec: hard | hard:800 | expert | expert:800 | expert:800;key=val;...
   裁判：落子后 aiProbeDepth(refDepth)（确定性、不按时间截断）给出走子方视角分数。
   输出每个引擎的：平均裁判分、中位数、最优率（达到该局面最高分的比例）。
   ============================================================ */
'use strict';
const fs = require('fs');
const path = require('path');
const L = require('./lib.js');

const SHEET = process.argv[2] || 'out/baseline_hard_hard_s.json';
const MAXPOS = +(process.argv[3] || 24);
const REFD = +(process.argv[4] || 4);
const SPECS = process.argv.slice(5);
if (!SPECS.length) SPECS.push('hard:800', 'expert:800');

const env = L.H.load(process.env.GLINE_HTML || path.join(__dirname, 'index.proto.html'));
const { A, G } = env;
const data = JSON.parse(fs.readFileSync(path.join(__dirname, SHEET), 'utf8'));

/* 采样安静决策点 */
function collect(){
  const out = [];
  for (const g of data.games){
    if (!g.moves) continue;
    L.H.newMatch(env, { size:data.size || 's', cover:data.cover, life:data.life, lastStand:data.lastStand });
    for (let i = 0; i < g.moves.length; i++){
      const lg = A.movesAt(G.pos, G.restrict).find(x => x.to === g.moves[i].to);
      if (!lg) break;
      if (G.chain === 0 && G.ply >= 8 && G.ply <= 110 && G.ply % 9 < 2 && out.length < MAXPOS){
        out.push({ seed:g.seed, idx:i, ply:G.ply, turn:G.turn, moves:g.moves.slice(0, i).map(x => x.to) });
      }
      L.H.play(env, lg);
    }
    if (out.length >= MAXPOS) break;
  }
  return out;
}
const positions = collect();
console.log('基准局面', positions.length, '裁判深度', REFD);

function loadPos(p){
  L.H.newMatch(env, { size:data.size || 's', cover:data.cover, life:data.life, lastStand:data.lastStand });
  for (let i = 0; i < p.moves.length; i++){
    const lg = A.movesAt(G.pos, G.restrict).find(x => x.to === p.moves[i]);
    if (!lg) throw new Error('replay fail ' + p.seed + '@' + i);
    L.H.play(env, lg);
  }
}

/* 落子后裁判：走子方视角（若走子方已赢/输直接返回） */
function referee(mover){
  if (G.winner !== null){
    if (G.winner === -1) return 0;
    return (G.winner === mover) ? 900000 : -900000;
  }
  const r = A.aiProbeDepth(REFD);
  const moverNow = G.moves[G.moves.length - 1].turn;
  return (G.turn === moverNow) ? r.score : -r.score;
}

function parseSpec(s){
  const [name, rest] = s.split(':');
  const opt = {};
  if (rest){
    const b = rest.split(';')[0]; if (b) opt.budget = +b;
    rest.split(';').slice(1).forEach(kv => { const [k, v] = kv.split('='); opt[k] = v === 'true' ? true : v === 'false' ? false : +v; });
  }
  return { name, opt };
}

function think(spec){
  const { name, opt } = spec;
  if (name === 'hard'){ G.diff = 'hard'; G.budgetOverride = opt.budget || 800; return A.aiThink(); }
  if (name === 'turn'){
    if (typeof A.turnThink !== 'function') throw new Error('no turnThink');
    const TO = A.TO_OPTS || (A.TO_OPTS = {});
    const saved = JSON.parse(JSON.stringify(TO));
    Object.keys(opt).forEach(k => { if (k !== 'budget') TO[k] = opt[k]; });
    G.budgetOverride = opt.budget || 800;
    const m = A.turnThink();
    Object.keys(saved).forEach(k => { TO[k] = saved[k]; });
    return m;
  }
  if (name === 'turn2'){
    if (typeof A.turn2Think !== 'function') throw new Error('no turn2Think');
    const TO2 = A.TO2_OPTS || (A.TO2_OPTS = {});
    const saved = JSON.parse(JSON.stringify(TO2));
    Object.keys(opt).forEach(k => { if (k !== 'budget') TO2[k] = opt[k]; });
    G.budgetOverride = opt.budget || 800;
    const m = A.turn2Think();
    Object.keys(saved).forEach(k => { TO2[k] = saved[k]; });
    return m;
  }
  if (name === 'expert'){
    if (typeof A.expertThink !== 'function') throw new Error('no expertThink');
    const EX = A.EX_OPTS || (A.EX_OPTS = {});
    const saved = JSON.parse(JSON.stringify(EX));
    Object.keys(opt).forEach(k => { if (k !== 'budget') EX[k] = opt[k]; });
    G.budgetOverride = opt.budget || 800;
    const m = A.expertThink();
    Object.keys(saved).forEach(k => { EX[k] = saved[k]; });
    return m;
  }
  throw new Error('unknown engine ' + name);
}

const results = {};
for (const sp of SPECS){
  const spec = parseSpec(sp);
  const vals = []; const t0 = Date.now(); const used = [];
  for (const p of positions){
    loadPos(p);
    const mover = G.turn;
    const m = think(spec);
    if (!m){ vals.push(-900000); used.push(null); continue; }
    L.H.play(env, m);
    vals.push(referee(mover));
    used.push(m.to);
  }
  results[sp] = { vals, used, ms: Date.now() - t0 };
  const v = vals.slice().sort((a, b) => a - b);
  console.log(sp.padEnd(26), 'mean', (vals.reduce((a, b) => a + b, 0) / vals.length).toFixed(1).padStart(8),
              'median', String(v[v.length >> 1]).padStart(7), 'sec', ((Date.now() - t0) / 1000).toFixed(0));
}

/* 最优率：逐局面取各引擎最高分（A 视点） */
const specs = Object.keys(results);
const bestCount = {}; specs.forEach(s => bestCount[s] = 0);
let diffCount = 0, n = positions.length;
for (let i = 0; i < n; i++){
  const best = Math.max(...specs.map(s => results[s].vals[i]));
  specs.forEach(s => { if (results[s].vals[i] === best) bestCount[s]++; });
  const set = new Set(specs.map(s => results[s].used[i]));
  if (set.size > 1) diffCount++;
}
console.log('\n逐局面最高分命中（含并列）：');
specs.forEach(s => console.log('  ' + s.padEnd(26), bestCount[s] + '/' + n));
console.log('各引擎着法不完全相同的局面数:', diffCount + '/' + n);
const out = { sheet:SHEET, refDepth:REFD, positions:positions.map(p => ({ seed:p.seed, idx:p.idx, ply:p.ply })), specs, results };
fs.writeFileSync(path.join(__dirname, 'out', 'bench_result.json'), JSON.stringify(out));
