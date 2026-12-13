/*
 * 双浏览器联机端到端自测
 * ----------------------------------------------------------------
 * 交接报告 §七 待办清单里的那件事：让两个**真实浏览器**走完整一局，
 * 而不是拿 Node 假客户端打接口。这一步同时验证了三件事：
 *   1. 浏览器端 WebSocket 通道（客户端从 SSE 切到 WS 后一直没实测过）；
 *   2. 走 Cloudflare 隧道时 WS 不被缓冲（SSE 会被，见交接报告 §八.1）；
 *   3. 刷新 / 掉线之后的自动回房与整局重放。
 *
 * 用法：
 *   node tools/e2e.js                 # 本机 http://127.0.0.1
 *   node tools/e2e.js --tunnel        # 起 cloudflared，走公网地址
 *   node tools/e2e.js --moves 50      # 指定步数（默认 50）
 *   node tools/e2e.js --url https://xxx.trycloudflare.com --no-server
 *                                     # 对着已经在跑的服务测（不自己起）
 *
 * 依赖：只依赖本目录的 cdp.js（零第三方包）和本机 Chrome/Edge。
 */
'use strict';

const { launch, sleep, freePort } = require('./cdp');
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'tests', 'out');

/* ---------------- 参数 ---------------- */
const argv = process.argv.slice(2);
function flag(name) { return argv.indexOf('--' + name) >= 0; }
function opt(name, dflt) {
  const i = argv.indexOf('--' + name);
  if (i < 0 || i + 1 >= argv.length) return dflt;
  return argv[i + 1];
}

const USE_TUNNEL = flag('tunnel');
const NO_SERVER  = flag('no-server');
const TARGET     = opt('url', '');
const WANT_MOVES = Number(opt('moves', 50));
const GRACE_MS   = Number(opt('grace', 0));   // 给了就开掉线判胜那段（默认 60s 等不起）
const VERBOSE    = flag('verbose');

/* ---------------- 输出 ---------------- */
const t0 = Date.now();
function log(msg) { console.log('  ' + msg); }
function ok(msg)   { console.log('  \u2713 ' + msg); }
function bad(msg)  { console.log('  \u2717 ' + msg); }
function head(msg) { console.log('\n' + msg); }
function secs()    { return ((Date.now() - t0) / 1000).toFixed(1) + 's'; }

let failures = 0;
function check(cond, msg, detail) {
  if (cond) { ok(msg); return true; }
  failures++;
  bad(msg + (detail ? ('  —  ' + detail) : ''));
  return false;
}

/* ---------------- 起服务 ---------------- */
async function startServer() {
  const port = await freePort();
  const args = [path.join(ROOT, 'server.js'), String(port)];
  if (USE_TUNNEL) args.push('--tunnel');

  const proc = spawn(process.execPath, args, {
    cwd: ROOT,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: GRACE_MS > 0
      ? Object.assign({}, process.env, { GLINE_GRACE_MS: String(GRACE_MS) })
      : process.env
  });
  let out = '';
  proc.stdout.on('data', d => { out += d.toString(); if (VERBOSE) process.stdout.write(d); });
  proc.stderr.on('data', d => { out += d.toString(); if (VERBOSE) process.stderr.write(d); });

  const local = 'http://127.0.0.1:' + port;

  /* 等端口起来 */
  const t = Date.now();
  for (;;) {
    if (Date.now() - t > 20000) throw new Error('服务 20 秒没起来：\n' + out.slice(-1200));
    try { const r = await fetch(local + '/api/info'); if (r.ok) break; } catch (e) {}
    await sleep(150);
  }

  if (!USE_TUNNEL) return { proc, local, base: local };

  /* 等 cloudflared 打印地址 */
  const tt = Date.now();
  let pub = '';
  while (Date.now() - tt < 60000) {
    const m = /https:\/\/[a-z0-9-]+\.trycloudflare\.com/.exec(out);
    if (m) { pub = m[0]; break; }
    await sleep(200);
  }
  if (!pub) {
    try { proc.kill(); } catch (e) {}
    throw new Error('cloudflared 60 秒没给出地址：\n' + out.slice(-1500));
  }

  /* 地址打印出来 ≠ 已经可达，云端注册还要十来秒（error 1033） */
  const tp = Date.now();
  for (;;) {
    try {
      const r = await fetch(pub + '/api/info');
      if (r.ok) break;
    } catch (e) {}
    if (Date.now() - tp > 90000) {
      try { proc.kill(); } catch (e) {}
      throw new Error('隧道地址 90 秒仍不可达：' + pub);
    }
    await sleep(1000);
  }
  return { proc, local, base: pub };
}

/* ---------------- 页面内状态 ---------------- */
const STATE_FN = `(function(){
  var A = window.__gline, G = A.G, N = A.NET;
  var st = document.getElementById('netStatus');
  return {
    ply: G.ply, hash: A.hashOf(), turn: G.turn,
    seat: N.seat, room: N.room, status: N.status,
    winner: G.winner, reason: G.reason,
    anim: !!G.anim, pending: !!G.pending,
    replaying: !!N.replaying,
    dead: !!N.dead, err: N.lastError || '', q: N.queue.length,
    link: st ? st.textContent : '',
    seats: N.seats.map(function(s){ return s ? { name:s.name, online:!!s.online } : null; })
  };
})()`;

function stateOf(page) { return page.eval(STATE_FN); }

/* 让某一边落一子：宁可让它在页面里自己挑，也别在 node 里重算规则 */
const MOVE_FN = `(function(seed){
  var A = window.__gline, G = A.G, N = A.NET;
  if (G.winner !== null) return { done:'over', winner:G.winner };
  if (G.anim || G.pending) return { done:'busy' };
  if (N.dead) return { done:'dead', err:N.lastError };
  /* N.seat 是座位（身份），N.side 才是这一局执哪边 —— 先手轮换后两者不再相等 */
  if (G.turn !== N.side) return { done:'wait' };
  var ms = A.movesAt(G.pos, G.restrict);
  if (!ms.length) return { done:'none' };
  var mv = ms[seed % ms.length];
  var r = A.netLocalMove(mv.to);
  return { done: r ? 'ok' : 'rejected', to: mv.to, choices: ms.length };
})`;

/* ---------------- 主流程 ---------------- */
(async function main() {
  console.log('');
  console.log('  G-LINE 双浏览器联机自测');
  console.log('  ------------------------------------------');

  if (!fs.existsSync(OUT)) fs.mkdirSync(OUT, { recursive: true });

  let server = null, base = TARGET, hostB = null, guestB = null;

  try {
    if (NO_SERVER) {
      if (!base) throw new Error('--no-server 必须配 --url');
      head('[0] 复用已有服务');
      check((await fetch(base + '/api/info')).ok, '服务可达 ' + base);
    } else {
      head('[0] 起服务' + (USE_TUNNEL ? '（cloudflared 隧道）' : '（局域网/本机）'));
      server = await startServer();
      base = server.base;
      ok('地址 ' + base);
      if (USE_TUNNEL) ok('公网地址已就绪（' + secs() + '）');
    }

    /* ---- 开两个浏览器 ---- */
    head('[1] 启动两个独立浏览器（各自独立的 localStorage）');
    hostB = await launch({ width: 1400, height: 1000 });
    ok('房主浏览器已启动');
    guestB = await launch({ width: 1400, height: 1000 });
    ok('访客浏览器已启动');

    const H = await hostB.newPage();
    const Gp = await guestB.newPage();
    const errors = [];
    const hookErr = p => p.send('Log.enable').catch(() => {});
    await hookErr(H); await hookErr(Gp);

    /* ---- 房主建房 ---- */
    head('[2] 房主开房：自己填一个码，不该被随机码顶掉');
    /* 每次跑换一个码，免得撞上上一轮遗留的房间 */
    const wantCode = ('T' + Date.now().toString(36).slice(-5)).toUpperCase();
    await H.goto(base + '/');
    await H.waitFor('!!window.__gline', 20000, '页面加载');
    await H.eval(`document.querySelector('[data-seg="mode"] button[data-val="net"]').click()`);
    await H.eval(`(function(){var el=document.getElementById('netName');el.value='红方';
      el.dispatchEvent(new Event('change'));})()`);
    await H.eval(`(function(){var el=document.getElementById('netCodeIn');el.value=${JSON.stringify(wantCode)};})()`);
    await H.eval(`document.getElementById('btnEnterRoom').click()`);
    await H.waitFor('window.__gline.NET.room', 20000, '建房返回房码');
    const code = await H.eval('window.__gline.NET.room');
    check(String(code) === wantCode, '房码就是填进去的那个（' + code + '）');
    const hs0 = await stateOf(H);
    check(hs0.seat === 0, '房主坐在红方（seat 0）');

    /* ---- 访客加入 ---- */
    head('[3] 访客用邀请链接加入（真实 UI：开链接 → 填昵称 → 点加入）');
    await Gp.goto(base + '/?room=' + code);
    await Gp.waitFor('!!window.__gline', 20000, '访客页面加载');
    await Gp.eval(`(function(){var el=document.getElementById('netName');el.value='蓝方';
      el.dispatchEvent(new Event('change'));})()`);
    await Gp.eval(`document.getElementById('btnEnterRoom').click()`);
    await Gp.waitFor(`window.__gline.NET.room === ${JSON.stringify(code)}`, 20000, '访客进房');
    await sleep(300);
    const gs0 = await stateOf(Gp);
    check(gs0.seat === 1, '访客坐在蓝方（seat 1）');
    check(gs0.ply === 0 && hs0.ply === 0, '两端都从第 0 步开始');

    /* ---- 连接状态 ---- */
    head('[4] 推送通道');
    await H.waitFor(`/已连接/.test(document.getElementById('netStatus').textContent)`, 15000, '房主 WS 连接');
    await Gp.waitFor(`/已连接/.test(document.getElementById('netStatus').textContent)`, 15000, '访客 WS 连接');
    const transport = await H.eval('window.__gline.NET.ws ? "ws" : (window.__gline.NET.es ? "sse" : "poll")');
    check(transport === 'ws', '主通道是 WebSocket（不是轮询兜底）', '实际 ' + transport);

    /* ---- 对下 ---- */
    head('[5] 对下 ' + WANT_MOVES + ' 步（每步比对 hashOf）');
    let mismatches = [];
    let moves = 0;
    let rounds = 1;
    let rematchOk = 0;
    let seed = 7;
    let idleRounds = 0;
    const moveCap = Date.now() + 300000;

    while (moves < WANT_MOVES && Date.now() < moveCap) {
      const hs = await stateOf(H);
      const gs = await stateOf(Gp);

      /*
       * 随机走子经常二三十步就把一局下完（踏中点/无路可走）。
       * 这里不为了凑步数作弊，而是走真实的「双方申请重开」——
       * 顺带把 P1 的重开流程也验一遍。
       */
      if (hs.winner !== null || gs.winner !== null) {
        if (moves >= WANT_MOVES) break;
        const w0 = hs.winner;
        await H.eval(`(function(){var b=document.getElementById('btnNetRematch'); if(b) b.click();})()`);
        await Gp.eval(`(function(){var b=document.getElementById('btnNetRematch'); if(b) b.click();})()`);
        const wt = Date.now();
        let fresh = false;
        while (Date.now() - wt < 10000) {
          const a = await stateOf(H);
          const b = await stateOf(Gp);
          if (a.ply === 0 && b.ply === 0 && a.winner === null && b.winner === null) { fresh = true; break; }
          await sleep(120);
        }
        if (!fresh) { bad('第 ' + rounds + ' 局结束后双方重开失败'); break; }
        rematchOk++;
        rounds++;
        if (VERBOSE) log('第 ' + (rounds - 1) + ' 局下完（winner=' + w0 + '），已重开');
        continue;
      }

      if (hs.ply !== gs.ply) { await sleep(80); continue; }
      if (hs.dead || gs.dead) break;

      /* 谁该走？两端都问一遍，取说「轮到我了」的那一边 */
      let moved = false;
      for (const [tag, page] of [['红', H], ['蓝', Gp]]) {
        seed = (seed * 1103515245 + 12345) & 0x7fffffff;
        const r = await page.eval(`(${MOVE_FN})(${seed})`);
        if (r && r.done === 'ok') {
          moves++;
          moved = true;
          if (VERBOSE) log('第 ' + moves + ' 步：' + tag + ' → ' + r.to + '（' + r.choices + ' 个可选）');
          break;
        }
        if (r && (r.done === 'dead' || r.done === 'none')) { idleRounds = 99; }
      }

      if (!moved) {
        idleRounds++;
        if (idleRounds > 60) break;      // 6 秒没动静，认为卡住
        await sleep(100);
        continue;
      }
      idleRounds = 0;

      /* 等两边都对齐到同一手（含动画结算） */
      const wt = Date.now();
      for (;;) {
        const a = await stateOf(H);
        const b = await stateOf(Gp);
        if (a.winner !== null && b.winner !== null) break;
        /*
         * replaying 必须排除：整局重放会从 0 开始一格格加回去，
         * 中途任何一帧的 ply 都可能刚好和对面相等，但盘面还没走完。
         * 拿那一帧比 hash 只会得到一个假的不一致（隧道延迟下很容易撞上）。
         */
        if (a.ply === b.ply && !a.anim && !a.pending && !b.anim && !b.pending &&
            !a.replaying && !b.replaying) break;
        if (Date.now() - wt > 12000) break;
        await sleep(50);
      }
      let a2 = await stateOf(H);
      let b2 = await stateOf(Gp);
      if (a2.hash !== b2.hash) {
        /* 差一次不算数：等一拍再确认，真的分叉不会自己好 */
        await sleep(300);
        a2 = await stateOf(H);
        b2 = await stateOf(Gp);
      }
      if (a2.hash !== b2.hash) mismatches.push({ ply: a2.ply, host: a2.hash, guest: b2.hash });
    }

    const H1 = await stateOf(H);
    const G1 = await stateOf(Gp);
    check(moves >= WANT_MOVES, '走满 ' + moves + ' 步（目标 ' + WANT_MOVES + '）');
    check(mismatches.length === 0, '全程 hash 一致（' + moves + ' 步 / ' + rounds + ' 局）',
          mismatches.length ? ('首个不一致：' + JSON.stringify(mismatches[0])) : '');
    if (rematchOk) check(true, '双方申请重开后重新开局 ' + rematchOk + ' 次');
    check(H1.ply === G1.ply, '两端步数一致（' + H1.ply + ' / ' + G1.ply + '）');
    check(!H1.dead && !G1.dead, '两端都没有判同步失败',
          [H1.err, G1.err].filter(Boolean).join(' / '));

    /* ---- 悔棋：申请 → 同意 → 双端重放 ---- */
    /* ---- 观战 ---- */
    head('[6] 第三个人用同一个房间码进来：满员 → 观战，只读');
    const specB = await launch({ width: 1400, height: 1000 });
    const Sp = await specB.newPage();
    await hookErr(Sp);
    await Sp.goto(base + '/');
    await Sp.waitFor('!!window.__gline', 20000, '观战页加载');
    await Sp.eval(`document.querySelector('[data-seg="mode"] button[data-val="net"]').click()`);
    await Sp.eval(`(function(){var el=document.getElementById('netName');el.value='看客';
      el.dispatchEvent(new Event('change'));})()`);
    await Sp.eval(`(function(){var el=document.getElementById('netCodeIn');el.value=${JSON.stringify(code)};})()`);
    await Sp.eval(`document.getElementById('btnEnterRoom').click()`);
    await Sp.waitFor(`window.__gline.NET.room === ${JSON.stringify(code)}`, 20000, '观战者进房');
    await sleep(400);

    const hostNow = await stateOf(H);
    const ss = await stateOf(Sp);
    check(ss.seat === -1, '观战者没有座位（seat -1）');
    check((await Sp.eval('window.__gline.NET.role')) === 'spec', '角色是观战（不是「第三位玩家」）');
    check(ss.ply === hostNow.ply, '一进来就重放到当前手数（' + ss.ply + ' / ' + hostNow.ply + '）');
    check(ss.hash === hostNow.hash, '观战盘面与对局者完全一致');
    check((await Sp.eval(`document.getElementById('netSpecs').textContent`)) === '你（只读）',
          '房间卡片写明「你（只读）」');
    check((await Sp.eval(`getComputedStyle(document.getElementById('btnNetResign')).display`)) === 'none',
          '观战者看不到「认输」');
    check((await Sp.eval(`document.getElementById('btnNetClaim').style.display`)) === 'none',
          '观战者看不到「判胜」');

    /* 点棋盘：不允许落子，也不许改动盘面 */
    const specPly = ss.ply;
    await Sp.eval(`(function(){var A=window.__gline,G=A.G;
      var ms=A.movesAt(G.pos,G.restrict);
      window.__specTry = ms.length ? A.netLocalMove(ms[0].to) : 'nolegal';})()`);
    check((await Sp.eval('window.__specTry')) === false, '观战者点棋盘落子被拒（返回 false）');
    check((await stateOf(Sp)).ply === specPly, '观战者的盘面没有多出一手');

    /* 对局者再走一手：观战者要实时跟上 */
    const turnNow = hostNow.turn;
    /*
     * 按「谁这一局执这个阵营」挑人，不能写死「房主 = 红方」：
     * 先手轮换之后，重开一次房主就可能是蓝方。
     */
    const hSide = await H.eval('window.__gline.NET.side');
    const moverPage = (turnNow === hSide) ? H : Gp;
    const mr = await moverPage.eval(`(${MOVE_FN})(${moves + 3})`);
    check(mr.done === 'ok', '对局者再走一手（' + (mr.done || '') + '）');
    const wt0 = Date.now();
    let specSync = false;
    while (Date.now() - wt0 < 12000) {
      const a = await stateOf(moverPage);
      const b = await stateOf(Sp);
      if (b.ply === a.ply && b.hash === a.hash && !b.replaying) { specSync = true; break; }
      await sleep(100);
    }
    check(specSync, '观战者实时收到这一手，盘面同步');
    /* 把房间卡片滚进视野再拍，否则截到的是棋盘 */
    await Sp.eval(`document.getElementById('cardNet').scrollIntoView({block:'center'})`);
    await sleep(200);
    await Sp.screenshot(path.join(OUT, 'e2e-spec.png'));
    await specB.close();

    head('[7] 悔棋：一方申请，另一方在卡片里点同意，两端各自重放到同一局面');
    {
      /*
       * 谁有资格申请？只有「最后一手是自己下的」那一方。
       * 页面里 netUndoWhy() 会把不能申请的原因直接说出来，
       * 这里就用它来判断，不另写一套规则。
       */
      const whyH = await H.eval('window.__gline.netUndoWhy()');
      const whyG = await Gp.eval('window.__gline.netUndoWhy()');
      check(whyH === '' || whyG === '', '总有一方可以说出「可以悔」的理由',
            '红：' + (whyH || '可悔') + ' / 蓝：' + (whyG || '可悔'));
      const asker = whyH === '' ? H : Gp;
      const answerer = asker === H ? Gp : H;
      const who = asker === H ? '红方' : '蓝方';

      check((await answerer.eval('window.__gline.netUndoWhy()')) !== '',
            '另一方点「悔棋」会被拦下并说明原因（最后一手不是他下的）',
            await answerer.eval('window.__gline.netUndoWhy()'));

      const before = await stateOf(asker);
      const plyBefore = before.ply, hashBefore = before.hash;

      /* 真实 UI：点工具栏的「悔棋」，不是直接调函数 */
      const ask = async () => {
        await asker.eval(`document.getElementById('btnUndo').click()`);
        await asker.waitFor('!!window.__gline.NET.undo', 8000, '申请已发出');
        await answerer.waitFor(`(function(){var b=document.getElementById('netUndoBox');
          return b && b.style.display !== 'none' && document.getElementById('btnUndoYes');})()`,
          10000, '对方卡片里出现「同意悔棋」');
      };
      const waitUndoGone = async () => {
        const wt = Date.now();
        while (Date.now() - wt < 8000) {
          if ((await H.eval('window.__gline.NET.undo')) === null &&
              (await Gp.eval('window.__gline.NET.undo')) === null) return true;
          await sleep(100);
        }
        return false;
      };

      /* ① 拒绝 */
      await ask();
      check((await asker.eval('window.__gline.NET.undo.by')) ===
            (await asker.eval('window.__gline.NET.seat')), '申请记在自己名下');
      ok(who + '发出申请，对方卡片里出现「同意悔棋 / 拒绝」');
      await answerer.eval(`document.getElementById('btnUndoNo').click()`);
      check(await waitUndoGone(), '拒绝后两端的申请记录都清空');
      const rej = await stateOf(asker);
      check(rej.ply === plyBefore && rej.hash === hashBefore, '拒绝不影响棋局（仍是第 ' + rej.ply + ' 步）');

      /* ② 撤销 */
      await ask();
      await asker.eval(`document.getElementById('btnUndoCancel').click()`);
      check(await waitUndoGone(), '申请方点「取消申请」：两端都清空');
      check((await stateOf(asker)).ply === plyBefore, '取消同样不影响棋局');

      /* ③ 同意 —— 只有这条会真的改棋局 */
      await ask();
      try {
        await answerer.eval(`(function(){var c=document.getElementById('cardNet');
          if(c) c.scrollIntoView({block:'center'});})()`);
        await sleep(200);
        await answerer.screenshot(path.join(OUT, 'e2e-undo.png'));
        ok('悔棋卡片快照 tests/out/e2e-undo.png');
      } catch (e) {}
      await answerer.eval(`document.getElementById('btnUndoYes').click()`);
      const wt = Date.now();
      let done = false;
      while (Date.now() - wt < 15000) {
        const a = await stateOf(H);
        const b = await stateOf(Gp);
        if (a.ply === plyBefore - 1 && b.ply === plyBefore - 1 &&
            !a.anim && !b.anim && a.hash === b.hash) { done = true; break; }
        await sleep(120);
      }
      const a1 = await stateOf(H);
      const b1 = await stateOf(Gp);
      check(done, '两端一起退回到第 ' + (plyBefore - 1) + ' 步（' + a1.ply + ' / ' + b1.ply + '）');
      check(a1.hash === b1.hash, '重放后两端盘面完全一致');
      check(a1.hash !== hashBefore, '确实退了一步（盘面与退之前不同）');
      check((await H.eval('window.__gline.NET.undo')) === null &&
            (await Gp.eval('window.__gline.NET.undo')) === null, '申请在两端的记录都已清空');
    }

    /* ---- 刷新重连 ---- */
    head('[8] 访客刷新页面：应自动回房并重放到同一手');
    /* 悔棋之后步数变了，重新取一次当前手数，别用循环结束时的旧值 */
    const curG = await stateOf(Gp);
    const beforePly = curG.ply, beforeHash = curG.hash;
    await Gp.reload();
    await Gp.waitFor('!!window.__gline', 20000, '刷新后加载');
    await Gp.waitFor(`window.__gline.NET.room === ${JSON.stringify(code)}`, 20000, '自动回房');
    await Gp.waitFor(`window.__gline.G.ply === ${beforePly}`, 20000, '重放到第 ' + beforePly + ' 步');
    const G2 = await stateOf(Gp);
    check(G2.seat === 1, '座位没丢（仍是蓝方）');
    check(G2.ply === beforePly, '重放到第 ' + beforePly + ' 步（实际 ' + G2.ply + '）');
    check(G2.hash === beforeHash, '重放后盘面与刷新前一致');

    /* ---- 掉线（关掉整个浏览器）---- */
    head('[9] 访客直接关掉浏览器：房主应在几秒内看到「掉线」');
    await guestB.close();
    guestB = null;
    const tDown = Date.now();
    let sawOffline = false;
    while (Date.now() - tDown < 15000) {
      const hs = await stateOf(H);
      if (hs.seats[1] && hs.seats[1].online === false) { sawOffline = true; break; }
      await sleep(300);
    }
    check(sawOffline, '房主看到对手掉线（' + ((Date.now() - tDown) / 1000).toFixed(1) + 's）');

    /* ---- 掉线判胜 ---- */
    if (GRACE_MS > 0) {
      head('[10] 掉线判胜：倒计时 → 按钮可点 → 判定获胜');
      const hint1 = await H.eval(`document.getElementById('netRoomHint').textContent`);
      const shown = await H.eval(`(function(){var b=document.getElementById('btnNetClaim');
        return b ? (b.style.display !== 'none' ? b.textContent : '') : '';})()`);
      check(!!hint1 && /掉线/.test(hint1), '提示里说明了掉线状态', hint1);
      check(/判胜/.test(String(shown)), '倒计时按钮出现（' + shown + '）');

      /* 自动接受 confirm，免得弹框把页面卡住 */
      await H.eval('window.confirm = function(){ return true; }');
      await H.waitFor(`(function(){var b=document.getElementById('btnNetClaim');
        return b && b.style.display !== 'none' && !b.disabled;})()`, GRACE_MS + 10000, '倒计时结束');
      ok('倒计时走完，「判胜」可点');
      await H.eval(`document.getElementById('btnNetClaim').click()`);
      await H.waitFor(`window.__gline.G.winner === 0`, 10000, '判胜生效');
      const hw = await stateOf(H);
      check(hw.winner === 0, '房主被判获胜（winner=0）');
      check(hw.reason === 'offline', '胜负原因是 offline（实际 ' + hw.reason + '）');
      const resTxt = await H.eval(`document.getElementById('result').textContent.replace(/\\s+/g,' ')`);
      check(/掉线超时/.test(resTxt), '结果面板写明「掉线超时，判负」', resTxt.slice(0, 60));
    }

    /* ---- 收尾快照 ---- */
    try {
      await H.eval(`(function(){window.scrollTo(0,0);
        var c=document.getElementById('cardNet'); if(c) c.scrollIntoView({block:'center'});})()`);
      await sleep(200);
      await H.screenshot(path.join(OUT, 'e2e-host.png'));
      ok('界面快照 tests/out/e2e-host.png');
    } catch (e) {}

    /* ---- 离开后凭码回座 ---- */
    head('[11] 离开房间，再输入同一个码：回到原座位，棋局还在');
    const beforeLeave = await stateOf(H);
    /* 先把输入框清空，好在离开后验证「自动填回刚才的码」 */
    await H.eval(`document.getElementById('netCodeIn').value = ''`);
    await H.eval(`document.getElementById('btnNetLeave').click()`);
    await H.waitFor(`!window.__gline.NET.room`, 10000, '已离开');
    check((await H.eval('window.__gline.G.mode')) === 'pvp', '离开后回到双人同屏');
    check((await H.eval(`document.getElementById('netCodeIn').value`)) === String(code),
          '联机面板把刚才的房间码填回输入框（' + code + '）');

    await H.eval(`document.querySelector('[data-seg="mode"] button[data-val="net"]').click()`);
    await H.eval(`document.getElementById('btnEnterRoom').click()`);
    await H.waitFor(`window.__gline.NET.room === ${JSON.stringify(code)}`, 20000, '凭码回到房间');
    await sleep(500);
    const back = await stateOf(H);
    check(back.seat === 0, '座位没丢（还是 seat 0，没被当成新人挤到观战）');
    check(back.ply === beforeLeave.ply, '棋局还在（回到第 ' + back.ply + ' 步，离开前 ' + beforeLeave.ply + ' 步）');
    check(back.winner === beforeLeave.winner, '上一局的结果也还在（winner=' + back.winner + '）');

    /* ---- 汇总 ---- */
    head('结果');
    log('通道：' + base);
    log('用时：' + secs());
    if (failures) {
      console.log('');
      console.log('  ' + failures + ' 项未通过');
      console.log('');
      process.exitCode = 1;
    } else {
      console.log('');
      console.log('  全部通过');
      console.log('');
    }
  } catch (e) {
    failures++;
    console.log('');
    console.log('  \u2717 中断：' + e.message);
    console.log('');
    process.exitCode = 1;
  } finally {
    if (guestB) { try { await guestB.close(); } catch (e) {} }
    if (hostB)  { try { await hostB.close(); } catch (e) {} }
    if (server) { try { server.proc.kill(); } catch (e) {} }
  }
})();
