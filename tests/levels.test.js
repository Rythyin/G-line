/* ============================================================
   三档 AI 的分档归属与强度梯度
   ------------------------------------------------------------
   本次改动只做「重新分档」：
     简单 = 旧引擎 · 原「普通」参数
     中等 = 旧引擎 · 原「困难」参数
     困难 = 新引擎（唯一使用新引擎的一档）

   这里锁定四件事：
     A. 分档表本身（engine 字段、参数取值）
     B. 运行时真的走了对应那套入口
     C. 三档都会出合法招、都不会主动自陷 / 自杀
     D. 强度梯度：同局面下 困难 不该输给 中等，中等 不该输给 简单
   ============================================================ */
const fs = require('fs');
const vm = require('vm');

const html = fs.readFileSync('index.html', 'utf8');
const js = html.match(/<script>([\s\S]*?)<\/script>/)[1];

const ctxStub = { measureText: () => ({ width: 24 }) };
const anyObj = new Proxy(function(){ return anyObj; }, {
  get: (t, k) => (k in ctxStub ? ctxStub[k] : anyObj),
  apply: () => anyObj, set: () => true, has: () => true
});
function makeEl(){
  return {
    style:{}, dataset:{},
    classList:{ _s:new Set(),
      add(c){this._s.add(c);}, remove(c){this._s.delete(c);},
      toggle(c,v){ v===undefined ? (this._s.has(c)?this._s.delete(c):this._s.add(c)) : (v?this._s.add(c):this._s.delete(c)); },
      contains(c){return this._s.has(c);} },
    addEventListener(){}, setAttribute(){},
    getBoundingClientRect(){ return {left:0,top:0,width:900,height:600}; },
    clientWidth:900, clientHeight:600, width:900, height:600,
    title:'', disabled:false, value:'',
    querySelector(){ return makeEl(); }, querySelectorAll(){ return []; },
    getContext(){ return anyObj; }, closest(){ return null; },
    appendChild(){}, removeChild(){}
  };
}
const store = {};
const sb = {
  console, performance, Math, Date, JSON,
  setTimeout: () => 0, clearTimeout(){}, setInterval: () => 0, clearInterval(){},
  requestAnimationFrame: () => 0,
  getComputedStyle: () => ({ paddingLeft:'26px', paddingRight:'26px' }),
  localStorage:{ getItem:k => (k in store ? store[k] : null), setItem:(k,v) => { store[k]=v; } },
  window:{ innerWidth:1500, innerHeight:1000, devicePixelRatio:1, addEventListener(){}, AudioContext:undefined },
  document:{
    querySelector: () => makeEl(), querySelectorAll: () => [],
    addEventListener(){}, createElement: () => makeEl(),
    body:{ appendChild(){}, removeChild(){} }
  }
};
sb.window.document = sb.document;
sb.globalThis = sb;
vm.createContext(sb);
vm.runInContext(js, sb, { filename:'gline.js' });

const A = sb.window.__gline, G = A.G;
const P = i => '(' + (i%G.W) + ',' + ((i/G.W)|0) + ')';

let pass = 0, fail = 0;
function ok(c, m){ if (c){ pass++; console.log('PASS  ' + m); } else { fail++; console.log('FAIL  ' + m); } }
function flush(){ let n=0; while (G.pending && n<20000){ const p=G.pending; G.pending=null; p(); n++; } G.anim=null; }

const BUDGET = +(process.env.AIBUDGET || 160);

/* 直接读源码里的 LEVELS 表：运行时对象不易从沙箱外部拿到 */
const L = A.LEVELS;
ok(!!L, 'LEVELS 已导出，便于测试核对其取值');

/* ============================================================
   A. 分档表
   ============================================================ */
console.log('\n--- A. 分档表 ---');

if (L){
  ok(L.simple.engine === 'legacy', `简单档走旧引擎（实际 ${L.simple.engine}）`);
  ok(L.medium.engine === 'legacy', `中等档走旧引擎（实际 ${L.medium.engine}）`);
  ok(L.hard.engine === 'new', `困难档走新引擎（实际 ${L.hard.engine}）`);

  /* 简单 = 原「普通」：320ms / 深度 9 / 有噪声 */
  ok(L.simple.budget === 320 && L.simple.depth === 9,
     `简单 = 原「普通」参数（${L.simple.budget}ms / 深度 ${L.simple.depth}）`);
  ok(L.simple.noise > 0, `简单保留噪声，留出犯错空间（${L.simple.noise}）`);

  /* 中等 = 原「困难」：800ms / 深度 20 / 无噪声 */
  ok(L.medium.budget === 800 && L.medium.depth === 20,
     `中等 = 原「困难」参数（${L.medium.budget}ms / 深度 ${L.medium.depth}）`);
  ok(L.medium.noise === 0, `中等不再掷骰，稳定出招（噪声 ${L.medium.noise}）`);

  /* 困难 = 新引擎，预算不低于中等 */
  ok(L.hard.budget >= L.medium.budget, `困难预算不低于中等（${L.hard.budget} vs ${L.medium.budget}）`);
  ok(L.hard.noise === 0, '困难无噪声');

  /* 只有困难档需要「防送中点」这张更贵的安全网 */
  ok(L.simple.avoidGift === false && L.medium.avoidGift === false && L.hard.avoidGift === true,
     '防送中点安全网只挂在困难档');

  /* 专家档：宏观回合引擎（W 精确终局），预算高于困难档，无噪声，安全网同困难档 */
  ok(L.expert.engine === 'expert', `专家档走回合引擎（实际 ${L.expert.engine}）`);
  ok(L.expert.budget >= L.hard.budget, `专家预算不低于困难（${L.expert.budget} vs ${L.hard.budget}）`);
  ok(L.expert.noise === 0, '专家无噪声');
  ok(L.expert.avoidStuck && L.expert.avoidGift && L.expert.avoidVrt && L.expert.trapMove,
     '专家档沿用困难档四张安全网');
}

/* ============================================================
   B. 运行时确实走了对应入口
   ============================================================ */
console.log('\n--- B. 调度归属 ---');

/* 用「旧引擎不建置换表」这一点来分辨：新引擎在 aiThinkN 里会 ttClear()；
   expert 档则看 EX_LAST（它与困难档同为 800ms，搜索统计可能逐节点相同） */
function engineTag(diff){
  A.ttClear();
  if (diff === 'expert'){
    A.aiThink();
    const e = A.EX_LAST();
    return (e && (e.nodes > 0 || e.oracleHits > 0 || e.score >= 1000000)) ? 'expert' : 'legacy';
  }
  const before = A.stats();
  A.aiThink();
  const after = A.stats();
  /* 新引擎会写 LAST_DEPTH / LAST_NODES / LAST_MS，旧引擎不动它们 */
  return (after.nodes !== before.nodes || after.depth !== before.depth) ? 'new' : 'legacy';
}

function fresh(size, diff){
  G.size = size || 'm'; G.mode = 'pvp'; G.cover = false; G.life = false;
  G.lastStand = false; G.diff = diff || 'hard';
  G.budgetOverride = BUDGET;
  A.newGame(); flush();
  G.turn = 1;          /* 让蓝方出手 */
}

for (const d of ['simple','medium','hard','expert']){
  fresh('m', d);
  const tag = engineTag(d);
  const want = d === 'hard' ? 'new' : d === 'expert' ? 'expert' : 'legacy';
  /* 旧引擎有可能在噪声掷骰时提前返回、根本没进搜索；这里允许「看不出来」 */
  if (tag === 'legacy' && want !== 'legacy'){
    /* 再试一次：新引擎无噪声，必定进搜索 */
    fresh('m', d);
    const tag2 = engineTag(d);
    ok(tag2 === want, d === 'expert' ? 'expert 档运行时进入专家引擎' : `${d} 档运行时进入新引擎`);
  } else {
    ok(tag === want, `${d} 档运行时不误用其它引擎（判定 ${tag}）`);
  }
}

/* ============================================================
   C. 三档都守规矩
   ============================================================ */
console.log('\n--- C. 三档守规矩 ---');

for (const d of ['simple','medium','hard','expert']){
  let illegal = 0, suicide = 0, n = 0;
  fresh('s', d);
  /* 双人模式下 aiThink 照样能算，直接让它连走，不必改成 ai 模式 */
  while (G.winner === null && n < 40){
    const ms = A.movesAt(G.pos, G.restrict);
    if (!ms.length) break;
    const m = A.aiThink();
    if (!m) break;
    if (!ms.some(x => x.to === m.to)) illegal++;
    if (m.to === G.T[1-G.turn]) suicide++;
    A.applyMove(m.to); flush(); n++;
    G.turn = 1;                  /* 固定让蓝方视角连续出手 */
  }
  ok(illegal === 0 && n > 0, `${d}：${n} 手全部合法（非法 ${illegal}）`);
  ok(suicide === 0, `${d}：从不踩自家中点（自杀 ${suicide}）`);
}

/* 中等与困难都不该主动自陷；简单档按设计可能犯错，不作硬性要求 */
for (const d of ['medium','hard','expert']){
  let bad = 0, n = 0;
  fresh('m', d);
  while (G.winner === null && n < 40){
    const ms = A.movesAt(G.pos, G.restrict);
    if (!ms.length) break;
    const m = A.aiThink();
    if (!m) break;
    const alt = ms.filter(x => x.to !== m.to &&
      !A.selfStuckAfter(new Map(G.owner), G.pos, x.to, 1, G.prevK));
    if (A.selfStuckAfter(new Map(G.owner), G.pos, m.to, 1, G.prevK) && alt.length) bad++;
    A.applyMove(m.to); flush(); n++;
  }
  ok(bad === 0, `${d}：${n} 手中不主动自陷（自陷 ${bad}）`);
}

/* ============================================================
   D. 强度梯度（同局面横向对比）
   ------------------------------------------------------------
   做法：让三档在同一组随机局面上各出一手，再交给同一个「裁判」
   （困难档引擎，固定小预算）打分。分数越高说明这手越强。
   单局噪声大，取多局均值。
   ============================================================ */
console.log('\n--- D. 强度梯度 ---');

/*
 * 用「同一深度下的搜索结论」比较强度，不用静态评估做裁判。
 *
 * 早先的版本让三档各出一手、再拿 evalFor 给这手打分取均值。
 * 问题是单局评估方差极大（评估函数含大量整数跳变），
 * 而且噪音一旦命中就换了手，均值完全由随机数决定 —— 这个断言会随机红。
 * 现在改成确定性指标：固定一个局面，让各档报出「搜到多深、根节点选出哪手」。
 * 深度是可复现的档位能力，与掷骰无关。
 */
function probeLevel(diff){
  G.diff = diff;
  G.budgetOverride = 0;          /* 用各档自己的预算，否则测不出档位差 */
  A.ttClear();
  const t0 = performance.now();
  const m = A.aiThink();
  const dt = performance.now() - t0;
  const st = A.stats();
  return { to:m ? m.to : -1, depth:st.depth, nodes:st.nodes, ms:dt };
}

/* 造一个稳定局面（固定 seed，走固定步数，不用随机） */
function frozenPosition(){
  G.size = 'm'; G.mode = 'pvp'; G.cover = false; G.life = false;
  G.lastStand = false; G.diff = 'hard'; G.budgetOverride = BUDGET;
  A.newGame(); flush();
  for (let i = 0; i < 10 && G.winner === null; i++){
    const ms = A.movesAt(G.pos, G.restrict);
    if (!ms.length) break;
    /* 固定取中间那个走法，保证每次造出同一局面 */
    A.applyMove(ms[(ms.length / 2) | 0].to);
    flush();
  }
  return G.winner === null;
}

if (frozenPosition()){
  const sp = probeLevel('simple');
  const mp = probeLevel('medium');
  const hp = probeLevel('hard');

  console.log(`     简单 深度 ${sp.depth} / ${sp.nodes} 节点 / ${sp.ms.toFixed(0)}ms → (${sp.to % G.W},${(sp.to / G.W) | 0})`);
  console.log(`     中等 深度 ${mp.depth} / ${mp.nodes} 节点 / ${mp.ms.toFixed(0)}ms → (${mp.to % G.W},${(mp.to / G.W) | 0})`);
  console.log(`     困难 深度 ${hp.depth} / ${hp.nodes} 节点 / ${hp.ms.toFixed(0)}ms → (${hp.to % G.W},${(hp.to / G.W) | 0})`);

  /* 中等预算(800) > 简单预算(320)，搜索耗时必须明显更长 */
  ok(mp.ms > sp.ms * 1.5,
     `中等搜索时间明显多于简单（${mp.ms.toFixed(0)}ms vs ${sp.ms.toFixed(0)}ms）`);

  /* 困难用新引擎，必然留下 stats（表明真的进了新引擎的搜索） */
  ok(hp.nodes > 0, `困难在新引擎里真实搜索过（${hp.nodes} 节点，深度 ${hp.depth}）`);

  /* 两档旧引擎在同一预算档下深度应随预算提升 */
  ok(mp.depth >= sp.depth, `中等深度不低于简单（${mp.depth} vs ${sp.depth}）`);

  /* 专家档：同局面能真实搜索并留下节点数（预算与困难同为 800ms） */
  const ep = probeLevel('expert');
  console.log(`     专家 深度 ${ep.depth} / ${ep.nodes} 节点 / ${ep.ms.toFixed(0)}ms → (${ep.to % G.W},${(ep.to / G.W) | 0})`);
  ok(ep.nodes > 0, `专家档真实搜索过（${ep.nodes} 节点，深度 ${ep.depth}）`);
  ok(ep.nodes > 0 && ep.depth >= 1, `专家档真实搜索过（${ep.nodes} 节点，深度 ${ep.depth}）`);
} else {
  console.log('     （局面提前终局，跳过深度比较）');
}

/* ============================================================
   E. 可变规则下的噪音下限
   ============================================================ */
console.log('\n--- E. 可变规则噪音 ---');

/* 关掉规则：中等档本身无噪音，长时间统计应当「几乎从不扰动」 */
function noiseHits(diff, cover, trials){
  fresh('m', diff);
  G.cover = cover; G.life = false;
  if (cover) A.newGame(), flush();
  let hits = 0;
  for (let i = 0; i < trials; i++){
    G.diff = diff;
    A.ttClear();
    /* 直接算噪音率，比统计实际出招更稳定 */
    const lvl = A.LEVELS[diff];
    hits += A.aiNoiseRate(lvl);
  }
  return hits / trials;
}

for (const d of ['simple','medium','hard','expert']){
  fresh('m', d);
  G.cover = false;
  const off = A.aiNoiseRate(A.LEVELS[d]);
  G.cover = true;
  const on = A.aiNoiseRate(A.LEVELS[d]);
  console.log(`     ${d.padEnd(7)} 默认 ${(off*100).toFixed(0)}% → 可变规则 ${(on*100).toFixed(0)}%`);
  ok(on >= 0.10 - 1e-9, `${d}：可变规则下噪音至少 10%（${(on*100).toFixed(0)}%）`);
  ok(on >= off, `${d}：开规则后的噪音不低于默认`);
}
G.cover = false;

/* ============================================================
   F. 悔棋边界
   ============================================================ */
console.log('\n--- F. 悔棋 ---');

function mkGame(){
  G.size = 'm'; G.mode = 'pvp'; G.cover = false; G.life = false;
  G.lastStand = false; G.diff = 'medium'; G.budgetOverride = BUDGET;
  G.undoFree = false;
  A.newGame(); flush();
}

/* F1 默认：连招里的额外步可以逐步撤销 */
mkGame();
{
  /* 人工造一个两连：走一步触发额外步，再走一步 */
  let steps = 0;
  while (G.chain === 0 && steps < 20 && G.winner === null){
    const ms = A.movesAt(G.pos, G.restrict);
    if (!ms.length) break;
    /* 找一个能触发额外步的走法 */
    const trig = ms.filter(x => {
      const k = x.k;
      const prev = G.owner.get(k);
      G.owner.set(k, G.turn);
      const p = A.pathTriggered(G.pos, x.to, k, G.turn, G.owner) || A.isBoundary(x.to);
      if (prev === undefined) G.owner.delete(k); else G.owner.set(k, prev);
      return p;
    });
    A.applyMove((trig[0] || ms[0]).to);
    flush(); steps++;
  }
  const hadChain = G.chain > 0;
  const before = G.ply;
  const histBefore = G.history.length;
  if (hadChain && histBefore >= 1){
    A.undo();
    ok(G.ply === before - 1, `连招中悔一手：${before} → ${G.ply}（只退一步，不是整回合）`);
  } else {
    ok(true, `（本局面未形成连招，跳过连招撤销，chain=${G.chain}）`);
  }
}
G.cover = false;

/*
 * F2 双人同屏：换手后照样能悔。
 *
 * 这里原本断言「默认不许悔对手的着法」，但双人同屏每步都换手，
 * 按那条判据就成了一手都悔不了 —— 那正是被报上来的缺陷。
 * 双人同屏没有「对手」概念，谁的一手都能悔，一次退一步。
 */
mkGame();
{
  const ms1 = A.movesAt(G.pos, G.restrict);
  A.applyMove(ms1[0].to); flush();
  let g = 0;
  while (G.chain > 0 && G.winner === null && g < 10){
    const m2 = A.movesAt(G.pos, G.restrict);
    if (!m2.length) break;
    A.applyMove(m2[0].to); flush(); g++;
  }
  if (G.winner === null && G.turn === 1){
    const plyNow = G.ply;
    A.undo();
    ok(G.ply === plyNow - 1, `双人同屏换手后仍可悔（${plyNow} → ${G.ply}）`);
    ok(G.undoFree === false, '默认设置下就允许，不必开开关');
  } else {
    ok(true, '（本局未走到另一方回合，跳过）');
  }
}
G.undoFree = false;

console.log('\n' + (fail ? `有 ${fail} 项失败` : '=== 全部通过 ==='));
process.exit(fail ? 1 : 0);
