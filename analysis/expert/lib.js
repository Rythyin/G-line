/* ============================================================
   专家难度研究 · 对局驱动库
   ------------------------------------------------------------
   · 可复现随机数（mulberry32）：所有随机性都来自显式 seed
   · 开局随机化：前 OPEN_PLIES 步从「合理候选」里均匀抽取，
     之后双方完全确定。两方共用同一套随机化，不偏袒任何一方。
   · 策略写法："hard" / "hard:1600"（冒号后为毫秒预算覆盖）
     取值：simple / medium / hard / expert
   ============================================================ */
'use strict';
const H = require('./harness.js');

function mulberry32(a){
  return function(){
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function parsePolicy(s){
  if (s && typeof s === 'object') return s;
  const parts = String(s || 'hard').split(':');
  const out = { name: parts[0], budget: parts[1] ? +parts[1] : 0, opts:{}, cap:0 };
  if (parts[2]){
    parts[2].split(';').forEach(kv => {
      const i = kv.indexOf('='); if (i < 0) return;
      const k = kv.slice(0, i), v = kv.slice(i + 1);
      if (k === 'nodeCap'){ out.opts.nodeCap = +v; out.cap = +v; }
      else out.opts[k] = (v === 'true') ? true : (v === 'false') ? false : (isNaN(+v) ? v : +v);
    });
  }
  return out;
}

/* 开局阶段的可选着法：不自杀、不自陷、且朝目标更近或能触发续走 */
function openCandidates(env){
  const { A, G } = env;
  const ms = A.movesAt(G.pos, G.restrict);
  const out = [];
  const tgt = G.T[G.turn], bad = G.T[1 - G.turn];
  const tx = tgt % G.W, ty = (tgt / G.W) | 0;
  const cx = G.pos % G.W, cy = (G.pos / G.W) | 0;
  const d0 = Math.max(Math.abs(cx - tx), Math.abs(cy - ty));
  for (const m of ms){
    if (m.to === bad) continue;
    if (m.to === tgt) { out.push(m); continue; }
    if (A.selfStuckAfter(new Map(G.owner), G.pos, m.to, G.turn, G.prevK)) continue;
    const mx = m.to % G.W, my = (m.to / G.W) | 0;
    const d1 = Math.max(Math.abs(mx - tx), Math.abs(my - ty));
    const trig = A.pathTriggered(G.pos, m.to, m.k, G.turn, G.owner) || A.isBoundary(m.to);
    if (d1 < d0 || trig) out.push(m);
  }
  return out.length ? out : ms.filter(m => m.to !== bad);
}

/* 走一手。返回引擎给出的着法（不落子） */
function choose(env, policy, ctx){
  const { A, G } = env;
  const p = parsePolicy(policy);
  if (typeof p.name === 'function') return p.name(env, ctx);
  G.budgetOverride = p.budget || 0;
  /* 每方独立的桥手开关：任何策略未显式要求就关掉（防止上一方残留） */
  if (typeof A.setBridgeMove === 'function' && p.name !== 'turn'){
    A.setBridgeMove(!!(p.opts && p.opts.bridge));
  }
  if (A.SL_OPTS){ A.SL_OPTS.kill2 = !!(p.opts && p.opts.kill2); A.SL_OPTS.defend = !!(p.opts && p.opts.defend); A.SL_OPTS.qfilter = !!(p.opts && p.opts.qfilter); A.SL_OPTS.exactKiller = !!(p.opts && p.opts.exactKiller); }
  if (p.name === 'safe') return require('./safe_policy.js')(env, p.opts);
  if (p.name === 'turn'){
    if (typeof A.turnThink !== 'function') throw new Error('该页面没有 turnThink');
    if (A.TO_OPTS && p.opts) Object.keys(p.opts).forEach(k => { if (k !== 'nodeCap') A.TO_OPTS[k] = p.opts[k]; });
    return A.turnThink();
  }
  if (p.name === 'expert'){
    if (A.EX_OPTS && p.opts) Object.keys(p.opts).forEach(k => { A.EX_OPTS[k] = p.opts[k]; });
    if (typeof A.expertThink === 'function') return A.expertThink();
    G.diff = 'expert';
    return A.aiThink();
  }
  G.diff = p.name;
  return A.aiThink();
}

/* 打一整局。redPolicy / bluePolicy 为策略字符串。
   返回 {winner, reason, plies, moves, log} */
function playGame(env, redPolicy, bluePolicy, opt){
  const { A, G } = env;
  opt = opt || {};
  const rng = mulberry32(opt.seed || 1);
  H.newMatch(env, {
    size: opt.size || 's', wh: opt.wh, diff: 'hard',
    cover: opt.cover, life: opt.life, lifeLen: opt.lifeLen, lastStand: opt.lastStand
  });
  const openPlies = opt.openPlies === undefined ? 4 : opt.openPlies;
  const log = [], moves = [];
  let guard = 0;
  while (G.winner === null && guard < (opt.maxPlies || 1500)){
    const side = G.turn;
    let m = null;
    if (G.ply < openPlies){
      const cs = openCandidates(env);
      m = cs[Math.floor(rng() * cs.length)];
    } else {
      const t0 = performance.now();
      m = choose(env, side === 0 ? redPolicy : bluePolicy, { G, A, rng });
      log.push({ ply:G.ply, side, ms:performance.now() - t0 });
    }
    if (!m) break;
    moves.push({ from:G.pos, to:m.to, side, chain:G.chain });
    H.play(env, m);
    guard++;
  }
  return {
    winner: G.winner, reason: G.reason, plies: G.ply, log, moves,
    cfg: { size: opt.size || 's', W: G.W, H: G.H, cover: !!G.cover, life: !!G.life, lastStand: !!G.lastStand }
  };
}

module.exports = { H, mulberry32, openCandidates, parsePolicy, choose, playGame };
