/*
 * 双浏览器联机验证：先手轮换
 * ------------------------------------------------------------
 * 真起 server.js、真开两个浏览器上下文（各自一份 localStorage），
 * 走真实 UI：选联机 → 填码进房 → 点棋盘落子 → 认输 → 双方重开 →
 * 断言第二局换人先手、两端盘面一致。
 */
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('D:/DeepSeek Harness Workspace/G-line - compute/node_modules/playwright');

const PORT = 8931;
const BASE = 'http://127.0.0.1:' + PORT + '/';
const CODE = 'FIRST1';

let fail = 0;
const ok = (c, m) => { console.log((c ? 'PASS  ' : 'FAIL  ') + m); if (!c) fail++; };
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function waitFor(fn, ms = 8000, step = 120){
  const t0 = Date.now();
  for (;;){
    if (await fn()) return true;
    if (Date.now() - t0 > ms) return false;
    await sleep(step);
  }
}

(async () => {
  const srv = spawn(process.execPath, ['server.js', String(PORT)],
                    { cwd: path.resolve(__dirname, '..'), stdio: 'ignore' });
  await waitFor(async () => { try { const r = await fetch(BASE + 'api/info'); return r.ok; } catch(e){ return false; } }, 10000);

  const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe' });

  async function mk(name){
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await ctx.newPage();
    page.on('dialog', d => d.accept());
    page.on('pageerror', e => console.log('  [pageerror ' + name + '] ' + e.message));
    return page;
  }

  const A = await mk('A'), B = await mk('B');
  await A.goto(BASE); await B.goto(BASE);
  await sleep(400);

  /* ---- 1. 房主建房 ---- */
  await A.click('[data-seg="mode"] button[data-val="net"]');
  await sleep(200);
  await A.fill('#netName', '甲');
  await A.fill('#netCodeIn', CODE);
  await A.click('#btnEnterRoom');
  ok(await waitFor(() => A.evaluate(() => !!(window.__gline.NET && window.__gline.NET.room))), '甲：进入房间 ' + CODE);

  /* ---- 2. 访客从邀请链接进来 ---- */
  await B.goto(BASE + '?room=' + CODE);
  await sleep(300);
  await B.fill('#netName', '乙');
  await B.click('#btnEnterRoom');
  ok(await waitFor(() => B.evaluate(() => window.__gline.NET.seat === 1)), '乙：坐进座位 1');

  /* ---- 3. 第一局：甲执红先手 ---- */
  await sleep(400);
  const g1 = await A.evaluate(() => ({
    side: window.__gline.NET.side, seat: window.__gline.NET.seat,
    firstSeat: window.__gline.NET.firstSeat, turn: window.__gline.G.turn,
    first: (document.querySelector('#netFirst') || {}).textContent
  }));
  ok(g1.seat === 0 && g1.side === 0 && g1.turn === 0, '第一局：甲座位 0、执红、红先走');
  ok(/你（红方先走）/.test(g1.first || ''), '卡片上写着「你（红方先走）」：' + g1.first);
  const b1 = await B.evaluate(() => window.__gline.NET.side);
  ok(b1 === 1, '第一局：乙执蓝');

  /* ---- 4. 真实点棋盘走 6 手 ---- */
  async function pointOf(page, to){
    return page.evaluate((t) => {
      const G = window.__gline.G, cv = document.querySelector('canvas');
      const x = t % G.W, y = (t / G.W) | 0;
      const fx = G.flip ? G.W - 1 - x : x, fy = G.flip ? G.H - 1 - y : y;
      const r = cv.getBoundingClientRect();
      return { x: r.left + G.pad + fx * G.cell, y: r.top + G.pad + fy * G.cell };
    }, to);
  }
  async function clickMove(page){
    const to = await page.evaluate(() => {
      const A = window.__gline, G = A.G;
      if (G.turn !== A.NET.side || G.winner !== null) return -1;
      if (G.anim || G.pending || A.NET.queue.length) return -1;
      const ms = A.movesAt(G.pos, G.restrict);
      return ms.length ? ms[(Math.random() * ms.length) | 0].to : -1;
    });
    if (to < 0) return false;
    const p = await pointOf(page, to);
    await page.mouse.click(p.x, p.y);
    return true;
  }

  let played = 0;
  for (let i = 0; i < 40 && played < 6; i++){
    const turn = await A.evaluate(() => window.__gline.G.turn);
    const who = turn === 0 ? A : B;                     // 阵营 0 = 红
    const mine = await who.evaluate(() => window.__gline.G.turn === window.__gline.NET.side);
    const other = await (turn === 0 ? B : A).evaluate(() => window.__gline.G.turn === window.__gline.NET.side);
    if (!mine && !other){ await sleep(150); continue; }
    const mover = mine ? who : (turn === 0 ? B : A);
    if (await clickMove(mover)) played++;
    await sleep(220);
  }
  ok(played >= 5, '真实点击走了 ' + played + ' 手');
  await sleep(500);

  const sync1 = await Promise.all([A, B].map(p => p.evaluate(() => ({
    ply: window.__gline.G.ply, hash: window.__gline.hashOf()
  }))));
  ok(sync1[0].ply === sync1[1].ply && sync1[0].hash === sync1[1].hash,
     '走完 ' + sync1[0].ply + ' 手后两端盘面一致');

  /* ---- 5. 甲认输 → 乙（蓝）胜 ---- */
  await A.click('#btnNetResign');
  await sleep(600);
  const over = await Promise.all([A, B].map(p => p.evaluate(() => ({
    winner: window.__gline.G.winner, reason: window.__gline.G.reason,
    txt: (document.querySelector('#rsWhy') || {}).textContent || document.querySelector('.result')?.textContent || ''
  }))));
  ok(over[0].winner === 1 && over[1].winner === 1, '甲认输：两端都判蓝方（阵营 1）胜');
  ok(over[0].reason === 'resign' && /认输/.test(over[0].txt || ''), '结果面板写明「认输」');

  /* ---- 6. 双方各点一次「申请重开」 ---- */
  await A.click('#btnNetRematch');
  await sleep(400);
  await B.click('#btnNetRematch');
  /* 两端都要收到 rematch 广播，单看一边会撞上 WS 还没到的空档 */
  const both2 = await waitFor(async () => {
    const s = await Promise.all([A, B].map(p => p.evaluate(() => window.__gline.NET.gameNo)));
    return s[0] === 1 && s[1] === 1;
  }, 8000);
  ok(both2, '重开成功：两端都进入第 2 局');
  await sleep(300);

  const g2 = await Promise.all([A, B].map(p => p.evaluate(() => ({
    side: window.__gline.NET.side, seat: window.__gline.NET.seat,
    turn: window.__gline.G.turn, ply: window.__gline.G.ply,
    first: (document.querySelector('#netFirst') || {}).textContent,
    p0: (document.querySelector('#netP0') || {}).textContent
  }))));
  ok(g2[0].side === 1, '第二局：甲换成蓝方（座位 0 但执蓝）');
  ok(g2[1].side === 0, '第二局：乙换成红方（座位 1 但执红 = 先手）');
  ok(g2[0].turn === 0 && g2[0].ply === 0, '第二局：盘面清空，红方起手');
  ok(/对手（红方先走）/.test(g2[0].first || ''), '甲的卡片写「对手（红方先走）」：' + g2[0].first);
  ok(/乙/.test(g2[0].p0 || ''), '甲卡片上的「红方」写着乙：' + g2[0].p0);

  /* 乙先手：甲点棋盘必须无效，乙能落子 */
  const aClick = await clickMove(A);
  await sleep(300);
  const plyAfterA = await A.evaluate(() => window.__gline.G.ply);
  ok(!aClick || plyAfterA === 0, '第二局：甲（蓝）点棋盘不生效');
  const bClick = await clickMove(B);
  await sleep(500);
  const plyAfterB = await A.evaluate(() => window.__gline.G.ply);
  ok(bClick && plyAfterB === 1, '第二局：乙（红）落子成功，甲那边也走到第 1 手');

  const sync2 = await Promise.all([A, B].map(p => p.evaluate(() => ({ ply: window.__gline.G.ply, hash: window.__gline.hashOf() }))));
  ok(sync2[0].ply === sync2[1].ply && sync2[0].hash === sync2[1].hash, '第二局：换边后两端仍然一致');

  await A.screenshot({ path: 'tests/out/net-first-a.png' });
  await B.screenshot({ path: 'tests/out/net-first-b.png' });

  await browser.close();
  srv.kill();
  console.log(fail ? '\n有 ' + fail + ' 项失败' : '\n=== 全部通过 ===');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
