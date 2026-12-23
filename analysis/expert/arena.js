/* ============================================================
   专家难度研究 · 并行对战台
   ------------------------------------------------------------
   用法：
     node arena.js --a hard:800 --b expert:1600 --n 20 --size s \
                   --seed 1000 --jobs 12 --out out.json [--cover] [--life] [--laststand] [--open 4]
   每局换先：偶数局 A 执红，奇数局 A 执蓝。统计以 A 为视角。
   ============================================================ */
'use strict';
const fs = require('fs');
const { fork } = require('child_process');

const ARGS = process.argv.slice(2);
function arg(name, def){
  const i = ARGS.indexOf('--' + name);
  return i >= 0 && i + 1 < ARGS.length ? ARGS[i + 1] : def;
}

/* ---------- 子进程：打一局 ---------- */
if (ARGS.includes('--worker')){
  let input = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', d => { input += d; });
  process.stdin.on('end', () => {
    const job = JSON.parse(input);
    try{
      const L = require('./lib.js');
      const env = L.H.load();
      const redP  = job.aIsRed ? job.a : job.b;
      const blueP = job.aIsRed ? job.b : job.a;
      const t0 = Date.now();
      const r = L.playGame(env, redP, blueP, {
        size: job.size, seed: job.seed, openPlies: job.openPlies,
        cover: job.cover, life: job.life, lastStand: job.lastStand
      });
      let aWin = null;
      if (r.winner === 0 || r.winner === 1) aWin = (r.winner === 0) ? job.aIsRed : !job.aIsRed;
      const ms = Date.now() - t0;
      process.send({ ok:true, seed:job.seed, aIsRed:job.aIsRed, winner:r.winner, reason:r.reason,
                     plies:r.plies, aWin, ms, moves:r.moves });
      process.exit(0);
    } catch (e){
      process.send({ ok:false, seed:job.seed, error:String(e && e.stack || e) });
      process.exit(1);
    }
  });
  return;
}

/* ---------- 父进程：调度 ---------- */
const A = arg('a', 'hard');
const B = arg('b', 'expert');
const N = +arg('n', 8);
const SIZE = arg('size', 's');
const SEED0 = +arg('seed', 1000);
const JOBS = +arg('jobs', 8);
const OPEN = +arg('open', 4);
const OUT = arg('out', '');
const COVER = ARGS.includes('--cover');
const LIFE = ARGS.includes('--life');
const LAST = ARGS.includes('--laststand');

const jobs = [];
for (let i = 0; i < N; i++){
  jobs.push({
    a:A, b:B, aIsRed:(i % 2 === 1), seed:SEED0 + i * 7919,
    size:SIZE, openPlies:OPEN, cover:COVER, life:LIFE, lastStand:LAST
  });
}

const results = [];
let next = 0, running = 0, finished = false;
const tStart = Date.now();

function summarize(){
  const done = results.filter(r => r.ok);
  const aw = done.filter(r => r.aWin === true).length;
  const bw = done.filter(r => r.aWin === false).length;
  const dr = done.filter(r => r.aWin === null).length;
  const errs = results.length - done.length;
  return { done:done.length, aWin:aw, bWin:bw, draw:dr, errors:errs };
}

function finish(){
  if (finished) return;
  finished = true;
  const s = summarize();
  const total = s.aWin + s.bWin + s.draw;
  const summary = {
    a:A, b:B, n:N, size:SIZE, cover:COVER, life:LIFE, lastStand:LAST,
    aWin:s.aWin, bWin:s.bWin, draw:s.draw, errors:s.errors,
    winrate: total ? (s.aWin + 0.5 * s.draw) / total : null,
    pliesAvg: results.filter(r => r.ok).reduce((x, r) => x + r.plies, 0) / Math.max(1, results.filter(r => r.ok).length),
    ms: Date.now() - tStart, games: results
  };
  console.log(JSON.stringify({ a:A, b:B, n:N, aWin:s.aWin, bWin:s.bWin, draw:s.draw, errors:s.errors,
    winrate: summary.winrate === null ? null : +summary.winrate.toFixed(3),
    pliesAvg:+summary.pliesAvg.toFixed(1), ms:summary.ms }));
  if (OUT){ fs.mkdirSync(require('path').dirname(OUT), { recursive:true }); fs.writeFileSync(OUT, JSON.stringify(summary, null, 1)); }
  process.exit(0);
}

function launch(){
  while (running < JOBS && next < jobs.length){
    const job = jobs[next++];
    running++;
    const child = fork(__filename, ['--worker'], { stdio:['pipe', 'ignore', 'inherit', 'ipc'] });
    let got = false;
    child.on('message', msg => { got = true; results.push(msg); });
    child.on('exit', () => {
      if (!got) results.push({ ok:false, seed:job.seed, error:'worker exited without message' });
      running--;
      const s = summarize();
      if (results.length % 4 === 0 || results.length === jobs.length){
        console.log(`  [${results.length}/${jobs.length}] A(Done) ${s.aWin} : B ${s.bWin}  和 ${s.draw}  err ${s.errors}  (${((Date.now()-tStart)/1000).toFixed(0)}s)`);
      }
      if (results.length >= jobs.length) finish();
      else launch();
    });
    child.stdin.end(JSON.stringify(job));
  }
}
launch();
