/* 掉线判胜（server 层）
 *
 * 别的测试文件都不开这个口子，这里单独起一个 grace 只有 1.2 秒的服务，
 * 才能把「宽限期内不能判」「在线不能判」「超时可以判」三件事在几秒内跑完。
 *
 * 另外验一下 seats[].offlineMs：服务端报的是「已经掉了多久」，
 * 不是「什么时候掉的」—— 手机时钟经常和电脑差几分钟。
 */
const { spawn } = require('child_process');

const PORT = 8931;
const BASE = 'http://127.0.0.1:' + PORT;
const GRACE = 1200;

let fail = 0;
const ok = (c, m) => { console.log((c ? 'PASS  ' : 'FAIL  ') + m); if (!c) fail++; };
const sleep = ms => new Promise(r => setTimeout(r, ms));

const srv = spawn(process.execPath, ['server.js', String(PORT)], {
  stdio: 'ignore',
  env: Object.assign({}, process.env, { GLINE_GRACE_MS: String(GRACE) })
});

async function waitUp(){
  for (let i = 0; i < 60; i++){
    try { const r = await fetch(BASE + '/api/info'); if (r.ok) return true; } catch(e){}
    await sleep(150);
  }
  return false;
}
function post(p, body){
  return fetch(BASE + p, {
    method:'POST',
    headers:{ 'Content-Type':'application/json' },
    body: JSON.stringify(body || {})
  }).then(async r => ({ status:r.status, body: await r.json().catch(() => null) }));
}
function get(p){
  return fetch(BASE + p).then(async r => ({ status:r.status, body: await r.json().catch(() => null) }));
}
function wsOpen(code, token){
  return new Promise((resolve, reject) => {
    const ws = new WebSocket('ws://127.0.0.1:' + PORT + '/api/room/' + code + '/ws?token=' + token);
    const t = setTimeout(() => reject(new Error('WS 连接超时')), 5000);
    ws.addEventListener('open', () => { clearTimeout(t); resolve(ws); });
    ws.addEventListener('error', () => { clearTimeout(t); reject(new Error('WS 连接失败')); });
  });
}

(async () => {
  if (!await waitUp()){ console.log('FAIL  服务没起来'); srv.kill(); process.exit(1); }
  ok(true, '服务已启动（grace=' + GRACE + 'ms）');

  const cfg = { W:11, H:19, cover:false, life:false, lifeLen:3, lastStand:false };
  const a = await post('/api/room', { name:'红', cfg });
  const t0 = a.body.token, code = a.body.code;
  const b = await post('/api/room/' + code + '/join', { name:'蓝' });
  const t1 = b.body.token;

  /* ---- 一手没下不算一局 ---- */
  const c0 = await post('/api/room/' + code + '/act?token=' + t1, { kind:'claim' });
  ok(c0.status === 409 && c0.body.error === 'no moves', '还没落子：不许判胜（人没来不是棋局）');

  /* ---- 在线不能判 ---- */
  const ws0 = await wsOpen(code, t0);
  await sleep(150);

  const st1 = await get('/api/room/' + code + '/state?token=' + t1);
  ok(st1.body.graceMs === GRACE, '状态里带下了宽限期（' + st1.body.graceMs + 'ms）');
  ok(st1.body.seats[0].online === true && st1.body.seats[0].offlineMs === 0,
     '在线时 offlineMs 为 0');

  const mv = await post('/api/room/' + code + '/move?token=' + t0, { to:105, seq:1, hash:'h1' });
  ok(mv.status === 200, '先落一手（判胜要求局面已经开始）');

  const c1 = await post('/api/room/' + code + '/act?token=' + t1, { kind:'claim' });
  ok(c1.status === 409 && c1.body.error === 'opponent online', '对手在线：不许判胜');

  /* ---- 断开后开始计时 ---- */
  ws0.close();
  await sleep(250);
  const st2 = await get('/api/room/' + code + '/state?token=' + t1);
  ok(st2.body.seats[0].online === false, 'WS 断开后标为离线');
  ok(st2.body.seats[0].offlineMs >= 150, 'offlineMs 开始累加（' + st2.body.seats[0].offlineMs + 'ms）');

  const c2 = await post('/api/room/' + code + '/act?token=' + t1, { kind:'claim' });
  ok(c2.status === 409 && c2.body.error === 'still in grace' && c2.body.wait >= 1,
     '宽限期内：不许判，并回报还要等几秒（' + c2.body.wait + 's）');

  /* ---- 重回房间，计时清零 ---- */
  const ws0b = await wsOpen(code, t0);
  await sleep(150);
  const st3 = await get('/api/room/' + code + '/state?token=' + t1);
  ok(st3.body.seats[0].online === true && st3.body.seats[0].offlineMs === 0,
     '对手回来：计时清零');
  ws0b.close();
  await sleep(150);

  /* ---- 超时可以判 ---- */
  await sleep(GRACE + 200);
  const c3 = await post('/api/room/' + code + '/act?token=' + t1, { kind:'claim' });
  ok(c3.status === 200 && c3.body.winner === 1, '超过宽限期：判胜通过，胜者是蓝方');

  const st4 = await get('/api/room/' + code + '/state?token=' + t1);
  ok(st4.body.status === 'over', '判胜后房间状态 over');

  const c4 = await post('/api/room/' + code + '/act?token=' + t1, { kind:'claim' });
  ok(c4.status === 200 && c4.body.already === true, '重复判胜：幂等，不再改结果');

  /* 判胜之后重开仍然可用（双方同意） */
  const r1 = await post('/api/room/' + code + '/act?token=' + t1, { kind:'rematch' });
  const r2 = await post('/api/room/' + code + '/act?token=' + t0, { kind:'rematch' });
  ok(r1.status === 200 && r2.body.waiting === false, '判胜之后仍可正常重开');

  console.log(fail ? ('\n=== ' + fail + ' 项未通过 ===') : '\n=== 全部通过 ===');
  srv.kill();
  process.exit(fail ? 1 : 0);
})().catch(e => {
  console.log('FAIL  异常：' + e.message);
  srv.kill();
  process.exit(1);
});
