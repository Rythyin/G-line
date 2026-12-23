/* 逻辑回归（IRLS / 牛顿法 + L2 正则）拟合：特征 → 该方最终获胜概率。
   输出标准化系数、模型 AUC 与各单特征 AUC。 */
'use strict';
const fs = require('fs');
const path = require('path');
const D = JSON.parse(fs.readFileSync(path.join(__dirname, 'out', 'dataset.json'), 'utf8'));
const NAMES = D.NAMES, rows = D.rows;
const p = NAMES.length;
const Xraw = rows.map(r => r.x.slice());
const y = rows.map(r => r.win);

/* 标准差为零的列直接剔除 */
let cols = [];
for (let j = 0; j < p; j++){
  let m = 0; Xraw.forEach(x => m += x[j]); m /= Xraw.length;
  let v = 0; Xraw.forEach(x => v += (x[j] - m) * (x[j] - m)); v /= Xraw.length;
  cols.push({ j, m, sd: Math.sqrt(v) });
}
const keep = cols.filter(c => c.sd > 1e-9);
console.log('纳入特征:', keep.map(c => NAMES[c.j]).join(', '));
const d = keep.length;
const Z = Xraw.map(x => [1].concat(keep.map(c => (x[c.j] - c.m) / c.sd)));

function sigmoid(t){ return t >= 0 ? 1 / (1 + Math.exp(-t)) : Math.exp(t) / (1 + Math.exp(t)); }
function solve(A, b){ // 高斯消元
  const n = b.length, M = A.map((r, i) => r.concat([b[i]]));
  for (let i = 0; i < n; i++){
    let piv = i; for (let r = i + 1; r < n; r++) if (Math.abs(M[r][i]) > Math.abs(M[piv][i])) piv = r;
    [M[i], M[piv]] = [M[piv], M[i]];
    const dv = M[i][i] || 1e-12;
    for (let c = i; c <= n; c++) M[i][c] /= dv;
    for (let r = 0; r < n; r++){
      if (r === i) continue;
      const f = M[r][i]; if (!f) continue;
      for (let c = i; c <= n; c++) M[r][c] -= f * M[i][c];
    }
  }
  return M.map(r => r[n]);
}
function loss(w, lambda){
  let s = 0;
  for (let i = 0; i < Z.length; i++){
    const t = Z[i].reduce((a, v, j) => a + v * w[j], 0), pr = sigmoid(t);
    s -= y[i] * Math.log(pr + 1e-12) + (1 - y[i]) * Math.log(1 - pr + 1e-12);
  }
  for (let j = 1; j < w.length; j++) s += 0.5 * lambda * w[j] * w[j];
  return s;
}
function irls(lambda){
  let w = new Array(d + 1).fill(0);
  for (let it = 0; it < 60; it++){
    const g = new Array(d + 1).fill(0), H = Array.from({ length: d + 1 }, () => new Array(d + 1).fill(0));
    for (let i = 0; i < Z.length; i++){
      const t = Z[i].reduce((a, v, j) => a + v * w[j], 0), pr = sigmoid(t), s = Math.max(pr * (1 - pr), 1e-9);
      for (let a = 0; a <= d; a++){
        g[a] += (y[i] - pr) * Z[i][a];
        for (let b = 0; b <= d; b++) H[a][b] += s * Z[i][a] * Z[i][b];
      }
    }
    for (let j = 1; j <= d; j++){ H[j][j] += lambda; g[j] -= lambda * w[j]; }
    const step = solve(H, g);
    let maxStep = 0; for (let j = 0; j <= d; j++){ w[j] += step[j]; maxStep = Math.max(maxStep, Math.abs(step[j])); }
    if (maxStep < 1e-7) break;
  }
  return w;
}
function auc(scores, labels){
  const idx = scores.map((_, i) => i).sort((a, b) => scores[a] - scores[b]);
  let n1 = 0, n0 = 0, rankSum = 0, i = 0;
  while (i < idx.length){
    let j = i; while (j < idx.length && scores[idx[j]] === scores[idx[i]]) j++;
    const r = (i + 1 + j) / 2;
    for (let k = i; k < j; k++){ if (labels[idx[k]] === 1){ rankSum += r; n1++; } else n0++; }
    i = j;
  }
  return (rankSum - n1 * (n1 + 1) / 2) / (n1 * n0);
}
const w = irls(1.0);
console.log('\n标准化系数（正 = 该方最终胜率更高）  含截距' + w[0].toFixed(3));
const scores = Z.map(z => z.reduce((a, v, j) => a + v * w[j], 0));
console.log('训练集 AUC =', auc(scores, y).toFixed(3));
console.log('\n特征 系数 z 单变量AUC');
keep.forEach((c, k) => console.log('  ' + NAMES[c.j].padEnd(12) + (w[k + 1] >= 0 ? '+' : '') + w[k + 1].toFixed(3) + '   ' + auc(Xraw.map(x => x[c.j]), y).toFixed(3)));
