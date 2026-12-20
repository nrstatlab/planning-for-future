#!/usr/bin/env node
/* Checks the distribution atlas library (assets/atlas-lib.js).
 *
 * 1. Every density, probability, copula measure and fitted value agrees with
 *    tools/atlas_reference.json, which tools/atlas_reference.py computes
 *    independently with scipy and statsmodels.
 * 2. For every distribution, at its defaults and at the parameter sets in the
 *    reference file: the parameters are accepted, the density sums to 1, the
 *    moments found by summing over a fine grid match the closed forms, the
 *    conditional mean matches the stated regression curve, and 20,000 seeded
 *    simulated points reproduce the means, variances and covariance.
 *
 * Run: node tools/check_atlas.js   (exit code 1 on any failure)
 */
'use strict';
const path = require('path');
const fs = require('fs');
const A = require(path.join(__dirname, '..', 'assets', 'atlas-lib.js'));
const REF = JSON.parse(fs.readFileSync(path.join(__dirname, 'atlas_reference.json'), 'utf8'));
// --only=id1,id2 limits the run to those distributions (for working on a few at a time)
const ONLY = (process.argv.find(a => a.startsWith('--only=')) || '').slice(7).split(',').filter(Boolean);
const want = id => !ONLY.length || ONLY.includes(id);

let fails = 0, passes = 0;
function ok(cond, msg) { if (cond) passes++; else { fails++; console.log('FAIL ' + msg); } }
const lg = require(path.join(__dirname, '..', 'assets', 'stats3d-lib.js')).lgamma;
const fmt = v => (typeof v === 'number' ? (Math.abs(v) < 1e-3 || Math.abs(v) >= 1e4 ? v.toExponential(4) : v.toFixed(6)) : String(v));

/* ---------- 1. agreement with the reference values ---------- */
// Values the library finds by numerical integration or root-finding get a looser tolerance.
const LOOSE = { cheriyan: 1e-7, 't-copula': 1e-7, frank: 1e-7 };
for (const c of REF.cases) {
  if (!want(c.id)) continue;
  const d = A.byId(c.id);
  if (!d) { ok(false, 'unknown id ' + c.id); continue; }
  const p = c.p, at = c.at;
  if (c.what === 'cdf' && !d.cdf) continue;      // the atlas offers no closed-form C(u, v) for this copula
  let got;
  if (c.what === 'pdf') got = d.pdf(at[0], at[1], p);
  else if (c.what === 'pmf') got = d.pmf(at[0], at[1], p);
  else if (c.what === 'cdf') got = d.cdf(at[0], at[1], p);
  else if (c.what === 'tau') got = d.tau(p);
  else if (c.what === 'rhoS') got = d.rhoS(p);
  else if (c.what === 'pdf3') got = d.pdf3(at[0], at[1], at[2], p, d.prep ? d.prep(p) : null);
  else if (c.what === 'pmf3') got = d.pmf3(at[0], at[1], at[2], p, d.prep ? d.prep(p) : null);
  const tol = (LOOSE[c.id] || 1e-9) * Math.max(1, Math.abs(c.value));
  ok(Math.abs(got - c.value) <= tol, `${c.what} ${c.id} ${JSON.stringify(p)} at ${JSON.stringify(at)}: atlas ${fmt(got)}, reference ${fmt(c.value)}`);
}

function region(r) {
  if (r.type === 'rect') return A.regions.rect(r.a, r.b, r.c, r.d);
  if (r.type === 'sum') return A.regions.sum(r.t);
  if (r.type === 'xley') return A.regions.xley();
  throw new Error('region ' + r.type);
}
for (const q of REF.probs) {
  if (!want(q.id)) continue;
  const d = A.byId(q.id), res = A.probability(d, q.p, region(q.region));
  const tol = d.kind === 'd' ? 1e-9 : 1e-6;
  ok(Math.abs(res.mass - 1) <= (d.kind === 'd' ? 1e-9 : 1e-6), `probability ${q.id} ${JSON.stringify(q.p)}: total ${fmt(res.mass)}`);
  ok(Math.abs(res.p - q.value) <= tol, `probability ${q.id} ${JSON.stringify(q.p)} ${JSON.stringify(q.region)}: atlas ${fmt(res.p)}, reference ${fmt(q.value)}`);
}

{
  const f = REF.fitNormal, g = A.fitNormal(f.x, f.y), m = A.mardia(f.x, f.y);
  for (const k of ['m1', 'm2', 's1', 's2', 'r']) ok(Math.abs(g[k] - f[k]) < 1e-9, `fitNormal ${k}: ${fmt(g[k])} vs ${fmt(f[k])}`);
  for (const k of ['b1', 'b2', 'skewStat', 'pSkew', 'kurtZ', 'pKurt']) ok(Math.abs(m[k] - f[k]) < 1e-8 * Math.max(1, Math.abs(f[k])), `mardia ${k}: ${fmt(m[k])} vs ${fmt(f[k])}`);
  const P = REF.fitPoisson2, h = A.fitPoisson2(P.x, P.y);
  for (const k of ['l1', 'l2', 'l12']) ok(Math.abs(h[k] - P[k]) < 1e-9, `fitPoisson2 ${k}: ${fmt(h[k])} vs ${fmt(P[k])}`);
}

/* ---------- 2. the library's own consistency ---------- */
// A finite window cannot hold quite all of the variance when the fourth moment is infinite
// (Mardia's Pareto with a = 3 loses about 2 parts in 100,000), so that law gets a slightly looser check;
// such laws also get no variance check on the simulated sample.
const HEAVY = { 'mardia-pareto': 2e-5, lomax2: 2e-5, pearson7: 2e-5, 'skew-t': 2e-5, slash: 2e-5, 'pareto-conditionals': 2e-5,
  'bivariate-f': 2e-5, burr2: 2e-5, 'normal-inv-gamma': 2e-5, 'frechet-logistic': 2e-5 };
function noFourth(d, p) {
  return (d.id === 'student-t' && p.nu <= 4) || (d.id === 'mardia-pareto' && p.a <= 4) ||
    (d.id === 'inv-dirichlet' && p.a3 <= 4) || d.id === 'cauchy' || (d.id === 'lomax2' && p.a <= 4) ||
    (d.id === 'pearson7' && p.m <= 3) || (d.id === 'skew-t' && p.nu <= 4) || (d.id === 'slash' && p.q <= 4) ||
    (d.id === 'pareto-conditionals' && p.a <= 4) || (d.id === 'bivariate-f' && p.n0 <= 8) ||
    (d.id === 'burr2' && (p.k * p.c1 <= 4 || p.k * p.c2 <= 4)) || (d.id === 'normal-inv-gamma' && p.a <= 4) ||
    (d.id === 'frechet-logistic' && p.al <= 4);
}

const checkWindow = (d, p) => A.window(d, p);

function sampleCheck(label, d, p, mom, pts, exact) {
  const n = pts.length, st = A.sampleStats(pts);
  const se = v => Math.sqrt(v / n);
  ok(Math.abs(st.m[0] - mom.mx) <= 4.5 * se(mom.vx), `${label}: sample mean of X ${fmt(st.m[0])}, true ${fmt(mom.mx)}`);
  ok(Math.abs(st.m[1] - mom.my) <= 4.5 * se(mom.vy), `${label}: sample mean of Y ${fmt(st.m[1])}, true ${fmt(mom.my)}`);
  if (noFourth(d, p)) return;
  // standard errors of the sample variances and covariance, from the sample's own fourth moments
  let a = 0, b = 0, c = 0;
  for (const q of pts) {
    const u = q[0] - st.m[0], v = q[1] - st.m[1];
    a += (u * u - st.S[0][0]) ** 2; b += (v * v - st.S[1][1]) ** 2; c += (u * v - st.S[0][1]) ** 2;
  }
  const slack = exact ? 0 : 0.002;     // grid sampling (no exact sampler) carries a small discretisation error
  ok(Math.abs(st.S[0][0] - mom.vx) <= 5 * Math.sqrt(a / n / n) + slack * mom.vx, `${label}: sample variance of X ${fmt(st.S[0][0])}, true ${fmt(mom.vx)}`);
  ok(Math.abs(st.S[1][1] - mom.vy) <= 5 * Math.sqrt(b / n / n) + slack * mom.vy, `${label}: sample variance of Y ${fmt(st.S[1][1])}, true ${fmt(mom.vy)}`);
  if (isFinite(mom.cov)) ok(Math.abs(st.S[0][1] - mom.cov) <= 5 * Math.sqrt(c / n / n) + slack * Math.sqrt(mom.vx * mom.vy), `${label}: sample covariance ${fmt(st.S[0][1])}, true ${fmt(mom.cov)}`);
}

for (const d of A.list) {
  if (!want(d.id)) continue;
  const sets = [A.defaults(d)].concat(REF.sets[d.id] || []);
  sets.forEach((p, si) => {
    const label = `${d.id} set ${si} ${JSON.stringify(p)}`;
    ok(A.checkParams(d, p) === null, `${label}: parameters refused: ${A.checkParams(d, p)}`);

    if (d.kind === 'c3' || d.kind === 'd3') { checkTri(d, p, label); return; }

    const nm = A.moments(d, p);
    const sing = d.singular ? d.singular(p).mass : 0;
    const massTol = d.kind === 'd' ? 1e-9 : 1e-6;
    ok(Math.abs(nm.mass + sing - 1) <= massTol, `${label}: total probability ${fmt(nm.mass + sing)}`);

    const mom = d.mom ? d.mom(p) : null;
    const hasMom = mom && isFinite(mom.vx) && isFinite(mom.vy);
    ok(d.id === 'cauchy' || hasMom, `${label}: no closed-form moments`);
    if (hasMom && !sing) {
      const rel = HEAVY[d.id] || 1e-6;
      const sx = Math.sqrt(mom.vx), sy = Math.sqrt(mom.vy);
      ok(Math.abs(nm.mx - mom.mx) <= rel * sx + 1e-12, `${label}: integrated mean of X ${fmt(nm.mx)}, closed form ${fmt(mom.mx)}`);
      ok(Math.abs(nm.my - mom.my) <= rel * sy + 1e-12, `${label}: integrated mean of Y ${fmt(nm.my)}, closed form ${fmt(mom.my)}`);
      ok(Math.abs(nm.vx - mom.vx) <= 2 * rel * mom.vx + 1e-12, `${label}: integrated variance of X ${fmt(nm.vx)}, closed form ${fmt(mom.vx)}`);
      ok(Math.abs(nm.vy - mom.vy) <= 2 * rel * mom.vy + 1e-12, `${label}: integrated variance of Y ${fmt(nm.vy)}, closed form ${fmt(mom.vy)}`);
      if (isFinite(mom.cov)) ok(Math.abs(nm.cov - mom.cov) <= 2 * rel * sx * sy + 1e-12, `${label}: integrated covariance ${fmt(nm.cov)}, closed form ${fmt(mom.cov)}`);
    }
    // marginals: closed forms where every reader knows them, and copula marginals are uniform
    const MARG = {
      normal: (t, q) => Math.exp(-0.5 * ((t - q.m1) / q.s1) ** 2) / (q.s1 * Math.sqrt(2 * Math.PI)),
      kibble: (t, q) => Math.exp((q.al - 1) * Math.log(t) - t - lg(q.al)),
      mckay: (t, q) => Math.exp(q.p * Math.log(q.a) + (q.p - 1) * Math.log(t) - q.a * t - lg(q.p)),
      dirichlet: (t, q) => Math.exp(lg(q.a1 + q.a2 + q.a3) - lg(q.a1) - lg(q.a2 + q.a3) + (q.a1 - 1) * Math.log(t) + (q.a2 + q.a3 - 1) * Math.log(1 - t)),
      'gumbel-exp': (t) => Math.exp(-t), 'mardia-pareto': (t, q) => q.a / q.t1 * Math.pow(t / q.t1, -q.a - 1),
      'gumbel-exp2': (t) => Math.exp(-t), 'gumbel-exp3': (t) => Math.exp(-t),
      'hougaard-weibull': (t, q) => q.b1 / q.s1 * Math.pow(t / q.s1, q.b1 - 1) * Math.exp(-Math.pow(t / q.s1, q.b1)),
      lomax2: (t, q) => q.a / q.t1 * Math.pow(1 + t / q.t1, -q.a - 1),
      laplace2: (t, q) => Math.exp(-Math.SQRT2 * Math.abs(t) / q.s1) / (Math.SQRT2 * q.s1),
      'olkin-liu': (t, q) => Math.exp(lg(q.a + q.c) - lg(q.a) - lg(q.c) + (q.a - 1) * Math.log(t) + (q.c - 1) * Math.log(1 - t)),
      'fgm-normal': (t) => Math.exp(-0.5 * t * t) / Math.sqrt(2 * Math.PI),
      'bev-logistic': (t) => Math.exp(-t - Math.exp(-t)), 'bev-mixed': (t) => Math.exp(-t - Math.exp(-t)),
      'bev-neg-logistic': (t) => Math.exp(-t - Math.exp(-t)),
      'frechet-logistic': (t, q) => q.al * Math.pow(t, -q.al - 1) * Math.exp(-Math.pow(t, -q.al)),
      'fgm-logistic': (t) => Math.exp(-t) / Math.pow(1 + Math.exp(-t), 2), 'amh-logistic': (t) => Math.exp(-t) / Math.pow(1 + Math.exp(-t), 2),
      'mean-variance': (t, q) => { const s = q.sg / Math.sqrt(q.n); return Math.exp(-0.5 * ((t - q.mu) / s) ** 2) / (s * Math.sqrt(2 * Math.PI)); }
    };
    const mr = d.range(p);
    [0.25, 0.5, 0.75].forEach(f => {
      const t = mr.x[0] + f * (mr.x[1] - mr.x[0]);
      const want = d.copula ? 1 : MARG[d.id] ? MARG[d.id](t, p) : null;
      if (want !== null) ok(Math.abs(A.marginal(d, p, 'x', t) - want) <= 1e-7 * Math.max(1, want), `${label}: marginal of X at ${fmt(t)} ${fmt(A.marginal(d, p, 'x', t))}, closed form ${fmt(want)}`);
    });
    // copulas: the covariance is not closed-form for most, but Kendall's tau of a sample must match tau
    const S = A.sample(d, p, 20000, 20261217 + si, null);
    if (hasMom) sampleCheck(label, d, p, mom, S.pts, S.exact);
    if (d.tau) {
      const tau = A.kendall(S.pts.slice(0, 3000));
      ok(Math.abs(tau - d.tau(p)) <= 0.03, `${label}: Kendall's tau of 3000 simulated points ${fmt(tau)}, true ${fmt(d.tau(p))}`);
    }

    // regression curves: the mean of the conditional density equals the stated E(Y | X = x)
    if (d.regYX && !sing) {
      const r = d.range(p);
      [0.3, 0.5, 0.7].forEach(t => {
        let x0 = r.x[0] + t * (r.x[1] - r.x[0]);
        if (d.kind === 'd') x0 = Math.round(x0);
        const cd = A.conditional(d, p, 'y', x0);
        if (!cd) { ok(false, `${label}: no conditional at x = ${x0}`); return; }
        const want = d.regYX(x0, p), sd = Math.sqrt(Math.max(cd.var, 1e-12));
        ok(Math.abs(cd.mean - want) <= (d.kind === 'd' ? 1e-9 : d.heavy ? 1e-3 : 1e-6) * sd + 1e-9, `${label}: E(Y | X = ${fmt(x0)}) from the density ${fmt(cd.mean)}, stated ${fmt(want)}`);
      });
    }
  });
}

function checkTri(d, p, label) {
  const c = d.prep ? d.prep(p) : null, mom = d.mom3(p, c), r = d.range(p);
  let m0 = 0; const m = [0, 0, 0], M = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  if (d.kind === 'd3') {
    const top = [r.x[1], r.y[1], r.z[1]].map(v => 3 * v + 5);
    for (let i = 0; i <= top[0]; i++) for (let j = 0; j <= top[1]; j++) for (let k = 0; k <= top[2]; k++) {
      const f = d.pmf3(i, j, k, p, c); if (!f) continue;
      const v = [i, j, k]; m0 += f;
      for (let a = 0; a < 3; a++) { m[a] += f * v[a]; for (let b = 0; b < 3; b++) M[a][b] += f * v[a] * v[b]; }
    }
  } else {
    const n = 90, lo = [r.x[0], r.y[0], r.z[0]], hi = [r.x[1], r.y[1], r.z[1]];
    // widen the range on each side where the law has probability beyond it (not below 0 for a positive law)
    if (d.id !== 'tri-dirichlet' && !d.bounded3) for (let a = 0; a < 3; a++) { const wd = hi[a] - lo[a]; if (lo[a] !== 0) lo[a] -= wd; hi[a] += wd; }
    const h = [0, 1, 2].map(a => (hi[a] - lo[a]) / n), vol = h[0] * h[1] * h[2];
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) for (let k = 0; k < n; k++) {
      const v = [lo[0] + (i + 0.5) * h[0], lo[1] + (j + 0.5) * h[1], lo[2] + (k + 0.5) * h[2]];
      const f = d.pdf3(v[0], v[1], v[2], p, c) * vol; if (!f) continue;
      m0 += f;
      for (let a = 0; a < 3; a++) { m[a] += f * v[a]; for (let b = 0; b < 3; b++) M[a][b] += f * v[a] * v[b]; }
    }
  }
  const tolMass = d.kind === 'd3' ? 1e-6 : d.id === 'tri-t' ? 0.01 : 0.005;
  ok(Math.abs(m0 - 1) <= tolMass, `${label}: total probability ${fmt(m0)}`);
  const rel = d.kind === 'd3' ? 1e-6 : d.id === 'tri-t' ? 0.08 : 0.02;
  for (let a = 0; a < 3; a++) {
    const mu = m[a] / m0, sd = Math.sqrt(mom.S[a][a]);
    ok(Math.abs(mu - mom.m[a]) <= rel * sd + 1e-9, `${label}: grid mean ${a + 1} ${fmt(mu)}, closed form ${fmt(mom.m[a])}`);
    for (let b = 0; b < 3; b++) {
      const cv = M[a][b] / m0 - mu * (m[b] / m0);
      ok(Math.abs(cv - mom.S[a][b]) <= 2 * rel * Math.sqrt(mom.S[a][a] * mom.S[b][b]) + 1e-9, `${label}: integrated covariance ${a + 1}${b + 1} ${fmt(cv)}, closed form ${fmt(mom.S[a][b])}`);
    }
  }
  const S = A.sample(d, p, 20000, 99, c);
  const st = A.sampleStats(S.pts), n = S.pts.length;
  for (let a = 0; a < 3; a++) {
    ok(Math.abs(st.m[a] - mom.m[a]) <= 4.5 * Math.sqrt(mom.S[a][a] / n), `${label}: sample mean ${a + 1} ${fmt(st.m[a])}, true ${fmt(mom.m[a])}`);
    for (let b = a; b < 3; b++) {
      const tol = 6 * Math.sqrt((mom.S[a][a] * mom.S[b][b] + mom.S[a][b] ** 2) / n) * (d.id === 'tri-t' ? 2 : 1);
      ok(Math.abs(st.S[a][b] - mom.S[a][b]) <= tol, `${label}: sample covariance ${a + 1}${b + 1} ${fmt(st.S[a][b])}, true ${fmt(mom.S[a][b])}`);
    }
  }
}

console.log(`check_atlas: ${passes} passed, ${fails} failed (${A.list.length} distributions)`);
process.exit(fails ? 1 : 0);
