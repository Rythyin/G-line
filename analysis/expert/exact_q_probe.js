'use strict';
/* 精确 Q 原型：DFS over 本回合 trail，把沿途画出的边实时计入对手 W_o
   并带「乐观阻塞上界」剪枝。仅用于窄带状态测量开销与真值。 */
const fs = require('fs');
const L = require('./lib.js');
const C = require('./safeland_core.js');
const env = L.H.load();
const { A, G } = env;
const FILE = process.argv[2] || 'out/baseline_hard_hard_s.json';
const ONLY_ROOT = process.argv[3] !== 'all';
const data = JSON.parse(fs.readFileSync(__dirname + '/' + FILE, 'utf8'));
const narrow = JSON.parse(fs.readFileSync(__dirname + '/out/narrow_cands.json', 'utf8'));
const cands = ONLY_ROOT ? narrow.filter(c => c.chain === 0) : narrow;

const N = G.N;
const EA = C.makeEA(G);
const S_o = new Uint8Array(N), W_o = new Uint8Array(N), Good_o = new Uint8Array(N);
const S_t = new Uint8Array(N);
const Aflag = new Uint8Array(N);
const mark = new Int32Array(N); let stamp = 0;
const woBuf = new Uint8Array(N);

function isB(v){ return C.isB(G, v); }
function along(a, b){ return C.along(G, a, b); }

/* 用当前 EA 计算对手(1-mover)的 W 表（写 woBuf/S_o 等），返回 woBuf */
function oppW(mover){
  C.buildS(G, EA, 1 - mover, S_o);
  C.winTable(G, EA, 1 - mover, S_o, woBuf, Good_o);
  return woBuf;
}

function exactQ(mover, pos, anchor, restrict, capNodes){
  const tgt = G.T[mover], bad = G.T[1 - mover], o = 1 - mover;
  /* A_t：由当前 EA 一次定下（未来 trail 端点都在 A 内） */
  C.buildS(G, EA, mover, S_t);
  for (let v = 0; v < N; v++) Aflag[v] = S_t[v];
  if (anchor >= 0) Aflag[anchor] = 1;
  /* D_t 出边 & 出口：按当前 EA 空边构造；运行中 EA 变化，遍历时再判 EA[k]===-1 */
  /* 简化：直接按邻接表演算时判断 */
  const nodes = { n: 0, cap: capNodes || 200000, aborted: false };
  const wo = new Uint8Array(N);       // 临时 W 缓冲（避免覆盖递归中共享？只在局部即时用）
  const S2 = new Uint8Array(N), G2 = new Uint8Array(N);

  function safeExitNow(u){
    /* 当前 EA + 出口边 e 后，对手 W[v] 是否为 0 */
    C.buildS(G, EA, o, S2);
    C.winTable(G, EA, o, S2, wo, G2);
    const nb = G.NB[u];
    for (let i = 0; i < nb.length; i++){
      const v = nb[i].to, k = nb[i].k;
      if (EA[k] !== -1) continue;
      if (v !== tgt && v !== bad && Aflag[v]) continue;   // 内部/目标另算
      if (v === bad) continue;
      if (isB(u) && along(u, v)) continue;
      if (v === tgt) return true;
      if (wo[v] === 0) return true;
      EA[k] = mover;
      C.winTable(G, EA, o, S2, wo, G2);
      const ok = (wo[v] === 0);
      EA[k] = -1;
      if (ok) return true;
    }
    return false;
  }

  function optimisticPossible(u){
    /* 从 u 可达集 R（按当前 EA）；把 R 内全部空边 + 每个出口边 视作已堵，仍无安全出口 => 剪 */
    stamp++;
    const vis = new Uint8Array(N);
    const q = [u]; vis[u] = 1;
    for (let h = 0; h < q.length; h++){
      const x = q[h], nb = G.NB[x];
      for (let i = 0; i < nb.length; i++){
        const v = nb[i].to, k = nb[i].k;
        if (EA[k] !== -1) continue;
        if (isB(x) && along(x, v)) continue;
        if (v === bad) continue;
        if (v === tgt) return true;               // 可胜
        if (Aflag[v] && !vis[v]){ vis[v] = 1; q.push(v); }
      }
    }
    /* 堵 R 内空边 */
    const bl = [];
    for (let x = 0; x < N; x++){
      if (!vis[x]) continue;
      const nb = G.NB[x];
      for (let i = 0; i < nb.length; i++){
        const k = nb[i].k;
        if (nb[i].to > x || (nb[i].to === x)) continue;
        if (EA[k] !== -1) continue;
        if (!vis[nb[i].to]) continue;
        EA[k] = mover; bl.push(k);
      }
    }
    C.buildS(G, EA, o, S2);
    C.winTable(G, EA, o, S2, wo, G2);
    let possible = false;
    for (let h = 0; h < q.length && !possible; h++){
      const x = q[h], nb = G.NB[x];
      for (let i = 0; i < nb.length; i++){
        const v = nb[i].to, k = nb[i].k;
        if (EA[k] !== -1) continue;
        if (Aflag[v]) continue;
        if (v === bad) continue;
        if (v === tgt) { possible = true; break; }
        if (isB(x) && along(x, v)) continue;
        if (wo[v] === 0){ possible = true; break; }
        EA[k] = mover;
        C.winTable(G, EA, o, S2, wo, G2);
        const ok = (wo[v] === 0);
        EA[k] = -1;
        if (ok){ possible = true; break; }
      }
    }
    for (let i = 0; i < bl.length; i++) EA[bl[i]] = -1;
    return possible;
  }

  function dfs(u, isRoot){
    nodes.n++;
    if (nodes.n > nodes.cap){ nodes.aborted = true; return false; }
    if (safeExitNow(u)) return true;
    if (nodes.aborted) return false;
    /* 继续走内部有向边 */
    const nb = G.NB[u];
    /* 排序：先试通向 likely helpful 的边？先普通序 */
    for (let i = 0; i < nb.length; i++){
      const v = nb[i].to, k = nb[i].k;
      if (EA[k] !== -1) continue;
      if (!Aflag[v]) continue;
      if (v === bad) continue;
      if (v === tgt) return true;
      if (isB(u) && along(u, v)) continue;
      if (isRoot && u === pos && !restrict && isB(u) && along(u, v)) {} // covered
      /* 环/回路剪枝：乐观可能后才递归；先判 optimisticPossible(v)？ */
      EA[k] = mover;
      if (optimisticPossible(v) && dfs(v, false)){ EA[k] = -1; return true; }
      EA[k] = -1;
      if (nodes.aborted) return false;
    }
    return false;
  }
  /* 根 initial restrict：若 pos 在边界且 restrict，沿边界出边禁用；D 规则本就对 boundary 禁用 along，一致。
     若 pos 边界且 restrict=false（理论少见）：允许沿边界，需特判——则先把根允许的 along 边加入遍历。 */
  return { ok: dfs(pos, true), nodes: nodes.n, aborted: nodes.aborted };
}

const rows = [];
const env2 = L.H.load();
const { A:A2, G:G2 } = env2;
for (const c of cands){
  const g = data.games[c.gi];
  /* 用 env2 重放到 c.i，但 exactQ 用 env 的 G/EA？需要同一 G。干脆直接用 env 重放，但会破坏后续？逐行独立 newMatch。 */
  L.H.newMatch(env, { size: data.size || 's' });
  for (let j = 0; j < c.i; j++){
    const mv = g.moves[j].to;
    const mm = A.movesAt(G.pos, G.restrict).find(x => x.to === mv);
    if (!mm) break;
    L.H.play(env, mm);
  }
  C.loadEA(G, EA, G.owner);
  const t0 = Date.now();
  const r = exactQ(c.mover, G.pos, c.anchor, G.restrict, +(process.argv[4] || 200000));
  const ms = Date.now() - t0;
  rows.push({ seed:c.seed, ply:c.ply, chain:c.chain, exact:r.ok, nodes:r.nodes, aborted:r.aborted, ms, moverWon:c.moverWon });
  console.log(JSON.stringify(rows[rows.length-1]));
}
console.log(JSON.stringify({ n: rows.length, exactTrue: rows.filter(r=>r.exact).length, aborted: rows.filter(r=>r.aborted).length,
  totalMs: rows.reduce((s,r)=>s+r.ms,0), maxNodes: Math.max(...rows.map(r=>r.nodes)) }));
fs.writeFileSync(__dirname + '/out/exact_q_probe.json', JSON.stringify(rows));
process.exit(0);
