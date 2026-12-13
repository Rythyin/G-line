/* G-LINE 联机 · 先手轮换测试
 * ------------------------------------------------------------
 * 需求：联机对战**总是轮流先手**，跟「我方执子」选什么（红/蓝/随机）无关。
 *
 * 这个游戏只有红方先走，所以「先手」= 「谁执红」。实现上把两件事分开了：
 *   座位 seat —— 身份，谁先进房（0 / 1），令牌、悔棋申请都认它；
 *   阵营 side —— 这一局执红还是执蓝（0 红 / 1 蓝），G.turn 比的是它。
 * 服务端每开一局翻转 firstSeat（红方坐哪个座位），客户端再把座位换成阵营。
 *
 * 两道关都要测：
 *   A. 服务端：重开一次翻一次，认输/判胜不翻，winner 报的是阵营不是座位；
 *   B. 客户端：收到 rematch 之后阵营换边、先手换人、视角跟着换，
 *      并且「补漏」那条 state 路径也能把阵营纠回来。
 */
const { spawn } = require('child_process');
const fs = require('fs');
const vm = require('vm');

let fail = 0;
const ok = (c, m) => { console.log((c ? 'PASS  ' : 'FAIL  ') + m); if (!c) fail++; };
const sleep = ms => new Promise(r => setTimeout(r, ms));

/* ============================================================
   A. 服务端
   ============================================================ */
const PORT = 8924;
const BASE = 'http://127.0.0.1:' + PORT;
const srv = spawn(process.execPath, ['server.js', String(PORT)], { stdio: 'ignore' });

async function waitUp(){
  for (let i = 0; i < 60; i++){
    try { const r = await fetch(BASE + '/api/info'); if (r.ok) return true; } catch(e){}
    await sleep(200);
  }
  return false;
}
function post(path, body){
  return fetch(BASE + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body || {})
  }).then(async r => ({ status: r.status, body: await r.json().catch(() => null) }));
}

(async () => {
  if (!await waitUp()){ console.log('FAIL  服务没起来'); srv.kill(); process.exit(1); }
  console.log('--- A. 服务端：firstSeat 的翻转时机 ---');

  const cfg = { W: 7, H: 15, cover: false, life: false, lifeLen: 5, lastStand: false };
  const a = await post('/api/room', { name: '甲', cfg: cfg });
  ok(a.status === 200, '建房成功 ' + (a.body && a.body.code));
  ok(a.body.firstSeat === 0, '第一局：房主（座位 0）执红先手');
  const code = a.body.code, t0 = a.body.token;

  const b = await post('/api/room/' + code + '/join', { name: '乙' });
  ok(b.status === 200 && b.body.seat === 1, '第二个人坐座位 1');
  ok(b.body.firstSeat === 0, '进房时也带来 firstSeat（新来的人靠它算阵营）');
  const t1 = b.body.token;

  /* 一个人点重开：不翻。否则「申请一下」就能改先手 */
  await post('/api/room/' + code + '/act?token=' + t0, { kind:'rematch' });
  let st = await fetch(BASE + '/api/room/' + code + '/state?token=' + t0).then(r => r.json());
  ok(st.firstSeat === 0, '只有一方申请重开：先手不动');

  /* 两边都同意：翻一次 */
  const r1 = await post('/api/room/' + code + '/act?token=' + t1, { kind:'rematch' });
  ok(r1.body.firstSeat === 1, '双方都同意后：firstSeat 翻成 1（换人执红）');
  ok(r1.body.gameNo === 1, '同时记下这是第 2 局（gameNo=1）');

  st = await fetch(BASE + '/api/room/' + code + '/state?token=' + t0).then(r => r.json());
  ok(st.firstSeat === 1 && st.seq === 0, 'state 里能看到新的 firstSeat，且着法已清空');

  /* 再重开一次：翻回来 */
  await post('/api/room/' + code + '/act?token=' + t0, { kind:'rematch' });
  const r2 = await post('/api/room/' + code + '/act?token=' + t1, { kind:'rematch' });
  ok(r2.body.firstSeat === 0, '第二局之后：又翻回 0（两边轮流，不是谁一直先手）');

  /* 认输不翻：先手只在「开新局」时换 */
  await post('/api/room/' + code + '/act?token=' + t0, { kind:'resign' });
  st = await fetch(BASE + '/api/room/' + code + '/state?token=' + t1).then(r => r.json());
  ok(st.status === 'over', '认输后这局结束');
  ok(st.firstSeat === 0, '认输不翻先手（要等真正开下一局才换）');
  ok(st.winner === 1, '认输：winner 报的是阵营（座位 0 认输 → 蓝方胜 = 1），不是座位号');

  srv.kill();

  /* ============================================================
     B. 客户端
     ============================================================ */
  console.log('\n--- B. 客户端：座位 → 阵营的换算与换边 ---');

  const html = fs.readFileSync('index.html', 'utf8');
  const js = html.match(/<script>([\s\S]*?)<\/script>/)[1];

  const anyObj = new Proxy(function(){ return anyObj; }, {
    get: (t, k) => (k === 'measureText' ? (() => ({ width: 24 })) : anyObj),
    apply: () => anyObj, set: () => true, has: () => true
  });
  function makeEl(){
    return {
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
  }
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
        setItem: (k, v) => { store[k] = v; },
        removeItem: k => { delete store[k]; }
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

  const cfg2 = { W:7, H:15, cover:false, life:false, lifeLen:5, lastStand:false };
  const A = sandbox(), B = sandbox();

  /* 座位 0 = 甲，座位 1 = 乙；第一局甲执红 */
  A.NET.firstSeat = 0; B.NET.firstSeat = 0;
  A.netStart(cfg2, 0);
  B.netStart(cfg2, 1);

  ok(A.NET.seat === 0 && A.NET.side === 0, '甲：座位 0 → 阵营 0（红，先手）');
  ok(B.NET.seat === 1 && B.NET.side === 1, '乙：座位 1 → 阵营 1（蓝，后手）');
  ok(A.G.turn === 0 && B.G.flip === true, '第一局：红先走，且乙的视角翻转（自己的蓝色在下）');

  /* 第一手必须由甲来下 */
  const m0 = A.movesAt(A.G.pos, A.G.restrict)[0];
  ok(A.netLocalMove(m0.to) === true, '第一局第一手：甲（红）能落子');
  ok(B.netLocalMove(B.movesAt(B.G.pos, B.G.restrict)[0].to) === false, '第一局第一手：乙（蓝）点棋盘无效');

  /* ---- 服务端说：新的一局，换乙执红 ---- */
  const rematch = { t:'rematch', firstSeat:1, gameNo:1, cfg:cfg2, seats:[null, null] };
  A.netOnServer(rematch); B.netOnServer(rematch);

  ok(A.NET.side === 1 && B.NET.side === 0, '重开后：甲变蓝、乙变红（阵营跟着座位与 firstSeat 算）');
  ok(B.G.turn === 0, '重开后：新局从红方起手，而红方现在是乙');
  ok(B.netLocalMove(B.movesAt(B.G.pos, B.G.restrict)[0].to) === true, '第二局第一手：乙（红）能落子');
  ok(A.netLocalMove(A.movesAt(A.G.pos, A.G.restrict)[0].to) === false, '第二局第一手：甲（蓝）点棋盘无效');

  /* 视角：甲现在执蓝，应该自动翻过来；乙执红，翻回去 */
  ok(A.G.flip === true, '第二局：甲的视角自动翻转（现在执蓝）');
  ok(B.G.flip === false, '第二局：乙的视角翻回来（现在执红）');

  /* 名字也要跟着阵营走：HUD 上「红方」必须写着执红那个人的名字 */
  ok(A.sideName(0) !== undefined, 'sideName 可调用');
  A.NET.seats = [{ name:'甲' }, { name:'乙' }];
  B.NET.seats = [{ name:'甲' }, { name:'乙' }];
  ok(A.sideName(0) === '乙' && A.sideName(1) === '甲', '联机下 sideName(红) 取的是执红那个人（乙），不是座位 0');
  ok(B.sideName(0) === '乙' && B.sideName(1) === '甲', '两端一致：红方都显示乙');

  /* ---- 补漏：rematch 广播丢了，靠 state 里的 firstSeat 纠回来 ---- */
  A.NET.firstSeat = 0;               // 假装甲没收到广播
  A.netStart(cfg2, 0);
  ok(A.NET.side === 0, '（构造）甲误以为这一局还执红');
  A.netOnServer({ t:'state', code:'ABCDEF', firstSeat:1, gameNo:1, moves:[], seats:[null,null],
                  cfg:cfg2, status:'playing', seq:0 });
  ok(A.NET.side === 1, '漏掉的换边由 state 纠正：甲这一局其实是蓝方');

  /* ---- 下到一半不换边：state 说 firstSeat 变了也不该清盘 ---- */
  const before = A.G.ply;
  A.netOnServer({ t:'state', code:'ABCDEF', firstSeat:0, gameNo:2, moves:[], seats:[null,null],
                  cfg:cfg2, status:'playing', seq:0 });
  ok(A.G.ply === before, '盘面非空时 state 不触发重开局（宁可等重放，也不静默清盘）');

  /* ---- 观战者没有阵营 ---- */
  const C = sandbox();
  C.NET.firstSeat = 1;
  C.netStart(cfg2, -1);
  ok(C.NET.side === -1, '观战者：没有阵营（side = -1）');
  ok(C.netLocalMove(0) === false, '观战者：落子被拒');

  console.log(fail ? '\n有 ' + fail + ' 项失败' : '\n=== 全部通过 ===');
  process.exit(fail ? 1 : 0);
})();
