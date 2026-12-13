/* G-LINE 房间层（P2）：自选房间码、观战、离开与回收
 *
 * 三件事各自都容易写错，而且错了不会报错，只会「人进不来」：
 *   1. 输入一个码 → 有就进、没有就开（不能只在随机码上正确）；
 *   2. 座位满了 → 观战，只读，不能替人落子认输；
 *   3. 离开 → 座位留着（凭码能回来），两个人都走了才把码放回去。
 */
const { spawn } = require('child_process');
const http = require('http');

const PORT = 8929;
const BASE = 'http://127.0.0.1:' + PORT;

let fail = 0;
const ok = (c, m) => { console.log((c ? 'PASS  ' : 'FAIL  ') + m); if (!c) fail++; };
const sleep = ms => new Promise(r => setTimeout(r, ms));

const srv = spawn(process.execPath, ['server.js', String(PORT)], {
  stdio: 'ignore', env: Object.assign({}, process.env, { GLINE_GRACE_MS: '400' })
});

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
function get(path){
  return fetch(BASE + path).then(async r => ({ status: r.status, body: await r.json().catch(() => null) }));
}

/* 收一段 SSE，返回文本；agent:false 才能真的断掉 */
function sse(path, ms){
  return new Promise(resolve => {
    let buf = '';
    const req = http.get({ host:'127.0.0.1', port:PORT, path:path, agent:false }, res => {
      res.setEncoding('utf8');
      res.on('data', d => { buf += d; });
    });
    setTimeout(() => { try { req.destroy(); } catch(e){} resolve(buf); }, ms || 800);
  });
}

const CFG = { W: 11, H: 19, cover:false, life:false, lifeLen:3, lastStand:false };

(async () => {
  if (!await waitUp()){ console.log('FAIL  服务没起来'); srv.kill(); process.exit(1); }
  ok(true, '服务已启动');

  /* ---------------- 自选房间码 ---------------- */
  console.log('\n[1] 自选房间码：输入哪个进哪个');

  const a = await post('/api/room', { code:'AAAAAA', name:'房主', cfg:CFG });
  ok(a.status === 200 && a.body.code === 'AAAAAA', '不存在的码 → 直接用这个码开房');
  ok(a.body.role === 'host' && a.body.seat === 0, '开房的人坐红方（role=host）');
  const t0 = a.body.token;

  const lower = await post('/api/room', { code:'abc234', name:'小写', cfg:CFG });
  ok(lower.status === 200 && lower.body.code === 'ABC234', '小写自动转大写（ABC234）');

  const short = await post('/api/room', { code:'ABC', name:'短', cfg:CFG });
  ok(short.status === 400 && short.body.error === 'bad code', '不足 6 位：400 bad code（不偷偷补齐）');

  const weird = await post('/api/room', { code:'AA-AAA', name:'怪', cfg:CFG });
  ok(weird.status === 400, '带符号的码被拒（不会变成一个奇怪的房名）');

  /* ---------------- 用「进入」的语义进别人的房间 ---------------- */
  console.log('\n[2] 码已存在：进那一间，不是另开一间');

  const b = await post('/api/room', { code:'AAAAAA', name:'对手', cfg:{ W:7, H:15, cover:true } });
  ok(b.status === 200 && b.body.seat === 1 && b.body.role === 'guest', '第二个人坐蓝方');
  ok(b.body.cfg.W === 11 && b.body.cfg.H === 19,
     '房间配置以房主为准（客户端传的 7×15 被忽略，实际 ' + b.body.cfg.W + '×' + b.body.cfg.H + '）');
  ok(b.body.moves.length === 0 && b.body.status === 'playing', '进房就能拿到当前着法序列');
  const t1 = b.body.token;

  /* ---------------- 观战 ---------------- */
  console.log('\n[3] 满员后进来的是观战者');

  const c = await post('/api/room', { code:'AAAAAA', name:'看客', cfg:CFG });
  ok(c.status === 200 && c.body.role === 'spec' && c.body.seat === -1, '第三个人是观战（seat=-1）');
  ok(!!c.body.token, '观战者也发一个令牌（推送要用）');

  const specMove = await post('/api/room/AAAAAA/move?token=' + c.body.token, { to:5, seq:1 });
  ok(specMove.status === 403, '观战者落子被拒（403）');
  const specAct = await post('/api/room/AAAAAA/act?token=' + c.body.token, { kind:'resign' });
  ok(specAct.status === 403, '观战者认输被拒（403）');

  /* 观战连接要能收到落子广播 */
  const specStream = sse('/api/room/AAAAAA/events?token=' + c.body.token, 900);
  await sleep(150);
  const mv = await post('/api/room/AAAAAA/move?token=' + t0, { to:105, seq:1, hash:'h1' });
  ok(mv.status === 200, '房主落子成功');
  const specGot = await specStream;
  ok(specGot.indexOf('"t":"move"') >= 0, '观战者实时收到这一手');
  ok(specGot.indexOf('"t":"state"') >= 0, '观战者连上时先收到完整状态');

  /* ---------------- 离开与回收 ---------------- */
  console.log('\n[4] 离开：座位留着，两个人都走才回收');

  const leave0 = await post('/api/room/AAAAAA/act?token=' + t0, { kind:'leave' });
  ok(leave0.status === 200, '房主点离开');

  const still = await get('/api/room/AAAAAA/state?token=' + b.body.token);
  ok(still.status === 200, '房间还在（对手没走，桌子不能拆）');
  ok(still.body.seats[0].online === false && still.body.seats[0].name === '房主',
     '房主标成掉线，但座位还写着他的名字');

  const backIn = await post('/api/room', { code:'AAAAAA', name:'房主', token:t0, cfg:CFG });
  ok(backIn.status === 200 && backIn.body.resumed === true && backIn.body.seat === 0,
     '凭令牌回到原座位（离开不是弃局）');
  ok(backIn.body.moves.length === 1 && backIn.body.moves[0] === 105,
     '回来时接着原来的棋局（着法序列没丢）');

  const leave1 = await post('/api/room/AAAAAA/act?token=' + b.body.token, { kind:'leave' });
  ok(leave1.status === 200, '对手也点离开');
  const leave2 = await post('/api/room/AAAAAA/act?token=' + t0, { kind:'leave' });
  ok(leave2.status === 200, '房主再点离开');

  const gone = await get('/api/room/AAAAAA/state?token=' + t0);
  ok(gone.status === 404, '两个人都走了 → 房间立刻回收（404）');

  const again = await post('/api/room', { code:'AAAAAA', name:'新一局', cfg:CFG });
  ok(again.status === 200 && again.body.seat === 0 && again.body.moves.length === 0,
     '房间码立刻可以再用：同一句话开了张新桌子');

  /* ---------------- 邀请链接的进房路径 ---------------- */
  console.log('\n[5] 邀请链接仍走 /join，语义与「进入」一致');

  const j = await post('/api/room/AAAAAA/join', { name:'客人' });
  ok(j.status === 200 && j.body.seat === 1, '空位还在 → 直接坐上蓝方');

  const j3 = await post('/api/room/AAAAAA/join', { name:'客人2' });
  ok(j3.status === 200 && j3.body.role === 'spec', '再来一个人 → 观战，不是 409');

  const noRoom = await post('/api/room/ZZZZZZ/join', { name:'迷路的' });
  ok(noRoom.status === 404, '邀请链接指向不存在的房间 → 404（不偷偷开一间）');

  console.log('\n' + (fail ? '=== ' + fail + ' 项未通过 ===' : '=== 全部通过 ==='));
  srv.kill();
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log('FAIL  异常：' + e.message); srv.kill(); process.exit(1); });
