/* 联机悔棋（server 层）
 *
 * 悔棋这件事的关键不是「弹个确认框」，而是**着法序列只能有一份权威**。
 * 这里测的就是那份权威怎么被裁剪：
 *   申请 → 对方同意 → moves 截断 → seq 跟着改 → 广播里带着新序列。
 *
 * 另外守住两条边界：
 *   1. 一次只能退一手（to 必须正好是 moves.length-1）——
 *      否则一个写错的客户端能一口气抹掉整局，而对手只看到「同意悔棋」；
 *   2. 申请递过去的时间里有人落子，申请立即作废 ——
 *      「最后一手」已经换了，再退就是退别人的手。
 */
const { spawn } = require('child_process');

const PORT = 8933;
const BASE = 'http://127.0.0.1:' + PORT;

let fail = 0;
const ok = (c, m) => { console.log((c ? 'PASS  ' : 'FAIL  ') + m); if (!c) fail++; };
const sleep = ms => new Promise(r => setTimeout(r, ms));

const srv = spawn(process.execPath, ['server.js', String(PORT)], { stdio: 'ignore' });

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
const get = p => fetch(BASE + p).then(async r => ({ status:r.status, body: await r.json().catch(() => null) }));

/* 收推送：把收到的 JSON 逐条塞进数组，测试里按类型找 */
function wsOpen(code, token, bag){
  return new Promise((resolve, reject) => {
    const ws = new WebSocket('ws://127.0.0.1:' + PORT + '/api/room/' + code + '/ws?token=' + token);
    const t = setTimeout(() => reject(new Error('WS 连接超时')), 5000);
    ws.addEventListener('open', () => { clearTimeout(t); resolve(ws); });
    ws.addEventListener('error', () => { clearTimeout(t); reject(new Error('WS 连接失败')); });
    ws.addEventListener('message', ev => {
      try { bag.push(JSON.parse(ev.data)); } catch(e){}
    });
  });
}
const last = (bag, t) => {
  for (let i = bag.length - 1; i >= 0; i--) if (bag[i].t === t) return bag[i];
  return null;
};

(async () => {
  if (!await waitUp()){ console.log('FAIL  服务没起来'); srv.kill(); process.exit(1); }
  ok(true, '服务已启动');

  const cfg = { W:11, H:19, cover:false, life:false, lifeLen:3, lastStand:false };
  const a = await post('/api/room', { name:'红', cfg });
  const code = a.body.code, t0 = a.body.token;
  const b = await post('/api/room/' + code + '/join', { name:'蓝' });
  const t1 = b.body.token;

  const act = (tok, body) => post('/api/room/' + code + '/act?token=' + tok, body);
  const mv  = (tok, to, seq) => post('/api/room/' + code + '/move?token=' + tok, { to, seq, hash:'h' + seq });
  const state = async () => (await get('/api/room/' + code + '/state?token=' + t0)).body;

  /* ---- 先下三手 ---- */
  ok((await mv(t0, 105, 1)).status === 200, '落子 1');
  ok((await mv(t1, 106, 2)).status === 200, '落子 2');
  ok((await mv(t0, 107, 3)).status === 200, '落子 3');

  /* ---- 只能退一手 ---- */
  const far = await act(t0, { kind:'undoReq', to:0 });
  ok(far.status === 400 && far.body.error === 'not last move',
     '想退到开局（to=0）：拒绝，只能退最后那一手');

  const none = await act(t0, { kind:'undoAns', accept:true });
  ok(none.status === 409 && none.body.error === 'no request', '没有申请时回应：409 no request');

  /* ---- 正常申请 ---- */
  const bag = [];
  const ws1 = await wsOpen(code, t1, bag);
  await sleep(120);

  const req = await act(t0, { kind:'undoReq', to:2 });
  ok(req.status === 200 && req.body.to === 2, '红方申请悔棋：to=2（保留前两手）');
  await sleep(120);
  ok(last(bag, 'undoReq') && last(bag, 'undoReq').by === 0 && last(bag, 'undoReq').to === 2,
     '蓝方实时收到 undoReq（by=0, to=2）');

  const st = await state();
  ok(st.undo && st.undo.by === 0 && st.undo.to === 2, '刷新 / 重连也能从 state 里拿到待回应的申请');

  /* ---- 自己不能同意自己 ---- */
  const self = await act(t0, { kind:'undoAns', accept:true });
  ok(self.status === 403 && self.body.error === 'own request', '申请方不能自己同意（403）');

  /* ---- 拒绝 ---- */
  const no = await act(t1, { kind:'undoAns', accept:false });
  ok(no.status === 200 && no.body.accepted === false, '蓝方拒绝：200，accepted=false');
  const st2 = await state();
  ok(st2.moves.length === 3 && st2.seq === 3, '拒绝后着法一手不少（3 手 / seq=3）');
  ok(st2.undo === null, '拒绝后申请清空');
  await sleep(100);
  ok(!!last(bag, 'undoNo') && last(bag, 'undoNo').by === 1, '蓝方收到 undoNo（by=1）');

  /* ---- 同意 ---- */
  ok((await act(t1, { kind:'undoReq', to:2 })).status === 200, '换蓝方申请（to=2）');
  const yes = await act(t0, { kind:'undoAns', accept:true });
  ok(yes.status === 200 && yes.body.accepted === true && yes.body.seq === 2,
     '红方同意：着法截断到 seq=2');

  const st3 = await state();
  ok(st3.moves.length === 2 && st3.seq === 2, '权威序列变成 2 手');
  await sleep(120);
  const bu = last(bag, 'undo');
  ok(bu && bu.to === 2 && Array.isArray(bu.moves) && bu.moves.length === 2,
     '广播 undo 里带着截断后的完整序列（两边拿同一份重放）');
  ok(bu.moves[0] === 105 && bu.moves[1] === 106, '保留下来的正是前两手（105, 106）');

  /* ---- 退完之后还能接着下，序号对得上 ---- */
  const m4 = await mv(t0, 108, 3);
  ok(m4.status === 200 && m4.body.seq === 3, '退完再落子：seq=3 被接受（序号跟着退回来了）');

  /* ---- 申请期间有人落子：申请作废 ---- */
  const req2 = await act(t1, { kind:'undoReq', to:2 });
  ok(req2.status === 200, '蓝方再申请（to=2）');
  const m5 = await mv(t0, 109, 4);
  ok(m5.status === 200, '申请悬着时红方落子：这手仍然被接受');
  const st4 = await state();
  ok(st4.undo === null, '落子之后申请自动作废');
  await sleep(100);
  ok(last(bag, 'undoNo') && last(bag, 'undoNo').reason === 'moved', '双方收到「申请作废」（reason=moved）');

  const stale = await act(t0, { kind:'undoAns', accept:true });
  ok(stale.status === 409 && stale.body.error === 'no request', '作废之后再同意：409');

  /* ---- 撤销申请 ---- */
  ok((await act(t0, { kind:'undoReq', to:3 })).status === 200, '红方申请（to=3）');
  const cancel = await act(t0, { kind:'undoCancel' });
  ok(cancel.status === 200, '申请方可以撤销');
  ok((await state()).undo === null, '撤销后申请清空');

  const cancelOther = await act(t1, { kind:'undoCancel' });
  ok(cancelOther.status === 200, '别人撤销（本来就没有）：幂等，不报错');

  /* ---- 终局后不许悔 ---- */
  await act(t0, { kind:'resign' });
  const over = await act(t0, { kind:'undoReq', to:2 });
  ok(over.status === 409 && over.body.error === 'not playing', '对局结束后申请：409 not playing');

  ws1.close();

  console.log(fail ? ('\n=== ' + fail + ' 项未通过 ===') : '\n=== 全部通过 ===');
  srv.kill();
  process.exit(fail ? 1 : 0);
})().catch(e => {
  console.log('FAIL  异常：' + e.message);
  srv.kill();
  process.exit(1);
});
