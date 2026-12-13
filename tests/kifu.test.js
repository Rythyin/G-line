/* 棋谱码 v3：位打包 + 往返一致 + 体积对比 */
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
    textContent:'', innerHTML:'', title:'', disabled:false, value:'',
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

let fail = 0;
const ok = (c, m) => { console.log((c?'PASS  ':'FAIL  ')+m); if(!c) fail++; };

function flush(){
  let n = 0;
  while (G.pending && n < 20000){
    G.anim = null;
    const p = G.pending; G.pending = null;
    p(); n++;
  }
  G.anim = null;
}

let s = 4242;
const rnd = () => { s = (s * 1103515245 + 12345) & 0x7fffffff; return s / 0x7fffffff; };

/* ============================================================
   1. 八种棋盘 + 正方形：都能往返，且没有被截断的走法
   ============================================================ */
console.log('--- 全尺寸往返一致性 ---');
const SIZES = ['xs','xsh','s','m','l','sh','mh','lh'];

for (const size of SIZES){
  G.size = size; G.mode = 'pvp'; G.cover = false; G.life = false;
  A.newGame(); flush();

  const W0 = G.W, H0 = G.H;
  const rec = [];
  let n = 0;
  while (G.winner === null && n < 4000){
    const ms = A.movesAt(G.pos, G.restrict);
    if (!ms.length) break;
    const pick = ms[Math.floor(rnd() * ms.length) % ms.length];
    rec.push({ from:G.pos, to:pick.to });
    A.applyMove(pick.to); flush();
    n++;
  }

  const code = A.encodeKifu();
  const dec = A.decodeKifu(code);

  let same = dec.W === W0 && dec.H === H0 && dec.moves.length === rec.length;
  for (let i = 0; i < rec.length && same; i++){
    if (dec.moves[i].from !== rec[i].from || dec.moves[i].to !== rec[i].to) same = false;
  }
  ok(same, `${size} (${W0}×${H0}) ${rec.length} 步往返一致 · 码长 ${code.length}`);
}

/* ============================================================
   2. 15×15：最大尺寸专测
   ============================================================ */
console.log('\n--- 15×15 ---');
A.loadKifu('3ff00200.');
G.mode = 'pvp'; G.cover = false; G.life = false;
A.rebuildTo(0, -1);
ok(G.W === 15 && G.H === 15, '15×15 就绪');

/* 手工造一条横穿底部的走法序列，覆盖到「索引 200+」的大坐标。
   棋谱码的前提是「从起点起步、每步首尾相接」，常规起点就是中心 (7,7)。 */
const W = 15;
const mk = (x1,y1,x2,y2) => ({ from:y1*W+x1, to:y2*W+x2 });
const path = [
  mk(7,7,8,7), mk(8,7,9,7), mk(9,7,10,7), mk(10,7,11,7),
  mk(11,7,12,7), mk(12,7,13,7), mk(13,7,14,7),
  mk(14,7,14,8), mk(14,8,14,9), mk(14,9,14,10), mk(14,10,14,11)
];

G.moves = path.map(m => ({ from:m.from, to:m.to, turn:0, chain:0 }));
G.branches = [];
G.pos = path[path.length-1].to;

const code2 = A.encodeKifu();
const dec2 = A.decodeKifu(code2);
let ok2 = dec2.moves.length === path.length;
for (let i = 0; i < path.length && ok2; i++){
  if (dec2.moves[i].from !== path[i].from || dec2.moves[i].to !== path[i].to) ok2 = false;
}
ok(ok2, `含最大索引 ${Math.max(...path.map(m => Math.max(m.from, m.to)))} 的着法全部正确还原`);
console.log(`   码：${code2}`);
console.log(`   ${path.length} 步 → 主体 ${code2.slice(code2.indexOf('.')+1).length} 字符，含头共 ${code2.length}`);

/* ============================================================
   3. 体积：每步信息量 3 bit，位打包后应接近 2 步/字符
   ============================================================ */
console.log('\n--- 体积 ---');
G.size = 'm'; G.mode = 'pvp'; G.cover = false; G.life = false;
A.newGame(); flush();
let n2 = 0;
while (G.winner === null && n2 < 300){
  const ms = A.movesAt(G.pos, G.restrict);
  if (!ms.length) break;
  A.applyMove(ms[Math.floor(rnd() * ms.length) % ms.length].to); flush(); n2++;
}
const c = A.encodeKifu();
/*
 * 只看码流主体，不含 8 位头部与分隔点 —— 头部是固定开销，
 * 拿它去除步数会随局长短而虚高（短局尤其明显），比不出编码效率。
 */
const body = c.slice(c.indexOf('.') + 1);
const perStep = body.length / Math.max(1, G.moves.length);
console.log(`   ${G.moves.length} 步 → 主体 ${body.length} 字符（${perStep.toFixed(3)} 字符/步），含头共 ${c.length}`);
/*
 * 上下限都用「位」算，不拿平均值去卡小数 ——
 * 平均值取决于这一局恰好在哪些格子上走（内部格 3 bit、贴边格也是 3 bit、
 * 角格 2 bit），局一变长/变短就会漂过阈值，是个假告警。
 *
 *   上限：内部格 8 个方向 ⇒ 3 bit/步，尾部按 6 bit 对齐最多补 5 bit。
 *   下限：任何格子至少有 3 个相邻（角格），即 2 bit/步。
 */
const bodyBits = body.length * 6;
ok(bodyBits <= G.moves.length * 3 + 5,
   `码流不超过每步 3 bit（${G.moves.length} 步 → ${bodyBits} bit ≤ ${G.moves.length * 3 + 5}）`);
ok(bodyBits >= G.moves.length * 2,
   `码流不低于每步 2 bit（${bodyBits} bit ≥ ${G.moves.length * 2}）`);

/* ============================================================
   4. 版本与畸形码
   ============================================================ */
console.log('\n--- 畸形码 ---');
const bads = [
  ['', '空串'],
  ['garbage', '无分隔符'],
  ['1b0j0.001', '旧版 v1 被拒（只认 v3）'],
  ['2ff00200.', '旧版 v2 被拒（只认 v3）'],
  ['30000200.', '尺寸为 0 被拒'],
  ['32z00200.', '尺寸 2×35 过小被拒'],
  ['3fb003030.999999999999', '非法 base64 字符被拒'],
  ['3fb00305.111', '步数与头不符']
];
for (const [code, label] of bads){
  let threw = false;
  try { A.decodeKifu(code); } catch(e){ threw = true; }
  ok(threw, `${label} 被正确拒绝`);
}

/* ============================================================
   5. 悔棋 / 复盘 / 试下 对棋谱码的影响
   ------------------------------------------------------------
   棋谱码主线是「从起点起的连续方向串」，前提只有一个：
   moves[i].from 必须等于 moves[i-1].to（首步等于起点）。
   这条链一旦断裂，最阴险的后果不是报错，而是**编码仍然成功**：
   encodeSeq 按 from 取方向，packDirs 却从起点自己推算位置，
   两者错位后写出的是一串格式合法、语义全错的码 —— 解码时才发现
   「步数不符」或「方向非法」，而那时用户已经把它分享出去了。
   所以下面每一段都同时验「链完整」和「往返一致」。
   ============================================================ */
console.log('\n--- 悔棋 / 复盘 / 试下 ---');

function chainBreakAt(){
  let pos = A.startPos();
  for (let i = 0; i < G.moves.length; i++){
    if (G.moves[i].from !== pos) return i + 1;
    pos = G.moves[i].to;
  }
  return 0;
}
function branchBreakMsg(){
  for (const br of G.branches){
    if (br.base > G.moves.length) return `分支 base=${br.base} 越过主线 ${G.moves.length}`;
    let pos = A.startPos();
    for (let q = 0; q < br.base; q++) pos = G.moves[q].to;
    for (let i = 0; i < br.moves.length; i++){
      if (br.moves[i].from !== pos) return `分支第 ${i+1} 步断链`;
      pos = br.moves[i].to;
    }
  }
  return '';
}
function roundTrip(label){
  let code = null, err = '';
  try { code = A.encodeKifu(); } catch(e){ err = '编码抛异常: ' + e.message; }
  if (err){ ok(false, `${label}：${err}`); return; }
  try {
    const d = A.decodeKifu(code);
    ok(d.moves.length === G.moves.length && d.branches.length === G.branches.length,
       `${label}：往返一致（主线 ${d.moves.length}，分支 ${d.branches.length}）`);
  } catch(e){ ok(false, `${label}：解码失败 ${e.message}`); }
}

/* E1 悔棋后编码仍正确 */
G.size='m'; G.mode='pvp'; G.cover=false; G.life=false; G.lastStand=false;
A.newGame(); flush();
for (let i=0;i<8;i++){
  const ms = A.movesAt(G.pos, G.restrict);
  if (!ms.length) break;
  A.applyMove(ms[0].to); flush();
}
const lenBefore = G.moves.length;
A.undo(); A.undo();
ok(G.moves.length === lenBefore - 2, `悔 2 手：${lenBefore} → ${G.moves.length}`);
ok(chainBreakAt() === 0, '悔棋后主线走法链仍连续');
roundTrip('悔棋后');

/*
 * E2 悔棋不会把分支的 base 甩到主线之外。
 *
 * 先说清为什么这条「不可能」：exitReview() 会清空 history，
 * 之后能悔的步数正好等于退出复盘后新走的步数，所以主线最短只能退到
 * 建分支那一刻的 base —— 恰好等于，不会越过。
 * 危险的组合是「在复盘态直接往主线追加落子」：那时 base 取自 RV.step
 * （进度条位置），落点却接在主线末尾，一悔就可能越过（E4 里的兜底就是防这个）。
 *
 * 所以这条只验不变式：随机悔棋 30 次，任何时候都不许出现越界分支。
 */
A.newGame(); flush();
for (let i=0;i<9;i++){
  const ms = A.movesAt(G.pos, G.restrict);
  if (!ms.length) break;
  A.applyMove(ms[0].to); flush();
}
A.enterReview();
A.setReviewStep(G.moves.length);
A.toggleTrial();
{
  const ms = A.movesAt(G.pos, G.restrict);
  if (ms.length) A.placeTrialMove(ms[0].to);
}
A.exitReview();
ok(G.branches.length === 1 && G.branches[0].base === 9,
   `试下建分支成功（base=${G.branches[0] && G.branches[0].base}）`);

for (let i=0;i<9;i++){
  const ms = A.movesAt(G.pos, G.restrict);
  if (!ms.length) break;
  A.applyMove(ms[0].to); flush();
}
let oobSeen = false;
for (let i=0;i<30;i++){
  if (!G.history.length) break;
  A.undo();
  if (G.branches.some(b => b.base > G.moves.length)) oobSeen = true;
}
ok(!oobSeen, '连悔 30 次，从未出现 base 越界的分支');
ok(G.moves.length === 9, `退到建分支那一刻为止（主线 ${G.moves.length} 步）`);
ok(G.branches.length === 1 && G.branches[0].base === 9,
   'base 恰等于主线长度时分支保留（边界不该误删）');
ok(branchBreakMsg() === '', '分支链完整');
roundTrip('悔到 base 边界后');

/*
 * E3 人为注入越界分支：编码必须跳过它，而不是抛 TypeError。
 * 这是最后一道防线 —— encodeKifu 由 refreshReview() 调用，
 * 一次 TypeError 就是整个复盘面板白屏。同时验 undo() 会把它清掉。
 */
{
  G.branches.push({ base: 999, moves: [{ from: 0, to: 1, turn: 0, chain: 0 }] });
  let threw = false, code = null;
  try { code = A.encodeKifu(); } catch(e){ threw = true; }
  ok(!threw, `越界分支注入后 encodeKifu 不抛异常（${threw ? '仍抛了' : code.slice(0,24) + '…'}）`);
  if (!threw){
    const d = A.decodeKifu(code);
    ok(d.branches.length === 1, `越界分支被跳过，只编出 ${d.branches.length} 条合法分支`);
  }
  /* 上面连悔 30 次已把 history 掏空，先走一步才悔得动 */
  {
    const ms = A.movesAt(G.pos, G.restrict);
    if (ms.length){ A.applyMove(ms[0].to); flush(); }
  }
  /* undo() 里会调 pruneBranches()，即使只退一手也该把它清掉 */
  const n0 = G.moves.length;
  A.undo();
  ok(G.moves.length === n0 - 1, `悔一手：${n0} → ${G.moves.length}`);
  ok(!G.branches.some(b => b.base > G.moves.length), '越界分支已被 pruneBranches 清除');
  ok(branchBreakMsg() === '', '清除后无越界分支');
  roundTrip('清除越界分支后');
}

/* E4 复盘态调 applyMove 不得污染主线（底层兜底） */
A.newGame(); flush();
for (let i=0;i<6;i++){
  const ms = A.movesAt(G.pos, G.restrict);
  if (!ms.length) break;
  A.applyMove(ms[0].to); flush();
}
A.enterReview();
A.setReviewStep(3);
const nRv = G.moves.length;
{
  const ms = A.movesAt(G.pos, G.restrict);
  if (ms.length) A.applyMove(ms[0].to);     /* 试下没开，应被拒 */
}
flush();
ok(G.moves.length === nRv, `复盘态（未开试下）applyMove 被拒，主线仍 ${nRv} 步`);
ok(chainBreakAt() === 0, '主线未被污染，走法链完整');
roundTrip('复盘态误落子后');

/* E5 复盘态开着试下时，applyMove 应重定向到分支 */
A.toggleTrial();
{
  const ms = A.movesAt(G.pos, G.restrict);
  if (ms.length) A.applyMove(ms[0].to);     /* 走兜底：写进分支 */
}
ok(G.branches.length >= 1, `试下态 applyMove 写入分支（${G.branches.length} 条）`);
ok(G.moves.length === nRv, `主线仍为 ${nRv} 步，没被追加`);
ok(branchBreakMsg() === '', '分支链完整');
A.exitReview();

/* E6 「重开本局」清掉复盘残留 */
A.newGame(); flush();
for (let i=0;i<4;i++){
  const ms = A.movesAt(G.pos, G.restrict);
  if (!ms.length) break;
  A.applyMove(ms[0].to); flush();
}
A.enterReview();
A.setReviewStep(2);
A.newGame(); flush();
ok(A.RV.on === false, `重开本局后 RV.on 归位（${A.RV.on}）`);
ok(A.RV.step === 0, `重开本局后 RV.step 归零（${A.RV.step}）`);
ok(G.moves.length === 0 && G.branches.length === 0, '重开本局后主线与分支都清空');
roundTrip('重开后');

console.log('\n' + (fail ? `有 ${fail} 项失败` : '=== 全部通过 ==='));
process.exit(fail ? 1 : 0);
