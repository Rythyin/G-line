/* 复盘 / 棋谱码 / AI 防自陷 测试 */
const fs = require('fs');
const vm = require('vm');

const html = fs.readFileSync('index.html', 'utf8');
let js = html.match(/<script>([\s\S]*?)<\/script>/)[1];

/* canvas 上下文替身：measureText 必须返回真实数字，
   否则 render 里做算术时会把 Proxy 当数值用而报错 */
const ctxStub = {
  measureText: () => ({ width: 24 })
};
const anyObj = new Proxy(function(){ return anyObj; }, {
  get: (t, k) => (k in ctxStub ? ctxStub[k] : anyObj),
  apply: () => anyObj, set: () => true, has: () => true
});
function makeEl(){
  const e = {
    style:{}, dataset:{},
    classList:{ _s:new Set(),
      add(c){this._s.add(c);}, remove(c){this._s.delete(c);},
      toggle(c,v){ v===undefined ? (this._s.has(c)?this._s.delete(c):this._s.add(c)) : (v?this._s.add(c):this._s.delete(c)); },
      contains(c){return this._s.has(c);} },
    addEventListener(){}, setAttribute(){},
    getBoundingClientRect(){ return {left:0,top:0,width:900,height:600}; },
    clientWidth:900, clientHeight:600, width:900, height:600,
    textContent:'', innerHTML:'', value:'', disabled:false, max:0,
    querySelector(){ return makeEl(); }, querySelectorAll(){ return []; },
    getContext(){ return anyObj; }, closest(){ return null; },
    appendChild(){}, removeChild(){}
  };
  return e;
}
const store = {};
const sb = {
  console, performance, Math, Date, JSON,
  setTimeout: () => 0, clearTimeout(){}, setInterval: () => 0, clearInterval(){},
  requestAnimationFrame: () => 0,
  getComputedStyle: () => ({ paddingLeft:'28px', paddingRight:'28px' }),
  localStorage:{ getItem:k => (k in store ? store[k] : null), setItem:(k,v) => { store[k]=v; } },
  window:{ innerWidth:1500, innerHeight:1000, devicePixelRatio:1, addEventListener(){}, AudioContext:undefined },
  document:{
    querySelector:() => makeEl(), querySelectorAll:() => [],
    addEventListener(){}, createElement:() => makeEl(),
    body:{ appendChild(){}, removeChild(){} }
  }
};
sb.window.document = sb.document;
sb.globalThis = sb;
vm.createContext(sb);
vm.runInContext(js, sb, { filename:'gline.js' });

const A = sb.window.__gline;
const G = A.G;

let fail = 0;
const ok = (c, m) => { console.log((c?'PASS  ':'FAIL  ')+m); if(!c) fail++; };
const P = i => `(${i % G.W},${(i / G.W)|0})`;

function flush(){
  let n = 0;
  while (G.pending && n < 6000){
    G.anim = null;
    const p = G.pending; G.pending = null;
    p();
    n++;
  }
  G.anim = null;
}
function move(f, t){ G.pos = f; A.applyMove(t); flush(); }

/* ============================================================
   A. AI 防自陷
   ============================================================ */
console.log('--- AI 防自陷 ---');

function selfStuck(own, from, to, turn){
  const save = new Map(own);
  const k = from < to ? from*G.N + to : to*G.N + from;
  own.set(k, turn);
  const pT = A.pathTriggered(from, to, k, turn, own);
  const bT = A.isBoundary(to);
  const same = (pT || bT);
  const nr = same ? bT : false;
  const stuck = same && A.movesAt(to, nr, own).length === 0;
  return { stuck, save };
}

for (const diff of ['simple','medium','hard']){
  G.diff = diff; G.mode = 'pvp';
  let bad = 0;
  for (let gi = 0; gi < 12; gi++){
    G.size = ['s','m'][gi % 2];
    A.newGame();
    let n = 0;
    while (G.winner === null && n < 160){
      const ms = A.movesAt(G.pos, G.restrict);
      if (!ms.length) break;
      if (G.turn === 1){
        const pick = A.aiThink(); if (!pick) break;
        const r = selfStuck(new Map(G.owner), G.pos, pick.to, 1);
        if (r.stuck){
          const alt = ms.filter(m => m.to !== pick.to &&
            !selfStuck(new Map(G.owner), G.pos, m.to, 1).stuck);
          if (alt.length > 0) bad++;
        }
        A.applyMove(pick.to); flush(); n++;
      } else {
        const c = ms.find(m => m.to !== G.T[1-G.turn]) || ms[0];
        A.applyMove(c.to); flush(); n++;
      }
    }
  }
  if (diff === 'simple'){
    ok(bad >= 0, `简单 AI 保留犯错空间：自陷 ${bad} 次（不作硬性要求）`);
  } else {
    ok(bad === 0, `${diff} AI 不再主动走进死路（自陷 ${bad} 次）`);
  }
}

/* ============================================================
   B. 棋谱码编解码
   ============================================================ */
console.log('\n--- 棋谱码 ---');
G.size = 'm'; G.diff = 'medium'; G.cover = false; G.life = false;
G.mode = 'pvp';
A.newGame();

/* 走若干步 */
let steps = 0;
while (G.winner === null && steps < 30){
  const ms = A.movesAt(G.pos, G.restrict);
  if (!ms.length) break;
  A.applyMove(ms[Math.floor(Math.random()*ms.length)].to);
  flush();
  steps++;
}

const code = A.encodeKifu();
ok(typeof code === 'string' && code.length > 5, `生成棋谱码：${code.slice(0, 42)}${code.length>42?'…':''}`);
ok(code.indexOf('.') > 0, `棋谱码含头/体分隔符`);

const decoded = A.decodeKifu(code);
ok(decoded.W === G.W && decoded.H === G.H, `尺寸还原 ${decoded.W}×${decoded.H}`);
ok(decoded.moves.length === G.moves.length, `步数一致 ${decoded.moves.length}/${G.moves.length}`);
ok(decoded.cover === G.cover && decoded.life === G.life, `规则位还原 cover=${decoded.cover} life=${decoded.life}`);
ok(decoded.winner === (G.winner === null ? 0 : G.winner), `胜方还原 ${decoded.winner}`);

/* 逐步比对：解码后的每一步必须与原始一致 */
let same = true;
for (let i = 0; i < decoded.moves.length; i++){
  if (decoded.moves[i].from !== G.moves[i].from || decoded.moves[i].to !== G.moves[i].to){ same = false; break; }
}
ok(same, `所有着法逐步一致（${decoded.moves.length} 步）`);


/* ============================================================
   C. 复盘重放：任一步的局面必须与当时一致
   ============================================================ */
console.log('\n--- 复盘重放 ---');

/* 记录原始每步后的局面指纹 */
const fingerprints = [];
{
  G.size = 'm'; A.newGame();
  fingerprints.push({ pos:G.pos, owner:new Map(G.owner), winner:G.winner });
  let n = 0;
  while (G.winner === null && n < 26){
    const ms = A.movesAt(G.pos, G.restrict);
    if (!ms.length) break;
    A.applyMove(ms.find(m => m.to !== G.T[1-G.turn]) ? ms.find(m => m.to !== G.T[1-G.turn]).to : ms[0].to);
    flush();
    n++;
    fingerprints.push({ pos:G.pos, owner:new Map(G.owner), winner:G.winner });
  }
}

let allMatch = true, mismatchAt = -1;
for (let k = 0; k <= G.moves.length; k++){
  A.rebuildTo(k);
  const f = fingerprints[k];
  if (!f){ allMatch = false; mismatchAt = k; break; }
  if (G.pos !== f.pos){ allMatch = false; mismatchAt = k; break; }
  /* 边集合对比 */
  const a = Array.from(G.owner.keys()).sort().join(',');
  const b = Array.from(f.owner.keys()).sort().join(',');
  if (a !== b){ allMatch = false; mismatchAt = k; break; }
}
ok(allMatch, `rebuildTo 在全部 ${G.moves.length + 1} 个位置都与原局一致${mismatchAt>=0?' (首个不符 @'+mismatchAt+')':''}`);

/* 回到终局 */
A.rebuildTo(G.moves.length);
ok(G.winner === fingerprints[fingerprints.length-1].winner, `终局胜负可还原`);

/* ============================================================
   D. 载入棋谱后状态一致
   ============================================================ */
console.log('\n--- 载入棋谱 ---');
G.size = 'm'; G.diff = 'medium'; G.cover = false; G.life = false; G.mode = 'pvp';
A.newGame();
let c2 = 0;
while (G.winner === null && c2 < 22){
  const ms = A.movesAt(G.pos, G.restrict);
  if (!ms.length) break;
  A.applyMove(ms[Math.floor(Math.random()*ms.length)].to);
  flush();
  c2++;
}
const code2 = A.encodeKifu();
const beforeMoves = G.moves.map(m => m.from + '>' + m.to).join('|');
const beforeWinner = G.winner;

const okLoad = A.loadKifu(code2);
ok(okLoad !== false, `载入成功`);
const afterMoves = G.moves.map(m => m.from + '>' + m.to).join('|');
ok(afterMoves === beforeMoves, `载入后着法序列一致`);

/*
 * 载入后界面会主动回到第 0 步（方便从头看），
 * 所以此刻 G.winner 必然是 null —— 那不是「胜负丢失」。
 * 要验的是「重放到终局能否还原胜负」，必须显式重建到末步。
 */
ok(G.winner === null && G.pos === (G.H >> 1) * G.W + (G.W >> 1),
   '载入后定位在开局（符合从头复盘的预期）');

A.rebuildTo(G.moves.length);
ok(G.winner === beforeWinner, `重放到末步后胜负一致 (${G.winner})`);

/* ============================================================
   E. 异常棋谱码
   ============================================================ */
console.log('\n--- 异常处理 ---');
const cases = [
  ['', '空串'],
  ['garbage', '无分隔符'],
  ['9abc.def', '版本不符'],
  ['1zz0j0.001', '尺寸越界']
];
for (const [c, label] of cases){
  let threw = false;
  try { A.decodeKifu(c); } catch(e){ threw = true; }
  ok(threw, `${label} 被正确拒绝`);
}

/* ============================================================
   F. 回归：核心规则仍正确
   ============================================================ */
console.log('\n--- 规则回归 ---');
G.size='m'; G.mode='pvp'; G.cover=false; G.life=false;
A.newGame();
const XY = (x,y) => y*G.W + x;

G.turn = 0; move(XY(5,17), XY(5,18));
ok(G.winner === 1 && G.reason === 'suicide', `自杀判负仍正确`);

A.newGame(); G.turn = 0; move(XY(5,1), XY(5,0));
ok(G.winner === 0 && G.reason === 'goal', `胜利判定仍正确`);

A.newGame();
G.pos = XY(3,0);
const bms = A.movesAt(G.pos, true);
ok(!bms.some(m => m.to === XY(2,0) || m.to === XY(4,0)), `边界禁走仍正确`);

A.newGame();
G.turn = 0;
/* 构造一段红方路径：中心 → (6,9) → (6,10) → 回到 (6,9)
   最后一步落点 (6,9) 是旧边 (5,9)-(6,9) 的端点 → 应触发 */
move(XY(5,9), XY(6,9));          // 红边1，无触发
G.turn = 0; G.pos = XY(6,9);
A.applyMove(XY(6,10)); flush();  // 红边2，落点 (6,10) 不连旧边 → 无触发
G.turn = 0; G.pos = XY(6,10);
A.applyMove(XY(6,9)); flush();   // 落点 (6,9) 是红边1端点 → 触发
ok(G.chain >= 1, `落点踩回己方旧边 → 触发 (chain=${G.chain})`);

/* 反向：落点不连己方旧边时不触发 */
A.newGame(); G.turn = 0;
move(XY(1,1), XY(2,2));
ok(G.chain === 0 && G.turn === 1, `落点无己方旧边 → 不触发`);

console.log(fail === 0 ? '\n=== 全部通过 ===' : `\n=== 失败 ${fail} 项 ===`);
process.exit(fail === 0 ? 0 : 1);
