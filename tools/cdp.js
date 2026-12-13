/*
 * 极简 Chrome DevTools Protocol 驱动（零依赖）
 * ----------------------------------------------------------------
 * 为什么不用 puppeteer / playwright：
 *   这个项目一路是零依赖的（server.js 只用 node 内置模块）。为了跑一次
 *   双浏览器联机自测就装 300MB 浏览器驱动，不划算。
 *   Node 22 自带全局 WebSocket，够直接说 CDP 了。
 *
 * 用法：
 *   const { launch } = require('./cdp');
 *   const b = await launch({ width:1280, height:900 });
 *   const p = await b.newPage();
 *   await p.goto('http://127.0.0.1:8787/');
 *   await p.eval('1+1');            // => 2
 *   await p.waitFor('!!window.__gline', 10000);
 *   await b.close();
 *
 * 注意：每个 launch() 用独立的 --user-data-dir，所以两个实例的
 * localStorage 互不相干 —— 这正是「两个浏览器各坐一边」需要的。
 */
'use strict';

const { spawn } = require('child_process');
const fs   = require('fs');
const os   = require('os');
const path = require('path');
const net  = require('net');

const CHROME_CANDIDATES = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
].filter(Boolean);

function findChrome() {
  for (const p of CHROME_CANDIDATES) {
    try { if (fs.existsSync(p)) return p; } catch (e) {}
  }
  throw new Error('找不到 Chrome/Edge，可用 CHROME_PATH 指定');
}

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.on('error', reject);
    s.listen(0, '127.0.0.1', () => {
      const p = s.address().port;
      s.close(() => resolve(p));
    });
  });
}

/* 等一个 HTTP 端口能返回 JSON */
async function waitJson(url, timeoutMs) {
  const t0 = Date.now();
  let lastErr = null;
  while (Date.now() - t0 < (timeoutMs || 15000)) {
    try {
      const r = await fetch(url);
      if (r.ok) return await r.json();
    } catch (e) { lastErr = e; }
    await sleep(120);
  }
  throw new Error('等待 ' + url + ' 超时' + (lastErr ? ('：' + lastErr.message) : ''));
}

/* ------------------------------------------------------------
   一条 CDP 连接（浏览器级），flatten 模式下所有 page 共用一个 socket
   ------------------------------------------------------------ */
class CDP {
  constructor(ws) {
    this.ws = ws;
    this.id = 0;
    this.pending = new Map();
    this.listeners = new Set();
    ws.addEventListener('message', ev => {
      let msg;
      try { msg = JSON.parse(typeof ev.data === 'string' ? ev.data : String(ev.data)); }
      catch (e) { return; }
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message + ' (' + JSON.stringify(msg.error.data || '') + ')'));
        else resolve(msg.result);
      } else if (msg.method) {
        this.listeners.forEach(fn => fn(msg));
      }
    });
    ws.addEventListener('close', () => {
      this.pending.forEach(({ reject }) => reject(new Error('CDP 连接已断开')));
      this.pending.clear();
    });
  }

  static async connect(wsUrl) {
    const ws = new WebSocket(wsUrl);
    await new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('CDP WebSocket 连接超时')), 15000);
      ws.addEventListener('open', () => { clearTimeout(t); resolve(); });
      ws.addEventListener('error', e => { clearTimeout(t); reject(new Error('CDP WebSocket 连接失败')); });
    });
    return new CDP(ws);
  }

  send(method, params, sessionId) {
    const id = ++this.id;
    const payload = { id, method, params: params || {} };
    if (sessionId) payload.sessionId = sessionId;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      try { this.ws.send(JSON.stringify(payload)); }
      catch (e) { this.pending.delete(id); reject(e); }
      setTimeout(() => {
        if (this.pending.has(id)) {
          this.pending.delete(id);
          reject(new Error('CDP 调用超时：' + method));
        }
      }, 30000);
    });
  }

  on(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  close() { try { this.ws.close(); } catch (e) {} }
}

/* ------------------------------------------------------------
   页面
   ------------------------------------------------------------ */
class Page {
  constructor(browser, sessionId, targetId) {
    this.browser = browser;
    this.cdp = browser.cdp;
    this.sessionId = sessionId;
    this.targetId = targetId;
    this.url = 'about:blank';
  }

  send(method, params) { return this.cdp.send(method, params, this.sessionId); }

  /* 求值并取回 JSON 值；页面里抛错会带着错误信息一起抛出来 */
  async eval(expression) {
    const r = await this.send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true,
      userGesture: true
    });
    if (r.exceptionDetails) {
      const d = r.exceptionDetails;
      const txt = (d.exception && (d.exception.description || d.exception.value)) || d.text;
      throw new Error('页面异常：' + txt);
    }
    return r.result ? r.result.value : undefined;
  }

  async goto(url, timeoutMs) {
    const loaded = new Promise(resolve => {
      const off = this.cdp.on(msg => {
        if (msg.sessionId === this.sessionId && msg.method === 'Page.loadEventFired') {
          off(); resolve();
        }
      });
    });
    await this.send('Page.navigate', { url });
    await Promise.race([loaded, sleep(timeoutMs || 20000)]);
    this.url = url;
    /* load 事件之外，脚本可能还在跑，再等一轮 microtask */
    await sleep(30);
  }

  /* 轮询等待页面里的表达式变成真值 */
  async waitFor(expression, timeoutMs, label) {
    const t0 = Date.now();
    const limit = timeoutMs || 15000;
    let last = null;
    while (Date.now() - t0 < limit) {
      try {
        const v = await this.eval('(function(){try{return (' + expression + ')}catch(e){return "__ERR__:"+e.message}})()');
        if (typeof v === 'string' && v.indexOf('__ERR__:') === 0) last = v.slice(8);
        else if (v) return v;
        else last = v;
      } catch (e) { last = e.message; }
      await sleep(60);
    }
    throw new Error('等待超时' + (label ? ('（' + label + '）') : '') + '：' + expression + '，最后值 ' + JSON.stringify(last));
  }

  async reload() {
    await this.send('Page.reload', { ignoreCache: false });
    await sleep(200);
  }

  /* 手机模拟：视口 + DPR + 触摸 + UA。不是真机，但能抓住版式和点击问题 */
  async mobile(width, height, opts) {
    opts = opts || {};
    const dpr = opts.dpr || 3;
    await this.send('Emulation.setDeviceMetricsOverride', {
      width, height, deviceScaleFactor: dpr, mobile: true,
      screenWidth: width, screenHeight: height
    });
    await this.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
    if (opts.ua !== false) {
      await this.send('Network.setUserAgentOverride', {
        userAgent: opts.ua || ('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) ' +
          'AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1'),
        platform: 'iPhone'
      }).catch(() => {});
    }
    this.isMobile = true;
    this.width = width;
    this.height = height;
  }

  /* 触摸点击（真机走的就是这条链路：touchstart → pointerdown） */
  async tap(x, y) {
    const pt = [{ x: Math.round(x), y: Math.round(y), radiusX: 8, radiusY: 8, force: 1, id: 1 }];
    await this.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt });
    await sleep(40);
    await this.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  }

  /* 滚到某个元素（手机上卡片在下面，得先滚过去才点得到） */
  async scrollTo(selector) {
    return this.eval(`(function(){
      var el = document.querySelector(${JSON.stringify(selector)});
      if (!el) return -1;
      el.scrollIntoView({block:'center'});
      return Math.round(el.getBoundingClientRect().top);
    })()`);
  }

  async screenshot(file) {
    const r = await this.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(file, Buffer.from(r.data, 'base64'));
  }
}

/* ------------------------------------------------------------
   浏览器实例
   ------------------------------------------------------------ */
class Browser {
  constructor(proc, cdp, userDataDir) {
    this.proc = proc;
    this.cdp = cdp;
    this.userDataDir = userDataDir;
    this.pages = [];
  }

  static async launch(opts) {
    opts = opts || {};
    const bin = opts.bin || findChrome();
    const port = await freePort();
    const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gline-cdp-'));

    const args = [
      '--headless=new',
      '--remote-debugging-port=' + port,
      '--user-data-dir=' + userDataDir,
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-extensions',
      '--disable-background-networking',
      '--disable-features=Translate,MediaRouter',
      '--disable-sync',
      '--mute-audio',
      '--hide-scrollbars',
      '--window-size=' + (opts.width || 1280) + ',' + (opts.height || 900),
      'about:blank'
    ];
    if (opts.proxyServer) args.unshift('--proxy-server=' + opts.proxyServer);

    const proc = spawn(bin, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let stderr = '';
    proc.stderr.on('data', d => { stderr += d.toString(); });

    let version;
    try {
      version = await waitJson('http://127.0.0.1:' + port + '/json/version', opts.timeout || 20000);
    } catch (e) {
      try { proc.kill(); } catch (e2) {}
      throw new Error(e.message + '\n' + stderr.slice(-800));
    }

    const cdp = await CDP.connect(version.webSocketDebuggerUrl);
    const b = new Browser(proc, cdp, userDataDir);
    b.bin = bin;
    b.port = port;
    return b;
  }

  async newPage() {
    const t = await this.cdp.send('Target.createTarget', { url: 'about:blank' });
    const a = await this.cdp.send('Target.attachToTarget', { targetId: t.targetId, flatten: true });
    const p = new Page(this, a.sessionId, t.targetId);
    await p.send('Page.enable');
    await p.send('Runtime.enable');
    await p.send('Emulation.setDeviceMetricsOverride', {
      width: 1280, height: 900, deviceScaleFactor: 1, mobile: false
    }).catch(() => {});
    this.pages.push(p);
    return p;
  }

  async close() {
    this.cdp.close();
    try { this.proc.kill(); } catch (e) {}
    await sleep(150);
    try { fs.rmSync(this.userDataDir, { recursive: true, force: true }); } catch (e) {}
  }
}

module.exports = { launch: Browser.launch, findChrome, sleep, freePort };
