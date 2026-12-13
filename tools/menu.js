/*
 * 测试菜单（中文都放在这个文件里，不放进 .bat）
 * ----------------------------------------------------------------
 * 为什么菜单用 node 写、而不是全塞进批处理：
 *   cmd.exe 读 UTF-8 批处理是按字节分块解析的，长中文行经常在中文字符
 *   中间被切断，于是整行被当成命令执行 —— 第一版 test.bat 就是这样：
 *   `echo ... 把地址发给对方即可` 被切成半句，直接掉进了「公网服务」分支。
 *   批处理只留 ASCII（chcp + node），中文交给 node 输出，永远不会串。
 *
 * 用法：
 *   test.bat            双击出菜单
 *   test.bat all        直接跑某一项
 *   node tools/menu.js e2e
 */
'use strict';

const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const readline = require('readline');

const ROOT = path.resolve(__dirname, '..');
const ARG = (process.argv[2] || '').toLowerCase();

const ITEMS = [
  { key: '1', id: 'all',    label: '全部单元测试',           note: 'tests/ 下全部套件，约 6 分钟，不开浏览器' },
  { key: '2', id: 'e2e',    label: '双浏览器对局（本机）',    note: '自动开两个 Chrome，约 20 秒' },
  { key: '3', id: 'tunnel', label: '双浏览器对局（公网）',    note: '走 cloudflared，约 2 分钟' },
  { key: '4', id: 'mobile', label: '手机模拟（触摸落子）',    note: '390×844，约 1 分钟' },
  { key: '5', id: 'serve',  label: '启动联机服务（局域网）',  note: '手机/另一台电脑连上来自己下' },
  { key: '6', id: 'servetun', label: '启动联机服务（公网）',  note: '给对方发公网链接' }
];

function line(ch) { console.log(ch || ''); }

function banner() {
  line();
  line('  G-LINE 测试');
  line('  ----------------------------------------------------------');
  ITEMS.forEach(it => {
    line('   ' + it.key + '   ' + pad(it.label, 22, 36) + it.note);
  });
  line('   0   退出');
  line();
}

/* 中文按显示宽度补齐（全角算 2），否则菜单右边参差不齐 */
function pad(s, min, max) {
  let w = 0;
  for (const ch of s) w += /[\u4e00-\u9fff\u3000-\u303f\uff00-\uffef]/.test(ch) ? 2 : 1;
  const target = Math.max(min, Math.min(max, w));
  return s + ' '.repeat(Math.max(0, target - w + 2));
}

function run(cmd, args, opts) {
  return new Promise(resolve => {
    const p = spawn(cmd, args, Object.assign({ cwd: ROOT, stdio: 'inherit' }, opts || {}));
    p.on('exit', code => resolve(code === null ? 1 : code));
    p.on('error', e => { line('  启动失败：' + e.message); resolve(1); });
  });
}

async function runAll() {
  line();
  line('  === 单元测试（规则 / 棋谱 / AI / 联机同步 / 房间 / 掉线判胜）===');
  line();
  const dir = path.join(ROOT, 'tests');
  const files = fs.readdirSync(dir).filter(f => /\.test\.js$/.test(f)).sort();
  const failed = [];
  for (const f of files) {
    line('  --- ' + f);
    const code = await run(process.execPath, [path.join(dir, f)]);
    if (code !== 0) failed.push(f);
  }
  line();
  if (failed.length) {
    line('  [未通过] ' + failed.join('、'));
    line('  往上翻那个文件的输出，第一行 FAIL 就是原因。');
  } else {
    line('  [通过] ' + files.length + ' 套全过');
  }
  line();
  return failed.length ? 1 : 0;
}

async function dispatch(id) {
  switch (id) {
    case 'all':    return runAll();
    case 'e2e':
      line();
      line('  === 双浏览器对局：本机 ===');
      line('  会开两个无界面 Chrome，跑完自动关掉。');
      line();
      return run(process.execPath, [path.join(ROOT, 'tools', 'e2e.js'), '--moves', '50', '--grace', '3000']);
    case 'tunnel':
      line();
      line('  === 双浏览器对局：公网隧道 ===');
      line('  cloudflared 要注册隧道，光等地址能访问就要 1 分钟左右。');
      line();
      return run(process.execPath, [path.join(ROOT, 'tools', 'e2e.js'), '--tunnel', '--moves', '50', '--grace', '3000']);
    case 'mobile':
      line();
      line('  === 手机模拟：390×844 / 触摸落子 ===');
      line();
      return run(process.execPath, [path.join(ROOT, 'tools', 'mobile.js')]);
    case 'serve':
      line();
      line('  === 联机服务：局域网 ===');
      line('  同一 WiFi 下的手机/电脑，用下面打印的「局域网」地址打开。');
      line('  按 Ctrl+C 停止，回到菜单。');
      line();
      return run(process.execPath, [path.join(ROOT, 'server.js')]);
    case 'servetun':
      line();
      line('  === 联机服务：公网隧道 ===');
      line('  地址打印出来后约 10 秒才能访问；把它发给对方即可。');
      line('  按 Ctrl+C 停止，回到菜单。');
      line();
      return run(process.execPath, [path.join(ROOT, 'server.js'), '--tunnel']);
    default:
      return 0;
  }
}

function ask(rl) {
  return new Promise(resolve => {
    if (rl.closed) return resolve('');
    rl.question('  选择: ', a => resolve(String(a || '').trim()));
  });
}

(async () => {
  /* 带参数：跑完就退出，不留在菜单里等输入（方便脚本化和管道） */
  if (ARG) {
    const hit = ITEMS.find(it => it.id === ARG || it.key === ARG);
    if (!hit) {
      line('  没有这一项：' + ARG + '（可用 ' + ITEMS.map(i => i.id).join(' / ') + '）');
      process.exit(2);
    }
    process.exitCode = await dispatch(hit.id) ? 1 : 0;
    return;
  }

  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  rl.closed = false;
  rl.on('close', () => { rl.closed = true; });

  for (;;) {
    banner();
    const a = await ask(rl);
    if (rl.closed || a === '0' || a === 'q' || a === 'exit') break;
    const hit = ITEMS.find(it => it.key === a || it.id === a);
    if (!hit) { line('  没有这一项：' + a); continue; }
    await dispatch(hit.id);
  }
  rl.close();
})();
