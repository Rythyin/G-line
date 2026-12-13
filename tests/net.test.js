/* G-LINE 联机 P0 测试
 *
 * 目标不是测「网络」，是测「两端跑同一份规则，会不会分叉」。
 * 所以这里开两个独立的 vm 沙箱（各自一份 index.html 的脚本、各自一份 G），
 * 中间接一根假通道：A 的 send 直接调 B.netRemoteMove，反之亦然。
 *
 * 只要每走一步两边的 hashOf() 都相等，就说明「只传落点」这件事成立。
 */
const fs = require('fs');
const vm = require('vm');

const html = fs.readFileSync('index.html', 'utf8');
const js = html.match(/<script>([\s\S]*?)<\/script>/)[1];

function makeEl(){
  const el = {
    style:{}, dataset:{},
    classList:{ _s:new Set(),
      add(c){this._s.add(c);}, remove(c){this._s.delete(c);},
      toggle(c,v){ v===undefined ? (this._s.has(c)?this._s.delete(c):this._s.add(c)) : (v?this._s.add(c):this._s.delete(c)); },
      contains(c){return this._s.has(c);} },
    addEventListener(){}, setAttribute(){}, removeAttribute(){},
    getBoundingClientRect(){ return {left:0,top:0,width:900,height:600}; },
    clientWidth:900, clientHeight:600, width:900, height:600,
    textContent:'', innerHTML:'', title:'', disabled:false, value:'',
    querySelector(){ return makeEl(); }, querySelectorAll(){ return []; },
    getContext(){ return anyObj; }, closest(){ return null; },
    appendChild(){}, removeChild(){}, focus(){}, select(){}
  };
  return el;
}

/* canvas 上下文替身：任何属性都能取、任何方法都能调 */
const anyObj = new Proxy(function(){ return anyObj; }, {
  get: (t, k) => (k === 'measureText' ? (() => ({ width: 24 })) : anyObj),
  apply: () => anyObj, set: () => true, has: () => true
});

function sandbox(){
  const store = {};
  const sb = {
    console, performance, Math, Date, JSON, Number, String, Array, Object,
    parseInt, parseFloat, isNaN, RegExp, Map, Set, Int8Array, Int16Array, Int32Array,
    setTimeout: () => 0, clearTimeout(){},
    setInterval: () => 0, clearInterval(){},
    requestAnimationFrame: () => 0,
    getComputedStyle: () => ({ paddingLeft:'28px', paddingRight:'28px' }),
    localStorage:{
      getItem: k => (k in store ? store[k] : null),
      setItem: (k, v) => { store[k] = v; }
    },
    window:{ innerWidth:1500, innerHeight:1000, devicePixelRatio:1,
             addEventListener(){}, AudioContext:undefined },
    document:{ querySelector: () => makeEl(), querySelectorAll: () => [],
               addEventListener(){}, createElement: () => makeEl(),
               body:{ appendChild(){}, removeChild(){} } },
    navigator:{}
  };
  sb.window.document = sb.document;
  sb.window.parent = sb.window;
  sb.globalThis = sb;
  vm.createContext(sb);
  vm.runInContext(js, sb, { filename:'gline.js' });
  return sb.window.__gline;
}

let fail = 0;
const ok = (c, m) => { console.log((c ? 'PASS  ' : 'FAIL  ') + m); if (!c) fail++; };

/* 把一端的「动画 + 悬挂回调 + 队列」全部推完。浏览器里由 loop() 干这件事。 */
function drain(S){
  let guard = 0;
  while ((S.G.anim || S.G.pending || S.NET.queue.length) && guard++ < 80){
    S.G.anim = null;
    if (S.G.pending){
      const p = S.G.pending;
      S.G.pending = null;
      p();
    }
    S.netPump();
  }
  return guard < 80;
}

/* 起一对连好的实例：A 执红，B 执蓝 */
function pair(cfg){
  const A = sandbox(), B = sandbox();
  A.netStart(cfg, 0);
  B.netStart(cfg, 1);
  A.NET.transport = { send: m => { B.netRemoteMove(m); } };
  B.NET.transport = { send: m => { A.netRemoteMove(m); } };
  return { A, B };
}

function randMove(S){
  const ms = S.movesAt(S.G.pos, S.G.restrict);
  return ms[(Math.random() * ms.length) | 0];
}

/* 一路随机走到轮到 seat 为止 */
function untilTurn(A, B, seat){
  let guard = 0;
  while (A.G.turn !== seat && A.G.winner === null && guard++ < 200) stepRandom(A, B);
  return A.G.turn === seat;
}

/* 当前轮到的一方自己走一手，两端推完 */
function stepRandom(A, B){
  const g = A.G;
  const P = g.turn === 0 ? A : B;
  const m = randMove(P);
  if (!m) return false;
  const okMove = P.netLocalMove(m.to);
  if (!okMove) return false;
  drain(A); drain(B);
  return true;
}

/* ---------- 1. 默认规则：400 步不散架 ---------- */
(function(){
  const cfg = { W:11, H:19, cover:false, life:false, lifeLen:3, lastStand:false };
  const { A, B } = pair(cfg);
  let n = 0, chains = 0, mismatch = -1, turnSkew = -1;

  while (A.G.winner === null && n < 400){
    if (A.G.turn !== B.G.turn){ turnSkew = n; break; }
    if (A.G.chain > 0) chains++;
    if (!stepRandom(A, B)) break;
    if (A.hashOf() !== B.hashOf()){ mismatch = n; break; }
    if (A.G.ply !== B.G.ply) break;
    n++;
  }

  ok(mismatch < 0, '默认规则：' + n + ' 步内两端 hash 始终一致' +
     (mismatch < 0 ? '' : '（第 ' + (mismatch + 1) + ' 步分叉）'));
  ok(turnSkew < 0, '默认规则：两端手番始终相同');
  ok(A.G.moves.length === B.G.moves.length, '默认规则：着法条数相同（' + A.G.moves.length + '）');
  ok(chains > 0, '默认规则：过程中出现过连锁（' + chains + ' 次）');
  ok(A.G.winner !== null, '默认规则：400 步内正常终局（winner=' + A.G.winner + '）');
})();

/* ---------- 2. 可变规则：覆盖 + 寿命 + 背水 ---------- */
(function(){
  const cfg = { W:7, H:15, cover:true, life:true, lifeLen:3, lastStand:true };
  const { A, B } = pair(cfg);
  let n = 0, mismatch = -1;

  while (A.G.winner === null && n < 600){
    const before = A.hashOf();
    if (!stepRandom(A, B)) break;
    if (A.G.winner === null && A.hashOf() !== B.hashOf()){ mismatch = n; break; }
    if (A.G.winner === null && A.hashOf() === before && A.G.ply === B.G.ply){
      /* 同一局面重演是合法的（覆盖模式会绕圈），只要两端一致就行 */
    }
    n++;
  }

  ok(mismatch < 0, '可变规则：' + n + ' 步内两端 hash 始终一致' +
     (mismatch < 0 ? '' : '（第 ' + (mismatch + 1) + ' 步分叉）'));
  ok(A.G.cover === true && A.G.life === true && A.G.lastStand === true,
     '可变规则：房间配置正确落到了两端');
  ok(A.G.W === 7 && A.G.H === 15, '可变规则：尺寸按房间锁定（' + A.G.W + '×' + A.G.H + '）');
})();

/* ---------- 3. 动画期间到达的远端着法必须排队 ---------- */
(function(){
  const cfg = { W:11, H:19 };
  const { A, B } = pair(cfg);

  ok(untilTurn(A, B, 0), '排队测试：成功推进到红方手番（对手要走，蓝方接消息）');

  const ply0 = B.G.ply;
  const legal = randMove(A).to;

  /* 伪造「红方的下一步」在蓝方动画还没结束时到达 */
  B.G.anim = { from:0, to:1, k:0, t0:0, dur:10 };
  const accepted = B.netRemoteMove({ to:legal, seq:ply0 + 1, hash:null, seat:0 });
  ok(accepted === true, '排队测试：消息被接收进队列');
  ok(B.G.ply === ply0, '排队测试：动画未结束时没有抢跑落子');
  ok(B.NET.queue.length === 1, '排队测试：队列里正好一条');

  B.G.anim = null;
  drain(B);
  ok(B.G.ply === ply0 + 1, '排队测试：动画结束后才真正落下');
})();

/* ---------- 4. 非法 / 越界 / 非本方回合的着法 ---------- */
(function(){
  const cfg = { W:11, H:19 };
  const { A, B } = pair(cfg);

  /* 红方还没走，蓝方不能先手 */
  const first = randMove(A).to;
  ok(B.netLocalMove(first) === false, '边界：非本方回合落子被拒绝');

  ok(A.netLocalMove(first) === true, '边界：本方回合落子成功');
  drain(A); drain(B);

  ok(untilTurn(A, B, 0), '边界：推进到红方手番（红方要走，蓝方接消息）');

  /* 一步走不到的远点（同一行隔两格） */
  const far = (B.G.pos + 2) % B.G.N;
  const bad = B.netRemoteMove({ to:far, seq:B.G.ply + 1, hash:null, seat:0 });
  ok(bad === false && B.NET.dead === true, '边界：非法着法直接判同步失败');

  /* 越界索引 */
  const C = pair(cfg);
  const out = C.A.netRemoteMove({ to:-5, seq:1, hash:null, seat:1 });
  ok(out === false, '边界：越界坐标被拒绝');
})();

/* ---------- 5. 步数不连续 → 请求整局重放 ---------- */
(function(){
  const { A, B } = pair({ W:11, H:19 });
  let synced = '';
  B.NET.transport.sync = r => { synced = r || 'sync'; };

  ok(untilTurn(A, B, 0), '乱序：推进到红方手番');

  const ply0 = B.G.ply;
  const to = randMove(A).to;
  const r = B.netRemoteMove({ to:to, seq:B.G.ply + 99, hash:null, seat:0 });
  ok(r === false && synced !== '', '乱序：seq 不连续时请求重放而不是硬套' + (synced ? '（' + synced + '）' : ''));
  ok(B.G.ply === ply0 && B.NET.dead === false, '乱序：没有把局面写坏');
})();

/* ---------- 6. 整局重放：断线 / 刷新 / hash 对不上都靠它 ---------- */
(function(){
  const { A, B } = pair({ W:11, H:19 });
  let n = 0;
  while (A.G.winner === null && n < 60){ if (!stepRandom(A, B)) break; n++; }

  const moves = A.G.moves.map(m => m.to);
  const h = A.hashOf();

  /* 模拟 B 掉线后重连：把它的盘面彻底打乱，再凭 moves 重建 */
  B.G.owner.clear();
  B.G.pos = 0;
  B.G.turn = 1;
  B.G.ply = 0;
  B.G.moves.length = 0;

  const okReplay = B.netReplay(moves, h);
  ok(okReplay === true, '重放：从 0 重建 ' + moves.length + ' 步成功');
  ok(B.hashOf() === h, '重放：重连后两端 hash 一致');
  ok(B.G.ply === moves.length, '重放：步数对齐（' + B.G.ply + '/' + moves.length + '）');
  ok(B.G.history.length === 0, '重放：静默模式不往悔棋栈里塞 ' + moves.length + ' 份快照');

  /* 重放也用于「对手着法非法」之后的兜底校验 */
  const bad = B.netReplay([(moves[0] + 3) % B.G.N], null);
  ok(bad === false, '重放：非法着法串被拒绝');
})();

/* ---------- 7. 联机锁：悔棋 / 重开 / 改规则 ---------- */
(function(){
  const { A } = pair({ W:11, H:19 });
  ok(A.undoBlock() !== null, '联机锁：undoBlock 给出拒绝理由（' + A.undoBlock() + '）');

  /* 还没进房时可以调规则（房主就是拿当前设置开房的） */
  ok(A.netLocked('规则') === false, '联机锁：未进房时规则仍可调');
  /* 进了房才锁死 */
  A.NET.room = 'TESTRM';
  ok(A.netLocked('规则') === true, '联机锁：进房后规则开关被拦截');
  A.NET.room = null;

  ok(A.isHumanTurn() === true, '联机锁：轮到自己时棋盘可点');
})();

console.log(fail ? ('\n=== ' + fail + ' 项未通过 ===') : '\n=== 全部通过 ===');
process.exit(fail ? 1 : 0);
