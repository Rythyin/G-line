/*
 * 手机版式 + 触摸落子自测
 * ----------------------------------------------------------------
 * 交接报告里「手机真机未测」是最不确定的一条。真机我这边没有，
 * 但能用 Chrome 的手机模拟把**版式**和**触摸链路**先验掉：
 *   - 390×844 / DPR 3 / iPhone UA / 开启触摸；
 *   - 到底有没有横向溢出（手机上最常见、也最致命的版式问题）；
 *   - 联机面板能不能滚到、按钮够不够大、字有没有被截断；
 *   - 用手指点棋盘，走的是不是 touchstart → pointerdown 这条真链路。
 *
 * 它替代不了真机（国内网络、微信内置浏览器、iOS Safari 的差异），
 * 但能保证「代码层面没有明显错」，剩下的就只是环境问题。
 *
 * 用法：
 *   node tools/mobile.js
 *   node tools/mobile.js --tunnel
 */
'use strict';

const { launch, sleep, freePort } = require('./cdp');
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'tests', 'out');

const argv = process.argv.slice(2);
const USE_TUNNEL = argv.indexOf('--tunnel') >= 0;
const W = 390, H = 844;

let fail = 0;
function ok(c, m, extra) {
  console.log((c ? '  \u2713 ' : '  \u2717 ') + m + (extra && !c ? ('  —  ' + extra) : ''));
  if (!c) fail++;
}
function head(m) { console.log('\n' + m); }
const sleepL = ms => new Promise(r => setTimeout(r, ms));

async function startServer() {
  const port = await freePort();
  const args = [path.join(ROOT, 'server.js'), String(port)];
  if (USE_TUNNEL) args.push('--tunnel');
  const proc = spawn(process.execPath, args, { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '';
  proc.stdout.on('data', d => { out += d; });
  proc.stderr.on('data', d => { out += d; });

  const local = 'http://127.0.0.1:' + port;
  let t = Date.now();
  for (;;) {
    if (Date.now() - t > 20000) throw new Error('服务没起来');
    try { const r = await fetch(local + '/api/info'); if (r.ok) break; } catch (e) {}
    await sleepL(150);
  }
  if (!USE_TUNNEL) return { proc, base: local };

  let pub = '';
  t = Date.now();
  while (Date.now() - t < 60000) {
    const m = /https:\/\/[a-z0-9-]+\.trycloudflare\.com/.exec(out);
    if (m) { pub = m[0]; break; }
    await sleepL(200);
  }
  if (!pub) throw new Error('隧道地址没出来');
  t = Date.now();
  for (;;) {
    try { const r = await fetch(pub + '/api/info'); if (r.ok) break; } catch (e) {}
    if (Date.now() - t > 90000) throw new Error('隧道不可达');
    await sleepL(1000);
  }
  return { proc, base: pub };
}

/* 棋盘格点 → 视口坐标（和页面里的 px()/py() 同一套映射） */
function pointXY(to) {
  return `(function(to){
    var A=window.__gline, G=A.G;
    var cv=document.getElementById('board');
    var r=cv.getBoundingClientRect();
    var gx=to%G.W, gy=(to/G.W)|0;
    return {
      x: r.left + G.pad + (G.flip ? G.W-1-gx : gx) * G.cell,
      y: r.top  + G.pad + (G.flip ? G.H-1-gy : gy) * G.cell
    };
  })(${to})`;
}

(async function main(){
  console.log('');
  console.log('  G-LINE 手机模拟自测（' + W + '×' + H + ' / DPR3 / 触摸）');
  console.log('  ------------------------------------------');
  if (!fs.existsSync(OUT)) fs.mkdirSync(OUT, { recursive: true });

  let srv = null, aB = null, bB = null;
  try {
    head('[0] 服务');
    srv = await startServer();
    console.log('  · ' + srv.base);
    ok(true, '服务已就绪');

    aB = await launch({ width: 1280, height: 900 });
    bB = await launch({ width: 500, height: 900 });
    const A = await aB.newPage();
    const B = await bB.newPage();
    await B.mobile(W, H);

    head('[1] 手机打开首页');
    await B.goto(srv.base + '/');
    await B.waitFor('!!window.__gline', 20000, '页面加载');

    const vp = await B.eval(`({ w: window.innerWidth, h: window.innerHeight,
      sw: document.scrollingElement.scrollWidth,
      dpr: window.devicePixelRatio })`);
    ok(vp.sw <= vp.w + 1, '没有横向溢出（scrollWidth ' + vp.sw + ' ≤ ' + vp.w + '）');
    ok(vp.dpr >= 2, 'DPR 已生效（' + vp.dpr + '）');
    ok(await B.eval('"ontouchstart" in window || navigator.maxTouchPoints > 0'), '触摸事件可用');

    const canvasFit = await B.eval(`(function(){
      var r = document.getElementById('board').getBoundingClientRect();
      return { w: Math.round(r.width), h: Math.round(r.height), left: Math.round(r.left), right: Math.round(r.right) };
    })()`);
    ok(canvasFit.w <= vp.w && canvasFit.left >= 0 && canvasFit.right <= vp.w + 1,
       '棋盘完整落在屏幕内（' + canvasFit.w + '×' + canvasFit.h + '）');

    head('[2] 建房 + 手机用触摸进房');
    await A.goto(srv.base + '/');
    await A.waitFor('!!window.__gline', 20000, '桌面端加载');
    await A.eval(`document.querySelector('[data-seg="mode"] button[data-val="net"]').click()`);
    await A.eval(`(function(){var el=document.getElementById('netName');el.value='桌上';el.dispatchEvent(new Event('change'));})()`);
    await A.eval(`document.getElementById('btnEnterRoom').click()`);
    await A.waitFor('window.__gline.NET.room', 20000, '建房');
    const code = await A.eval('window.__gline.NET.room');
    ok(true, '房间 ' + code);

    await B.goto(srv.base + '/?room=' + code);
    await B.waitFor('!!window.__gline', 20000, '手机上加载邀请链接');
    await B.eval(`(function(){var el=document.getElementById('netName');el.value='手机';el.dispatchEvent(new Event('change'));})()`);

    /* 真的用手指点「加入」按钮 */
    const joinBtn = await B.eval(`(function(){
      var b=document.getElementById('btnEnterRoom');
      b.scrollIntoView({block:'center'});
      var r=b.getBoundingClientRect();
      return { x:r.left+r.width/2, y:r.top+r.height/2, w:Math.round(r.width), h:Math.round(r.height) };
    })()`);
    ok(joinBtn.h >= 32, '「加入」按钮高度 ' + joinBtn.h + 'px，手指点得到');
    await B.tap(joinBtn.x, joinBtn.y);
    await B.waitFor(`window.__gline.NET.room === ${JSON.stringify(code)}`, 20000, '触摸进房');
    ok(true, '触摸点击「加入」成功进房');

    const seat = await B.eval('window.__gline.NET.seat');
    ok(seat === 1, '手机坐在蓝方');

    /* 走隧道时第一个 state 会晚几百毫秒才到，面板得等它落地再断言 */
    await B.waitFor('!!(window.__gline.NET.seats[0] && window.__gline.NET.seats[1])',
                    15000, '两端座位信息到达');

    head('[3] 手机上的联机面板');
    await B.scrollTo('#netRoom');
    await sleepL(200);
    const panel = await B.eval(`(function(){
      var card=document.getElementById('cardNet');
      var r=card.getBoundingClientRect();
      var code=document.getElementById('netCode');
      var btns=[].slice.call(card.querySelectorAll('.net-btns .btn')).map(function(b){
        var br=b.getBoundingClientRect();
        return { id:b.id, w:Math.round(br.width), h:Math.round(br.height), text:b.textContent.trim(), vis:br.width>0&&br.height>0 };
      });
      return {
        cardW: Math.round(r.width), viewW: window.innerWidth,
        code: code ? code.textContent : '',
        status: document.getElementById('netStatus').textContent,
        p0: document.getElementById('netP0').textContent,
        p1: document.getElementById('netP1').textContent,
        btns: btns
      };
    })()`);
    ok(panel.cardW <= panel.viewW, '联机卡片不超出屏幕（' + panel.cardW + ' ≤ ' + panel.viewW + '）');
    ok(panel.code === code, '房间码显示正确（' + panel.code + '）');
    ok(/在线/.test(panel.p0) && /在线|掉线/.test(panel.p1), '双方状态可见：' + panel.p0 + ' / ' + panel.p1);
    const wide = panel.btns.filter(b => b.vis && b.w < 56);
    ok(wide.length === 0, '按钮没有被挤成一条缝', wide.map(b => b.text + '=' + b.w + 'px').join(', '));
    const tiny = panel.btns.filter(b => b.vis && b.h < 30);
    ok(tiny.length === 0, '按钮高度都够点', tiny.map(b => b.text + '=' + b.h + 'px').join(', '));

    head('[4] 用手指点棋盘落子（touch → pointerdown）');
    /*
     * 这个游戏同一方可以连走多步（连锁 / 额外步），所以不能写成
     * 「桌面一手、手机一手」的固定交替 —— 桌面端得把自己该走的全部走完，
     * 手机才有手番。第一版就是固定交替，于是在桌面的额外步上死等。
     */
    const A_MOVE = `(function(){
      var A=window.__gline,G=A.G,N=A.NET;
      if (G.winner!==null) return 'over';
      if (G.anim||G.pending||N.dead) return 'busy';
      if (G.turn!==N.seat) return 'wait';
      var ms=A.movesAt(G.pos,G.restrict);
      if (!ms.length) return 'none';
      return A.netLocalMove(ms[(ms.length/2)|0].to) ? 'ok' : 'reject';
    })()`;

    let taps = 0, mism = 0;
    const tEnd = Date.now() + 90000;
    while (taps < 6 && Date.now() < tEnd) {
      /* 1) 桌面端先把自己该走的走完 */
      const ar = await A.eval(A_MOVE);
      if (ar === 'ok') { await sleepL(120); continue; }
      if (ar === 'over' || ar === 'none') break;

      /* 2) 轮到手机：在页面里挑一个合法点，再用手指把它点出来 */
      const target = await B.eval(`(function(){
        var A=window.__gline,G=A.G,N=A.NET;
        if (G.winner!==null) return { done:'over' };
        if (G.anim||G.pending||N.dead) return { done:'busy' };
        if (G.turn!==N.seat) return { done:'wait' };
        var ms=A.movesAt(G.pos,G.restrict);
        if (!ms.length) return { done:'none' };
        return { done:'ok', to: ms[(ms.length/2)|0].to };
      })()`);
      if (target.done === 'over' || target.done === 'none') break;
      if (target.done !== 'ok') { await sleepL(150); continue; }

      await B.scrollTo('#board');
      await sleepL(60);
      const pos = await B.eval(pointXY(target.to));
      const before = await B.eval('window.__gline.G.moves.length');
      await B.tap(pos.x, pos.y);

      /* 等这一步真的落下（不只是点了，而是进了着法链） */
      let landed = false;
      const tw = Date.now();
      while (Date.now() - tw < 5000) {
        if (await B.eval('window.__gline.G.moves.length') > before) { landed = true; break; }
        await sleepL(60);
      }
      const got = await B.eval(`(function(){var m=window.__gline.G.moves;return m.length?m[m.length-1].to:-1;})()`);
      if (landed && got === target.to) taps++;
      else ok(false, '第 ' + (taps + 1) + ' 次点击落点不符（期望 ' + target.to + '，实际 ' + got + '，landed=' + landed + '）');

      /* 3) 两端对齐后再比 hash */
      const wt = Date.now();
      for (;;) {
        const ah = await A.eval('window.__gline.hashOf()');
        const bh = await B.eval('window.__gline.hashOf()');
        const ap = await A.eval('window.__gline.G.ply');
        const bp = await B.eval('window.__gline.G.ply');
        if (ap === bp && ah === bh) break;
        if (Date.now() - wt > 8000) { mism++; break; }
        await sleepL(80);
      }
    }

    ok(taps >= 3, '手机上成功用手指落子 ' + taps + ' 次');
    ok(mism === 0, '两端盘面始终一致');

    /*
     * 悔棋卡片是房间卡里多出来的一块，390px 下最容易挤爆。
     * 谁有资格申请由页面自己判断（netUndoWhy），这里只管照着点。
     */
    head('[5] 悔棋申请在 390px 屏幕上的版式与触摸回应');
    {
      await sleepL(400);          /* 上一手动画与结算先落定，否则两端都报「结算中」 */
      const whyA = await A.eval('window.__gline.netUndoWhy()');
      const whyB = await B.eval('window.__gline.netUndoWhy()');
      if (whyA !== '' && whyB !== '') {
        ok(true, '当前局面没人能申请悔棋（' + (whyA || whyB) + '），跳过');
      } else {
        const aAsks = (whyA === '');
        const asker = aAsks ? A : B;
        const answerer = aAsks ? B : A;

        /* 申请方用真实按钮：手机上先滚到按钮位置再点，桌面上直接点 */
        if (aAsks) {
          await A.eval(`document.getElementById('btnUndo').click()`);
        } else {
          const ub = await B.eval(`(function(){
            var b=document.getElementById('btnUndo');
            b.scrollIntoView({block:'center'});
            var r=b.getBoundingClientRect();
            return { x:r.left+r.width/2, y:r.top+r.height/2 };
          })()`);
          await sleepL(150);
          await B.tap(ub.x, ub.y);
        }
        await asker.waitFor('!!window.__gline.NET.undo', 10000, '申请已发出');
        await answerer.waitFor(`(function(){var b=document.getElementById('netUndoBox');
          return b && b.style.display !== 'none';})()`, 10000, '悔棋条出现');
        ok(true, (aAsks ? '桌面端' : '手机') + '发出申请，' + (aAsks ? '手机' : '桌面端') + '弹出悔棋条');

        /* 手机上量一遍：不溢出、按钮点得到 */
        await B.scrollTo('#netRoom');
        await sleepL(200);
        const box = await B.eval(`(function(){
          var w=document.getElementById('netUndoBox');
          var r=w.getBoundingClientRect();
          var show=function(id){var e=document.getElementById(id);
            if(!e||e.style.display==='none')return null;
            var q=e.getBoundingClientRect();
            return {id:id, w:Math.round(q.width), h:Math.round(q.height), x:q.left+q.width/2, y:q.top+q.height/2};};
          return {
            w:Math.round(r.width), viewW:window.innerWidth,
            docW:document.documentElement.scrollWidth,
            text:document.getElementById('netUndoText').textContent,
            mine:!!show('btnUndoCancel'),
            yes:show('btnUndoYes'), no:show('btnUndoNo'), cancel:show('btnUndoCancel')
          };
        })()`);
        ok(box.w <= box.viewW, '悔棋条宽度 ' + box.w + ' ≤ 屏宽 ' + box.viewW);
        ok(box.docW <= box.viewW + 1, '整页没有横向溢出（' + box.docW + ' ≤ ' + box.viewW + '）');
        ok(!!box.text && box.text.length > 8, '悔棋条有说明文字：' + box.text.slice(0, 28) + '…');
        /* 趁申请还挂着先拍一张，不然等回应完卡片就收起来了 */
        await B.screenshot(path.join(OUT, 'mobile-undo.png'));

        if (box.mine) {
          ok(!!box.cancel && box.cancel.h >= 30, '「取消申请」高度 ' + (box.cancel && box.cancel.h) + 'px');
          await B.eval(`document.getElementById('btnUndoCancel').click()`);
          ok(true, '手机上点「取消申请」');
        } else {
          ok(!!box.yes && box.yes.h >= 30 && !!box.no && box.no.h >= 30,
             '「同意 / 拒绝」高度 ' + (box.yes && box.yes.h) + ' / ' + (box.no && box.no.h) + 'px');
          await B.eval(`document.getElementById('btnUndoNo').click()`);
          ok(true, '手机上点「拒绝」');
        }
        const wt2 = Date.now();
        let gone = false;
        while (Date.now() - wt2 < 8000) {
          if ((await A.eval('window.__gline.NET.undo')) === null &&
              (await B.eval('window.__gline.NET.undo')) === null) { gone = true; break; }
          await sleepL(120);
        }
        ok(gone, '回应之后两端申请记录都清空');

        /*
         * 第二回合：让桌面端成为「最后一手」的一方，手机上才会出现
         * 「同意 / 拒绝」两个并排按钮 —— 那才是 390px 下最容易挤爆的一行。
         */
        await A.eval(`(function(){var A=window.__gline,G=A.G,N=A.NET;
          if (G.winner!==null || G.anim || G.pending || G.turn!==N.seat) return;
          var ms=A.movesAt(G.pos,G.restrict); if(ms.length) A.netLocalMove(ms[(ms.length/2)|0].to);})()`);
        await sleepL(500);
        const whyA2 = await A.eval('window.__gline.netUndoWhy()');
        if (whyA2 !== '') {
          ok(true, '第二回合桌面端无法申请（' + whyA2 + '），跳过「同意/拒绝」版式');
        } else {
          await A.eval(`document.getElementById('btnUndo').click()`);
          await A.waitFor('!!window.__gline.NET.undo', 10000, '桌面端申请悔棋');
          await B.waitFor(`(function(){var b=document.getElementById('netUndoBox');
            return b && b.style.display !== 'none' &&
                   document.getElementById('netUndoAsk').style.display !== 'none';})()`,
            10000, '手机上出现同意/拒绝');
          await B.scrollTo('#netRoom');
          await sleepL(200);
          const ask = await B.eval(`(function(){
            var g=function(id){var e=document.getElementById(id),r=e.getBoundingClientRect();
              return {w:Math.round(r.width), h:Math.round(r.height), x:r.left+r.width/2, y:r.top+r.height/2};};
            var box=document.getElementById('netUndoBox').getBoundingClientRect();
            return { boxW:Math.round(box.width), viewW:window.innerWidth,
                     docW:document.documentElement.scrollWidth,
                     yes:g('btnUndoYes'), no:g('btnUndoNo') };
          })()`);
          ok(ask.boxW <= ask.viewW && ask.docW <= ask.viewW + 1,
             '「同意/拒绝」这一行也不溢出（' + ask.boxW + ' ≤ ' + ask.viewW + '）');
          ok(ask.yes.h >= 30 && ask.no.h >= 30,
             '两个按钮高度够点（' + ask.yes.h + ' / ' + ask.no.h + 'px）');
          ok(ask.yes.w >= 56 && ask.no.w >= 56,
             '两个按钮没被挤成一条缝（' + ask.yes.w + ' / ' + ask.no.w + 'px）');
          await B.screenshot(path.join(OUT, 'mobile-undo-ask.png'));
          await B.eval(`document.getElementById('btnUndoNo').click()`);
          const wt3 = Date.now();
          let gone2 = false;
          while (Date.now() - wt3 < 8000) {
            if ((await A.eval('window.__gline.NET.undo')) === null &&
                (await B.eval('window.__gline.NET.undo')) === null) { gone2 = true; break; }
            await sleepL(120);
          }
          ok(gone2, '手机上拒绝后两端申请记录都清空');
        }
      }
    }

    head('[6] 快照');
    await B.scrollTo('#netRoom');
    await sleepL(250);
    await B.screenshot(path.join(OUT, 'mobile-net.png'));
    await B.eval('window.scrollTo(0,0)');
    await sleepL(200);
    await B.screenshot(path.join(OUT, 'mobile-board.png'));
    ok(true, 'tests/out/mobile-net.png, tests/out/mobile-board.png');

    head('结果');
    if (fail) { console.log('\n  ' + fail + ' 项未通过\n'); process.exitCode = 1; }
    else console.log('\n  全部通过\n');
  } catch (e) {
    fail++;
    console.log('\n  \u2717 中断：' + e.message + '\n');
    process.exitCode = 1;
  } finally {
    if (bB) { try { await bB.close(); } catch (e) {} }
    if (aB) { try { await aB.close(); } catch (e) {} }
    if (srv) { try { srv.proc.kill(); } catch (e) {} }
  }
})();
