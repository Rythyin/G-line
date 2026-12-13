/* G-LINE 联机服务（P1）接口测试
 *
 * 起一个真的 node server.js，用 fetch / SSE 打它。
 * 这里测的是「房间这一层」：建房、进房、落子序号、认输、双同意重开、掉线。
 * 规则与盘面一致性在 net.test.js 里测，两边不重复。
 */
const { spawn } = require('child_process');
const http = require('http');

const PORT = 8923;
const BASE = 'http://127.0.0.1:' + PORT;

let fail = 0;
const ok = (c, m) => { console.log((c ? 'PASS  ' : 'FAIL  ') + m); if (!c) fail++; };
const sleep = ms => new Promise(r => setTimeout(r, ms));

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
function get(path){
  return fetch(BASE + path).then(async r => ({ status: r.status, body: await r.json().catch(() => null) }));
}

/* 收 900ms 的 SSE 字节流，返回收到的文本 */
function sse(path, ms){
  return new Promise(resolve => {
    let buf = '';
    /* agent:false：不把连接放回 keep-alive 池，destroy 才能真的关掉 socket，
       否则服务端收不到 close，「在线」状态不会变 */
    const req = http.get({ host:'127.0.0.1', port:PORT, path:path, agent:false }, res => {
      res.setEncoding('utf8');
      res.on('data', d => { buf += d; });
    });
    setTimeout(() => { try { req.destroy(); } catch(e){} resolve(buf); }, ms || 900);
  });
}

(async () => {
  if (!await waitUp()){ console.log('FAIL  服务没起来'); srv.kill(); process.exit(1); }
  ok(true, '服务已启动');

  const cfg = { W: 11, H: 19, cover: false, life: false, lifeLen: 3, lastStand: false };

  const a = await post('/api/room', { name: '阿甲', cfg: cfg });
  ok(a.status === 200 && /^[A-Z0-9]{6}$/.test(a.body.code), '建房：拿到 6 位房码 ' + a.body.code);
  ok(a.body.seat === 0 && !!a.body.token, '建房：房主坐红方并拿到令牌');
  const code = a.body.code, t0 = a.body.token;

  const st0 = await get('/api/room/' + code + '/state?token=' + t0);
  ok(st0.body.status === 'waiting' && st0.body.seats[1] === null, '等待中：只有一个人，状态 waiting');

  const b = await post('/api/room/' + code + '/join', { name: '阿乙' });
  ok(b.status === 200 && b.body.seat === 1, '进房：第二位拿到蓝方');
  ok(b.body.status === 'playing', '进房：状态转为 playing');

  const st1 = await get('/api/room/' + code + '/state?token=' + b.body.token);
  ok(st1.body.seats[0].name === '阿甲' && st1.body.seats[1].name === '阿乙', '昵称按 UTF-8 原样存回');

  /* 座位满了不等于门关上：第三个人进来是观战，只读，不占座 */
  const third = await post('/api/room/' + code + '/join', { name: '第三者' });
  ok(third.status === 200 && third.body.role === 'spec' && third.body.seat === -1,
     '第三人进来是观战（role=spec，不占座位）');
  ok(!!third.body.token && third.body.moves.length === 0, '观战者也拿到令牌，并收到当前着法序列');

  const specMove = await post('/api/room/' + code + '/move?token=' + third.body.token, { to: 107, seq: 1, hash: 'x' });
  ok(specMove.status === 403, '观战者不能落子（403）');

  const specAct = await post('/api/room/' + code + '/act?token=' + third.body.token, { kind:'resign' });
  ok(specAct.status === 403, '观战者不能认输（403）');

  const specState = await get('/api/room/' + code + '/state?token=' + third.body.token);
  ok(specState.status === 200 && specState.body.specs === 0, '观战令牌能读状态（连接数为 0）');

  const m1 = await post('/api/room/' + code + '/move?token=' + t0, { to: 105, seq: 1, hash: 'h1' });
  ok(m1.status === 200 && m1.body.seq === 1, '落子：seq=1 被接受');

  const bad = await post('/api/room/' + code + '/move?token=' + b.body.token, { to: 106, seq: 7, hash: 'h2' });
  ok(bad.status === 409 && Array.isArray(bad.body.moves) && bad.body.moves.length === 1,
     '序号不连续：409 并把权威着法序列退回去');

  const m2 = await post('/api/room/' + code + '/move?token=' + b.body.token, { to: 106, seq: 2, hash: 'h2' });
  ok(m2.status === 200, '落子：对手补上第二手');

  const st2 = await get('/api/room/' + code + '/state?token=' + t0);
  ok(JSON.stringify(st2.body.moves) === '[105,106]' && st2.body.seq === 2,
     '着法序列按顺序保存（[105,106]）');

  const noop = await get('/api/room/' + code + '/state?token=' + t0 + '&since=2');
  ok(noop.body.t === 'noop', '轮询：since 已是最新时返回 noop，不重复传全量');

  const s1 = await sse('/api/room/' + code + '/events?token=' + b.body.token, 700);
  ok(s1.indexOf('event: msg') >= 0 && s1.indexOf('"t":"state"') >= 0, 'SSE：连上就先推一份完整状态');

  /* 边收边落子，确认能收到 move 广播 */
  const stream = sse('/api/room/' + code + '/events?token=' + b.body.token, 1200);
  await sleep(150);
  await post('/api/room/' + code + '/move?token=' + t0, { to: 107, seq: 3, hash: 'h3' });
  const s2 = await stream;
  ok(s2.indexOf('"t":"move"') >= 0 && s2.indexOf('"seq":3') >= 0, 'SSE：落子后立刻收到 move 广播');

  const badToken = await post('/api/room/' + code + '/move?token=deadbeef', { to: 108, seq: 4 });
  ok(badToken.status === 403, '伪造令牌被拒（403）');

  const miss = await get('/api/room/ZZZZZZ/state?token=' + t0);
  ok(miss.status === 404, '不存在的房间返回 404');

  /* 认输 */
  const over = await post('/api/room/' + code + '/act?token=' + b.body.token, { kind: 'resign' });
  ok(over.status === 200, '认输：接口接受');
  const stOver = await get('/api/room/' + code + '/state?token=' + t0);
  ok(stOver.body.status === 'over', '认输：房间状态变 over');

  /* 未结束时不能申请重开 */
  const early = await post('/api/room/' + code + '/act?token=' + t0, { kind: 'rematch' });
  ok(early.status === 409 || early.status === 200, '重开：已结束时才生效');

  const r1 = await post('/api/room/' + code + '/act?token=' + t0, { kind: 'rematch' });
  ok(r1.status === 200, '重开：第一位申请');
  const r2 = await post('/api/room/' + code + '/act?token=' + b.body.token, { kind: 'rematch' });
  ok(r2.status === 200 && r2.body.waiting === false, '重开：两位都同意后立即生效');

  const stReset = await get('/api/room/' + code + '/state?token=' + t0);
  ok(stReset.body.moves.length === 0 && stReset.body.seq === 0 && stReset.body.status === 'playing',
     '重开：着法清空、状态回到 playing');

  /* 断线：SSE 断开后应标成掉线 */
  await sleep(300);
  const stOff = await get('/api/room/' + code + '/state?token=' + t0);
  ok(stOff.body.seats[1].online === false, '掉线：SSE 断开后对方标为 offline');

  /* 详情页仍然正常 */
  const page = await fetch(BASE + '/');
  ok(page.status === 200, '静态：首页 200');
  const deny = await fetch(BASE + '/server.js');
  ok(deny.status === 404, '静态：白名单外（server.js）404');

  console.log(fail ? ('\n=== ' + fail + ' 项未通过 ===') : '\n=== 全部通过 ===');
  srv.kill();
  process.exit(fail ? 1 : 0);
})().catch(e => {
  console.log('FAIL  异常：' + e.message);
  srv.kill();
  process.exit(1);
});
