/* StatsTricks360 — the mathematics behind the Distribution Atlas (3d-statistics/atlas.html).

   Nothing in this file touches the page. Each distribution is a record: its
   parameters and their limits, its density (or probability mass) function,
   the region to draw, closed-form moments where they exist, and a sampler.
   Everything else -- marginals, conditionals, regression curves,
   probabilities of regions, numerical moments -- is computed from the density
   by the shared routines at the end, so one density checks all the rest.

   tools/check_atlas.js runs this file in Node against tools/atlas_reference.json
   (scipy / statsmodels / sympy) and checks every distribution for total mass,
   moments and its sampler. The special functions come from stats3d-lib.js. */

(function (root) {
  'use strict';
  var S = (typeof module !== 'undefined' && module.exports) ? require('./stats3d-lib.js') : root.Stats3D;
  var A = {};
  var PI = Math.PI, LN2PI = Math.log(2 * PI);
  var lgamma = S.lgamma;

  /* ------------------------------------------------------------------ */
  /* Random numbers (seeded, so a sample can be reproduced)              */
  /* ------------------------------------------------------------------ */
  A.rng = function (seed) {
    var a = (seed >>> 0) || 1;
    var u = function () {                       // mulberry32
      a = (a + 0x6D2B79F5) >>> 0;
      var t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return (((t ^ (t >>> 14)) >>> 0) + 0.5) / 4294967296;
    };
    var spare = null;
    var r = {
      u: u,
      norm: function () {
        if (spare !== null) { var s = spare; spare = null; return s; }
        var u1 = u(), u2 = u(), rr = Math.sqrt(-2 * Math.log(u1));
        spare = rr * Math.sin(2 * PI * u2);
        return rr * Math.cos(2 * PI * u2);
      },
      exp: function () { return -Math.log(u()); },
      gamma: function (k) {                     // Marsaglia and Tsang
        if (k < 1) return r.gamma(k + 1) * Math.pow(u(), 1 / k);
        var d = k - 1 / 3, c = 1 / Math.sqrt(9 * d);
        for (;;) {
          var x = r.norm(), v = 1 + c * x;
          if (v <= 0) continue;
          v = v * v * v;
          var w = u();
          if (w < 1 - 0.0331 * x * x * x * x) return d * v;
          if (Math.log(w) < 0.5 * x * x + d * (1 - v + Math.log(v))) return d * v;
        }
      },
      poisson: function (l) {
        if (l <= 0) return 0;
        if (l > 30) {                           // sum of smaller Poissons
          var n = Math.ceil(l / 30), s2 = 0;
          for (var i = 0; i < n; i++) s2 += r.poisson(l / n);
          return s2;
        }
        var L = Math.exp(-l), k = 0, p = 1;
        do { k++; p *= u(); } while (p > L);
        return k - 1;
      },
      binom: function (n, p) { var k = 0; for (var i = 0; i < n; i++) if (u() < p) k++; return k; }
    };
    return r;
  };

  /* ------------------------------------------------------------------ */
  /* Small numerical tools                                               */
  /* ------------------------------------------------------------------ */
  function besselI(nu, x) {                     // modified Bessel function of the first kind, x >= 0
    if (x === 0) return nu === 0 ? 1 : 0;
    var half = x / 2, lt = nu * Math.log(half) - lgamma(nu + 1), s = 0, k = 0, term;
    var lx2 = 2 * Math.log(half);
    do {
      term = Math.exp(lt);
      s += term;
      k++;
      lt += lx2 - Math.log(k) - Math.log(k + nu);
    } while (k < 5000 && (term > s * 1e-17 || k < x));
    return s;
  }
  A.besselI = besselI;
  function phi2(x, y, mx, my, sx, sy, r) {
    var u = (x - mx) / sx, v = (y - my) / sy, q = 1 - r * r;
    return Math.exp(-(u * u - 2 * r * u * v + v * v) / (2 * q)) / (2 * PI * sx * sy * Math.sqrt(q));
  }
  function lfact(n) { return lgamma(n + 1); }
  function clamp01(v) { return Math.min(1 - 1e-12, Math.max(1e-12, v)); }

  /* ------------------------------------------------------------------ */
  /* Parameter helpers                                                   */
  /* ------------------------------------------------------------------ */
  function P(k, label, min, max, step, def, kind) {
    return { k: k, label: label, min: min, max: max, step: step, def: def, int: kind === 'int' };
  }
  A.defaults = function (d) { var p = {}; d.params.forEach(function (q) { p[q.k] = q.def; }); return p; };
  A.checkParams = function (d, p) {
    for (var i = 0; i < d.params.length; i++) {
      var q = d.params[i], v = p[q.k];
      if (typeof v !== 'number' || !isFinite(v)) return q.label + ' must be a number.';
      if (v < q.min || v > q.max) return q.label + ' must lie between ' + q.min + ' and ' + q.max + '.';
      if (q.int && Math.abs(v - Math.round(v)) > 1e-9) return q.label + ' must be a whole number.';
    }
    return d.check ? d.check(p) : null;
  };

  /* ------------------------------------------------------------------ */
  /* The distributions                                                   */
  /* ------------------------------------------------------------------ */
  var D = [];
  function add(d) { D.push(d); }

  /* Common parameter sets */
  var NORM = function () {
    return [P('m1', 'μ₁ (mean of X)', -5, 5, 0.1, 0), P('m2', 'μ₂ (mean of Y)', -5, 5, 0.1, 0),
      P('s1', 'σ₁ (SD of X)', 0.2, 4, 0.1, 1), P('s2', 'σ₂ (SD of Y)', 0.2, 4, 0.1, 1), P('r', 'ρ (correlation)', -0.95, 0.95, 0.05, 0.5)];
  };

  /* ---------------- A. Normal and elliptical ---------------- */
  add({ id: 'normal', group: 'elliptical', name: 'Bivariate normal', kind: 'c', params: NORM(),
    range: function (p) { return { x: [p.m1 - 3.5 * p.s1, p.m1 + 3.5 * p.s1], y: [p.m2 - 3.5 * p.s2, p.m2 + 3.5 * p.s2] }; },
    pdf: function (x, y, p) { return phi2(x, y, p.m1, p.m2, p.s1, p.s2, p.r); },
    mom: function (p) { return { mx: p.m1, my: p.m2, vx: p.s1 * p.s1, vy: p.s2 * p.s2, cov: p.r * p.s1 * p.s2 }; },
    regYX: function (x, p) { return p.m2 + p.r * p.s2 / p.s1 * (x - p.m1); },
    regXY: function (y, p) { return p.m1 + p.r * p.s1 / p.s2 * (y - p.m2); },
    sample: function (p, R) {
      var z1 = R.norm(), z2 = R.norm();
      return [p.m1 + p.s1 * z1, p.m2 + p.s2 * (p.r * z1 + Math.sqrt(1 - p.r * p.r) * z2)];
    },
    sampler: 'Cholesky: \\(X = \\mu_1 + \\sigma_1 Z_1,\\ Y = \\mu_2 + \\sigma_2(\\rho Z_1 + \\sqrt{1-\\rho^2}\\,Z_2)\\) with \\(Z_1, Z_2\\) independent \\(N(0,1)\\).',
    tex: 'f(x,y)=\\frac{1}{2\\pi\\sigma_1\\sigma_2\\sqrt{1-\\rho^2}}\\exp\\left\\{-\\frac{1}{2(1-\\rho^2)}\\left[u^2-2\\rho uv+v^2\\right]\\right\\},\\quad u=\\frac{x-\\mu_1}{\\sigma_1},\\ v=\\frac{y-\\mu_2}{\\sigma_2}',
    support: 'the whole plane',
    about: 'The joint law behind correlation and regression. The contours are ellipses centred at \\((\\mu_1, \\mu_2)\\); \\(\\rho\\) tilts and narrows them.',
    facts: ['Both marginals are normal: \\(X \\sim N(\\mu_1, \\sigma_1^2)\\), \\(Y \\sim N(\\mu_2, \\sigma_2^2)\\).',
      'Every conditional is normal: \\(Y \\mid X = x \\sim N\\big(\\mu_2 + \\rho\\frac{\\sigma_2}{\\sigma_1}(x - \\mu_1),\\ \\sigma_2^2(1-\\rho^2)\\big)\\), so the regression of \\(Y\\) on \\(X\\) is exactly a straight line and the conditional variance does not depend on \\(x\\).',
      'For this law alone among the common ones, \\(\\rho = 0\\) means \\(X\\) and \\(Y\\) are independent.',
      'Any linear combination \\(aX + bY\\) is normal.'],
    notice: ['Move \\(\\rho\\) towards \\(\\pm1\\): the ellipses close up on the line of regression.', 'With \\(\\rho = 0\\) and \\(\\sigma_1 = \\sigma_2\\) the contours are circles.'],
    history: 'Francis Galton found the elliptical contours in data on the heights of parents and children (1886); Karl Pearson worked out the correlation coefficient from this law.',
    learn: ['bvn', 'joint', 'mvn'] });

  function tDens(x, y, p, nu) {
    var u = (x - p.m1) / p.s1, v = (y - p.m2) / p.s2, q = 1 - p.r * p.r;
    var Q = (u * u - 2 * p.r * u * v + v * v) / q;
    return Math.exp(lgamma((nu + 2) / 2) - lgamma(nu / 2)) / (nu * PI * p.s1 * p.s2 * Math.sqrt(q)) * Math.pow(1 + Q / nu, -(nu + 2) / 2);
  }
  function tSample(p, R, nu) {
    var z1 = R.norm(), z2 = R.norm(), w = Math.sqrt(nu / (2 * R.gamma(nu / 2)));
    return [p.m1 + p.s1 * w * z1, p.m2 + p.s2 * w * (p.r * z1 + Math.sqrt(1 - p.r * p.r) * z2)];
  }
  add({ id: 'student-t', group: 'elliptical', heavy: true, name: 'Bivariate Student t', kind: 'c',
    params: NORM().concat([P('nu', 'ν (degrees of freedom)', 1, 30, 0.5, 4)]),
    range: function (p) { var k = p.nu < 3 ? 6 : 4.5; return { x: [p.m1 - k * p.s1, p.m1 + k * p.s1], y: [p.m2 - k * p.s2, p.m2 + k * p.s2] }; },
    pdf: function (x, y, p) { return tDens(x, y, p, p.nu); },
    mom: function (p) {
      if (p.nu <= 1) return { mx: NaN, my: NaN, vx: NaN, vy: NaN, cov: NaN, why: 'The means do not exist for ν ≤ 1.' };
      if (p.nu <= 2) return { mx: p.m1, my: p.m2, vx: NaN, vy: NaN, cov: NaN, why: 'The variances do not exist for ν ≤ 2.' };
      var f = p.nu / (p.nu - 2);
      return { mx: p.m1, my: p.m2, vx: f * p.s1 * p.s1, vy: f * p.s2 * p.s2, cov: f * p.r * p.s1 * p.s2 };
    },
    regYX: function (x, p) { return p.nu > 1 ? p.m2 + p.r * p.s2 / p.s1 * (x - p.m1) : NaN; },
    regXY: function (y, p) { return p.nu > 1 ? p.m1 + p.r * p.s1 / p.s2 * (y - p.m2) : NaN; },
    sample: function (p, R) { return tSample(p, R, p.nu); },
    sampler: 'A bivariate normal pair divided by \\(\\sqrt{W/\\nu}\\), with \\(W \\sim \\chi^2_\\nu\\) independent of it.',
    tex: 'f(x,y)=\\frac{\\Gamma\\left(\\frac{\\nu+2}{2}\\right)}{\\Gamma\\left(\\frac{\\nu}{2}\\right)\\nu\\pi\\sigma_1\\sigma_2\\sqrt{1-\\rho^2}}\\left[1+\\frac{u^2-2\\rho uv+v^2}{\\nu(1-\\rho^2)}\\right]^{-(\\nu+2)/2}',
    support: 'the whole plane',
    about: 'Elliptical like the normal, with heavier tails: a normal pair whose common scale is random. Small \\(\\nu\\) means more extreme values in both variables at once.',
    facts: ['Marginals are Student \\(t\\) with \\(\\nu\\) degrees of freedom (scaled by \\(\\sigma_i\\)).',
      'The covariance matrix is \\(\\frac{\\nu}{\\nu-2}\\Sigma\\) for \\(\\nu > 2\\); the correlation is still \\(\\rho\\).',
      'Even with \\(\\rho = 0\\), \\(X\\) and \\(Y\\) are not independent: a large \\(|X|\\) makes a large \\(|Y|\\) more likely.',
      'As \\(\\nu \\to \\infty\\) it becomes the bivariate normal; \\(\\nu = 1\\) is the bivariate Cauchy.'],
    notice: ['Set \\(\\rho = 0\\) and look at a slice far from the centre: it is wider than the central one, which independence would not allow.'],
    history: 'The multivariate t arose in Bayesian analysis of the normal model with unknown variance (Cornish, 1954; Dunnett and Sobel, 1954).',
    learn: ['joint', 'tdist'] });

  add({ id: 'cauchy', group: 'elliptical', heavy: true, name: 'Bivariate Cauchy', kind: 'c',
    params: [P('m1', 'location of X', -5, 5, 0.1, 0), P('m2', 'location of Y', -5, 5, 0.1, 0),
      P('s1', 'scale of X', 0.2, 4, 0.1, 1), P('s2', 'scale of Y', 0.2, 4, 0.1, 1), P('r', 'association ρ', -0.95, 0.95, 0.05, 0)],
    range: function (p) { return { x: [p.m1 - 6 * p.s1, p.m1 + 6 * p.s1], y: [p.m2 - 6 * p.s2, p.m2 + 6 * p.s2] }; },
    pdf: function (x, y, p) { return tDens(x, y, p, 1); },
    mom: function () { return { mx: NaN, my: NaN, vx: NaN, vy: NaN, cov: NaN, why: 'No moments exist: not even the means.' }; },
    sample: function (p, R) { return tSample(p, R, 1); },
    sampler: 'A bivariate normal pair divided by one \\(|N(0,1)|\\) variable (the \\(t\\) construction with \\(\\nu = 1\\)).',
    tex: 'f(x,y)=\\frac{1}{2\\pi\\sigma_1\\sigma_2\\sqrt{1-\\rho^2}}\\left[1+\\frac{u^2-2\\rho uv+v^2}{1-\\rho^2}\\right]^{-3/2}',
    support: 'the whole plane',
    about: 'The Student \\(t\\) with one degree of freedom. Its tails are so heavy that no mean, variance or correlation exists; \\(\\rho\\) only shapes the contours.',
    facts: ['Each marginal is a univariate Cauchy law.', 'The sample mean of \\(n\\) such pairs has the same Cauchy law as one pair: averaging does not help.',
      'With \\(\\rho = 0\\) the contours are circles, yet \\(X\\) and \\(Y\\) are dependent.'],
    notice: ['Simulate 1,000 points: a few lie far outside the drawn region, and the sample means wander from run to run.'],
    history: 'Named after Augustin-Louis Cauchy (1853), who used the univariate law as an example where the method of least squares fails.',
    learn: ['joint', 'cauchy'] });

  add({ id: 'ellipse', group: 'elliptical', name: 'Uniform on an ellipse', kind: 'c',
    params: [P('a', 'a (half-axis along X)', 0.5, 4, 0.1, 2), P('b', 'b (half-axis along Y)', 0.5, 4, 0.1, 1)],
    range: function (p) { return { x: [-p.a * 1.05, p.a * 1.05], y: [-p.b * 1.05, p.b * 1.05] }; },
    pdf: function (x, y, p) { return (x * x / (p.a * p.a) + y * y / (p.b * p.b) <= 1) ? 1 / (PI * p.a * p.b) : 0; },
    ybreaks: function (x, p) { var q = 1 - x * x / (p.a * p.a); return q > 0 ? [-p.b * Math.sqrt(q), p.b * Math.sqrt(q)] : []; },
    xbreaks: function (p) { return [-p.a, p.a]; },
    mom: function (p) { return { mx: 0, my: 0, vx: p.a * p.a / 4, vy: p.b * p.b / 4, cov: 0 }; },
    regYX: function () { return 0; }, regXY: function () { return 0; },
    sample: function (p, R) { var t = 2 * PI * R.u(), s = Math.sqrt(R.u()); return [p.a * s * Math.cos(t), p.b * s * Math.sin(t)]; },
    sampler: 'A uniform point in the unit disk, \\((\\sqrt{U}\\cos 2\\pi V, \\sqrt{U}\\sin 2\\pi V)\\), stretched by \\(a\\) and \\(b\\).',
    tex: 'f(x,y)=\\frac{1}{\\pi ab},\\quad \\frac{x^2}{a^2}+\\frac{y^2}{b^2}\\le 1',
    support: 'the ellipse \\(x^2/a^2 + y^2/b^2 \\le 1\\)',
    about: 'A flat plateau over an ellipse: every point inside is equally likely.',
    facts: ['\\(X\\) and \\(Y\\) are uncorrelated but not independent: given \\(X = x\\), \\(Y\\) is uniform on an interval whose length depends on \\(x\\).',
      'The marginal of \\(X\\) is the semicircle-type density \\(\\frac{2}{\\pi a^2}\\sqrt{a^2 - x^2}\\) (with \\(b\\) cancelling).',
      '\\(V(X) = a^2/4\\) and \\(V(Y) = b^2/4\\).'],
    notice: ['Use the conditionals panel: the conditional density of \\(Y\\) is flat, but its width shrinks as \\(x\\) moves to the edge.'],
    history: 'The textbook example that zero correlation does not imply independence.',
    learn: ['joint', 'indep'] });

  add({ id: 'mixture', group: 'elliptical', name: 'Mixture of two bivariate normals', kind: 'c',
    params: [P('w', 'w (weight of the first component)', 0.05, 0.95, 0.05, 0.5), P('dx', 'μₓ of the second component', -6, 6, 0.1, 3),
      P('dy', 'μᵧ of the second component', -6, 6, 0.1, 2), P('r1', 'ρ in the first component', -0.9, 0.9, 0.05, 0.5), P('r2', 'ρ in the second component', -0.9, 0.9, 0.05, -0.5)],
    range: function (p) { return { x: [Math.min(0, p.dx) - 3.5, Math.max(0, p.dx) + 3.5], y: [Math.min(0, p.dy) - 3.5, Math.max(0, p.dy) + 3.5] }; },
    pdf: function (x, y, p) { return p.w * phi2(x, y, 0, 0, 1, 1, p.r1) + (1 - p.w) * phi2(x, y, p.dx, p.dy, 1, 1, p.r2); },
    mom: function (p) {
      var w = p.w, q = 1 - w, mx = q * p.dx, my = q * p.dy;
      return { mx: mx, my: my, vx: 1 + w * q * p.dx * p.dx, vy: 1 + w * q * p.dy * p.dy, cov: w * p.r1 + q * p.r2 + w * q * p.dx * p.dy };
    },
    sample: function (p, R) {
      var z1 = R.norm(), z2 = R.norm();
      if (R.u() < p.w) return [z1, p.r1 * z1 + Math.sqrt(1 - p.r1 * p.r1) * z2];
      return [p.dx + z1, p.dy + p.r2 * z1 + Math.sqrt(1 - p.r2 * p.r2) * z2];
    },
    sampler: 'Choose the first component with probability \\(w\\), otherwise the second, then draw from that bivariate normal.',
    tex: 'f(x,y)=w\\,\\phi_2(x,y;\\mathbf 0,\\rho_1)+(1-w)\\,\\phi_2(x,y;\\boldsymbol\\mu,\\rho_2)',
    support: 'the whole plane',
    about: 'Two populations pooled together, each bivariate normal with unit variances: the first centred at the origin, the second at \\((\\mu_x, \\mu_y)\\).',
    facts: ['The mean is the weighted mean of the component means.',
      'The covariance is \\(w\\rho_1 + (1-w)\\rho_2 + w(1-w)\\mu_x\\mu_y\\): the separation of the centres adds to it.',
      'The regression of \\(Y\\) on \\(X\\) is no longer a straight line.'],
    notice: ['Give the components opposite correlations: the pooled data can show a correlation of the wrong sign, a form of Simpson\u2019s paradox.'],
    history: 'Pearson (1894) fitted a mixture of two normals to crab measurements; mixtures now underlie cluster analysis.',
    learn: ['joint', 'mvn'] });

  /* ---------------- B. Skewed and transformed ---------------- */
  add({ id: 'lognormal', group: 'skewed', heavy: true, name: 'Bivariate lognormal', kind: 'c',
    params: [P('m1', 'μ₁ (mean of log X)', -1, 1.5, 0.05, 0), P('m2', 'μ₂ (mean of log Y)', -1, 1.5, 0.05, 0),
      P('s1', 'σ₁ (SD of log X)', 0.15, 1, 0.05, 0.5), P('s2', 'σ₂ (SD of log Y)', 0.15, 1, 0.05, 0.5), P('r', 'ρ (correlation of the logs)', -0.95, 0.95, 0.05, 0.5)],
    range: function (p) { return { x: [0, Math.exp(p.m1 + 2.6 * p.s1)], y: [0, Math.exp(p.m2 + 2.6 * p.s2)] }; },
    pdf: function (x, y, p) { return (x <= 0 || y <= 0) ? 0 : phi2(Math.log(x), Math.log(y), p.m1, p.m2, p.s1, p.s2, p.r) / (x * y); },
    mom: function (p) {
      var ex = Math.exp(p.m1 + p.s1 * p.s1 / 2), ey = Math.exp(p.m2 + p.s2 * p.s2 / 2);
      return { mx: ex, my: ey, vx: ex * ex * (Math.exp(p.s1 * p.s1) - 1), vy: ey * ey * (Math.exp(p.s2 * p.s2) - 1), cov: ex * ey * (Math.exp(p.r * p.s1 * p.s2) - 1) };
    },
    sample: function (p, R) { var z1 = R.norm(), z2 = R.norm(); return [Math.exp(p.m1 + p.s1 * z1), Math.exp(p.m2 + p.s2 * (p.r * z1 + Math.sqrt(1 - p.r * p.r) * z2))]; },
    sampler: 'Exponentiate a bivariate normal pair: \\(X = e^{U}, Y = e^{V}\\).',
    tex: 'f(x,y)=\\frac{1}{xy}\\,\\phi_2(\\ln x,\\ln y;\\mu_1,\\mu_2,\\sigma_1,\\sigma_2,\\rho),\\quad x,y>0',
    support: '\\(x > 0,\\ y > 0\\)',
    about: '\\((\\ln X, \\ln Y)\\) is bivariate normal. Skewed to the right in both variables, as incomes and sizes often are.',
    facts: ['Marginals are lognormal.', '\\(\\text{Cov}(X,Y) = E(X)E(Y)\\left(e^{\\rho\\sigma_1\\sigma_2} - 1\\right)\\).',
      'The correlation of \\(X\\) and \\(Y\\) is smaller in size than \\(\\rho\\) and cannot reach \\(-1\\).'],
    notice: ['Compare \\(\\rho\\) with the correlation in the summary table: they differ, because correlation is not kept by the exponential transformation.'],
    history: 'Aitchison and Brown (1957) gave the standard account; the univariate law goes back to Galton and McAlister (1879).',
    learn: ['joint', 'lognormal', 'transform'] });

  add({ id: 'skew-normal', group: 'skewed', name: 'Bivariate skew-normal (Azzalini)', kind: 'c',
    params: [P('r', 'ρ (correlation parameter)', -0.9, 0.9, 0.05, 0.3), P('a1', 'α₁ (skewness in X)', -6, 6, 0.25, 3), P('a2', 'α₂ (skewness in Y)', -6, 6, 0.25, 1)],
    range: function () { return { x: [-3.5, 3.5], y: [-3.5, 3.5] }; },
    pdf: function (x, y, p) { return 2 * phi2(x, y, 0, 0, 1, 1, p.r) * S.normCdf(p.a1 * x + p.a2 * y); },
    mom: function (p) {
      var oa1 = p.a1 + p.r * p.a2, oa2 = p.r * p.a1 + p.a2, den = Math.sqrt(1 + p.a1 * oa1 + p.a2 * oa2);
      var d1 = oa1 / den, d2 = oa2 / den, c = Math.sqrt(2 / PI);
      return { mx: c * d1, my: c * d2, vx: 1 - 2 / PI * d1 * d1, vy: 1 - 2 / PI * d2 * d2, cov: p.r - 2 / PI * d1 * d2 };
    },
    sample: function (p, R) {
      var m = A.byId('skew-normal').mom(p), c = Math.sqrt(PI / 2), d1 = m.mx * c, d2 = m.my * c;
      // W ~ N(0, Ω - δδᵀ), X = δ|Z0| + W
      var s11 = 1 - d1 * d1, s22 = 1 - d2 * d2, s12 = p.r - d1 * d2, l11 = Math.sqrt(s11), l21 = s12 / l11, l22 = Math.sqrt(Math.max(0, s22 - l21 * l21));
      var z0 = Math.abs(R.norm()), z1 = R.norm(), z2 = R.norm();
      return [d1 * z0 + l11 * z1, d2 * z0 + l21 * z1 + l22 * z2];
    },
    sampler: '\\(\\mathbf X = \\boldsymbol\\delta|Z_0| + \\mathbf W\\), with \\(Z_0 \\sim N(0,1)\\) and \\(\\mathbf W \\sim N(\\mathbf 0, \\Omega - \\boldsymbol\\delta\\boldsymbol\\delta^\\top)\\) independent.',
    tex: 'f(x,y)=2\\,\\phi_2(x,y;\\rho)\\,\\Phi(\\alpha_1x+\\alpha_2y)',
    support: 'the whole plane',
    about: 'A bivariate normal density tilted by the factor \\(2\\Phi(\\alpha_1 x + \\alpha_2 y)\\), which pushes probability towards one side.',
    facts: ['With \\(\\alpha_1 = \\alpha_2 = 0\\) it is the standard bivariate normal.', 'Each marginal is a univariate skew-normal.',
      'With \\(\\boldsymbol\\delta = \\Omega\\boldsymbol\\alpha/\\sqrt{1 + \\boldsymbol\\alpha^\\top\\Omega\\boldsymbol\\alpha}\\): \\(E(\\mathbf X) = \\sqrt{2/\\pi}\\,\\boldsymbol\\delta\\) and \\(V(\\mathbf X) = \\Omega - \\frac{2}{\\pi}\\boldsymbol\\delta\\boldsymbol\\delta^\\top\\).'],
    notice: ['Large \\(|\\alpha|\\) gives a surface with a steep wall on one side and a long slope on the other.'],
    history: 'Azzalini and Dalla Valle (1996), extending Azzalini\u2019s univariate skew-normal (1985).',
    learn: ['joint', 'bvn'] });

  /* ---------------- C. Exponential and lifetime ---------------- */
  add({ id: 'gumbel-exp', group: 'lifetime', name: 'Gumbel bivariate exponential (Type I)', kind: 'c',
    params: [P('t', 'θ (dependence, 0 to 1)', 0, 1, 0.05, 0.5)],
    range: function () { return { x: [0, 5], y: [0, 5] }; },
    pdf: function (x, y, p) { return (x < 0 || y < 0) ? 0 : ((1 + p.t * x) * (1 + p.t * y) - p.t) * Math.exp(-x - y - p.t * x * y); },
    sample: function (p, R) {     // X ~ exp(1); given X = x, Y mixes exp(c) and gamma(2, c), c = 1 + θx
      var x = R.exp(), c = 1 + p.t * x;
      return [x, (R.u() < p.t / c ? R.exp() + R.exp() : R.exp()) / c];
    },
    sampler: '\\(X \\sim\\) exponential(1); given \\(X = x\\), with \\(c = 1 + \\theta x\\), \\(Y\\) is exponential with rate \\(c\\) with probability \\(1 - \\theta/c\\), otherwise gamma with shape 2 and rate \\(c\\).',
    tex: 'f(x,y)=\\left[(1+\\theta x)(1+\\theta y)-\\theta\\right]e^{-x-y-\\theta xy},\\quad x,y>0',
    support: '\\(x > 0,\\ y > 0\\)',
    about: 'Both lifetimes are exponential with mean 1, joined by a negative dependence: \\(P(X > x, Y > y) = e^{-x-y-\\theta xy}\\).',
    facts: ['Marginals are exponential with mean 1.', '\\(\\theta = 0\\) gives independence.',
      'The correlation lies between about \\(-0.404\\) (at \\(\\theta = 1\\)) and 0: only negative dependence is possible.',
      '\\(E(Y \\mid X = x) = \\frac{1 + \\theta + \\theta x}{(1 + \\theta x)^2}\\), which falls as \\(x\\) grows.'],
    notice: ['Move \\(\\theta\\) to 1 and watch the regression curve bend down.'],
    history: 'E. J. Gumbel (1960), one of several bivariate exponentials he proposed.',
    learn: ['joint', 'expo'] });
  D[D.length - 1].regYX = function (x, p) { return (1 + p.t + p.t * x) / Math.pow(1 + p.t * x, 2); };
  D[D.length - 1].mom = function (p) {      // E(XY) = integral of the joint survival function = integral of e^{-x}/(1+θx)
    var s = integrate1(function (x) { return Math.exp(-x) / (1 + p.t * x); }, 0, 60, [1, 3, 10, 30], 16);
    return { mx: 1, my: 1, vx: 1, vy: 1, cov: s - 1 };
  };

  add({ id: 'marshall-olkin', group: 'lifetime', name: 'Marshall–Olkin bivariate exponential', kind: 'c',
    params: [P('l1', 'λ₁ (shock to X only)', 0.2, 3, 0.1, 1), P('l2', 'λ₂ (shock to Y only)', 0.2, 3, 0.1, 1), P('l12', 'λ₁₂ (common shock)', 0, 3, 0.1, 0.5)],
    range: function (p) { var m = Math.min(p.l1 + p.l12, p.l2 + p.l12); return { x: [0, 4 / m], y: [0, 4 / m] }; },
    pdf: function (x, y, p) {
      if (x < 0 || y < 0) return 0;
      if (x > y) return p.l2 * (p.l1 + p.l12) * Math.exp(-(p.l1 + p.l12) * x - p.l2 * y);
      if (y > x) return p.l1 * (p.l2 + p.l12) * Math.exp(-p.l1 * x - (p.l2 + p.l12) * y);
      return 0.5 * (p.l2 * (p.l1 + p.l12) + p.l1 * (p.l2 + p.l12)) * Math.exp(-(p.l1 + p.l2 + p.l12) * x);   // on x = y: mean of the two sides
    },
    ybreaks: function (x) { return [x]; },
    singular: function (p) { var L = p.l1 + p.l2 + p.l12; return { mass: p.l12 / L, line: 'x = y', density: function (t) { return p.l12 * Math.exp(-L * t); } }; },
    mom: function (p) {
      var a = p.l1 + p.l12, b = p.l2 + p.l12, L = p.l1 + p.l2 + p.l12;
      return { mx: 1 / a, my: 1 / b, vx: 1 / (a * a), vy: 1 / (b * b), cov: (p.l12 / L) / (a * b) };
    },
    sample: function (p, R) {
      var e1 = R.exp() / p.l1, e2 = R.exp() / p.l2, e3 = p.l12 > 0 ? R.exp() / p.l12 : Infinity;
      return [Math.min(e1, e3), Math.min(e2, e3)];
    },
    sampler: 'Three independent exponential shocks \\(E_1, E_2, E_{12}\\): \\(X = \\min(E_1, E_{12})\\), \\(Y = \\min(E_2, E_{12})\\).',
    tex: 'P(X>x,\\,Y>y)=\\exp\\{-\\lambda_1x-\\lambda_2y-\\lambda_{12}\\max(x,y)\\}',
    support: '\\(x > 0,\\ y > 0\\), with a line of probability on \\(x = y\\)',
    about: 'Two components fail from their own shocks or from a common shock that kills both at once. The common shock puts probability \\(\\lambda_{12}/\\lambda\\) on the line \\(x = y\\) (with \\(\\lambda = \\lambda_1 + \\lambda_2 + \\lambda_{12}\\)); the surface shows the rest.',
    facts: ['Marginals are exponential with rates \\(\\lambda_1 + \\lambda_{12}\\) and \\(\\lambda_2 + \\lambda_{12}\\).',
      'It keeps the lack-of-memory property in two dimensions: \\(P(X > s + x, Y > s + y \\mid X > s, Y > s) = P(X > x, Y > y)\\).',
      '\\(\\text{Corr}(X, Y) = \\lambda_{12}/\\lambda\\).', 'It has no density on the line \\(x = y\\): it is not absolutely continuous.'],
    notice: ['The volume under the surface is \\(1 - \\lambda_{12}/\\lambda\\), shown under the summary; the missing part sits on the diagonal.'],
    history: 'Marshall and Olkin (1967), from a model of shocks to a two-component system.',
    learn: ['joint', 'expo'] });

  add({ id: 'freund', group: 'lifetime', name: 'Freund bivariate exponential', kind: 'c',
    params: [P('a1', 'α₁ (rate of X while both work)', 0.2, 3, 0.1, 1), P('a2', 'α₂ (rate of Y while both work)', 0.2, 3, 0.1, 1),
      P('b1', 'β₁ (rate of X after Y fails)', 0.2, 4, 0.1, 2), P('b2', 'β₂ (rate of Y after X fails)', 0.2, 4, 0.1, 2)],
    range: function (p) { var m = Math.min(p.a1, p.a2, p.b1, p.b2); return { x: [0, 4.5 / Math.max(0.5, m)], y: [0, 4.5 / Math.max(0.5, m)] }; },
    pdf: function (x, y, p) {
      if (x < 0 || y < 0) return 0;
      var g = p.a1 + p.a2;
      if (x < y) return p.a1 * p.b2 * Math.exp(-p.b2 * y - (g - p.b2) * x);
      if (y < x) return p.a2 * p.b1 * Math.exp(-p.b1 * x - (g - p.b1) * y);
      return 0.5 * (p.a1 * p.b2 + p.a2 * p.b1) * Math.exp(-g * x);     // on x = y: mean of the two sides
    },
    ybreaks: function (x) { return [x]; },
    mom: function (p) {          // T = min ~ exp(g); the survivor then runs an extra exponential time
      var g = p.a1 + p.a2, q1 = p.a1 / g, q2 = p.a2 / g;
      var mx = 1 / g + q2 / p.b1, my = 1 / g + q1 / p.b2;
      var xx = 2 / (g * g) + 2 * q2 / (g * p.b1) + 2 * q2 / (p.b1 * p.b1), yy = 2 / (g * g) + 2 * q1 / (g * p.b2) + 2 * q1 / (p.b2 * p.b2);
      var xy = 2 / (g * g) + (q1 / p.b2 + q2 / p.b1) / g;
      return { mx: mx, my: my, vx: xx - mx * mx, vy: yy - my * my, cov: xy - mx * my };
    },
    sample: function (p, R) {
      var t1 = R.exp() / p.a1, t2 = R.exp() / p.a2;
      return t1 < t2 ? [t1, t1 + R.exp() / p.b2] : [t2 + R.exp() / p.b1, t2];
    },
    sampler: 'Both components run with rates \\(\\alpha_1, \\alpha_2\\); when one fails the survivor switches to rate \\(\\beta\\) and runs an exponential time more.',
    tex: 'f(x,y)=\\begin{cases}\\alpha_1\\beta_2\\,e^{-\\beta_2y-(\\alpha_1+\\alpha_2-\\beta_2)x}, & 0<x<y\\\\ \\alpha_2\\beta_1\\,e^{-\\beta_1x-(\\alpha_1+\\alpha_2-\\beta_1)y}, & 0<y<x\\end{cases}',
    support: '\\(x > 0,\\ y > 0\\)',
    about: 'A two-component system in which the failure of one component changes the load on the other: the survivor\u2019s failure rate jumps from \\(\\alpha\\) to \\(\\beta\\).',
    facts: ['With \\(\\beta_1 = \\alpha_1\\) and \\(\\beta_2 = \\alpha_2\\) the lifetimes are independent exponentials.',
      '\\(\\beta > \\alpha\\) (more load after a failure) gives positive correlation; \\(\\beta < \\alpha\\) negative.',
      'The marginals are mixtures of exponentials, not exponential.'],
    notice: ['The surface has a ridge along \\(x = y\\): the density jumps there, because the rule changes when one component fails.'],
    history: 'J. E. Freund (1961), for two-component systems that share a load.',
    learn: ['joint', 'expo'] });

  add({ id: 'block-basu', group: 'lifetime', name: 'Block–Basu bivariate exponential', kind: 'c',
    params: [P('l1', 'λ₁', 0.2, 3, 0.1, 1), P('l2', 'λ₂', 0.2, 3, 0.1, 1), P('l12', 'λ₁₂', 0, 3, 0.1, 0.5)],
    range: function (p) { var m = Math.min(p.l1, p.l2) + p.l12; return { x: [0, 4.5 / m], y: [0, 4.5 / m] }; },
    pdf: function (x, y, p) {
      if (x < 0 || y < 0) return 0;
      var L = p.l1 + p.l2 + p.l12, s = p.l1 + p.l2;
      if (x < y) return p.l1 * L * (p.l2 + p.l12) / s * Math.exp(-p.l1 * x - (p.l2 + p.l12) * y);
      if (y < x) return p.l2 * L * (p.l1 + p.l12) / s * Math.exp(-(p.l1 + p.l12) * x - p.l2 * y);
      return 0.5 * L * (p.l1 * (p.l2 + p.l12) + p.l2 * (p.l1 + p.l12)) / s * Math.exp(-L * x);   // on x = y: mean of the two sides
    },
    ybreaks: function (x) { return [x]; },
    mom: function (p) {          // Marshall–Olkin moments with the diagonal part (X = Y ~ exp(λ)) taken out
      var a = p.l1 + p.l12, b = p.l2 + p.l12, L = p.l1 + p.l2 + p.l12, w = p.l12 / L, q = 1 - w;
      var mx = (1 / a - w / L) / q, my = (1 / b - w / L) / q;
      var xx = (2 / (a * a) - 2 * w / (L * L)) / q, yy = (2 / (b * b) - 2 * w / (L * L)) / q;
      var xy = ((w + 1) / (a * b) - 2 * w / (L * L)) / q;
      return { mx: mx, my: my, vx: xx - mx * mx, vy: yy - my * my, cov: xy - mx * my };
    },
    sample: function (p, R) {      // the Marshall–Olkin pair, kept only when X differs from Y
      for (;;) {
        var e1 = R.exp() / p.l1, e2 = R.exp() / p.l2, e3 = p.l12 > 0 ? R.exp() / p.l12 : Infinity;
        var x = Math.min(e1, e3), y = Math.min(e2, e3);
        if (x !== y) return [x, y];
      }
    },
    sampler: 'Draw the Marshall–Olkin pair and keep it only when \\(X \\ne Y\\): this is exactly the absolutely continuous part, renormalised.',
    tex: 'f(x,y)=\\frac{\\lambda\\lambda_1(\\lambda_2+\\lambda_{12})}{\\lambda_1+\\lambda_2}e^{-\\lambda_1x-(\\lambda_2+\\lambda_{12})y}\\ (x<y),\\quad \\frac{\\lambda\\lambda_2(\\lambda_1+\\lambda_{12})}{\\lambda_1+\\lambda_2}e^{-(\\lambda_1+\\lambda_{12})x-\\lambda_2y}\\ (y<x)',
    support: '\\(x > 0,\\ y > 0\\)',
    about: 'The Marshall–Olkin law with its singular part removed and the rest scaled up to total probability 1, so it has an ordinary density everywhere.',
    facts: ['\\(\\lambda = \\lambda_1 + \\lambda_2 + \\lambda_{12}\\).', '\\(\\min(X, Y)\\) is exponential with rate \\(\\lambda\\).',
      'The marginals are not exponential (they are mixtures).'],
    notice: ['Compare with the Marshall–Olkin page at the same parameters: the surfaces have the same shape, scaled by \\(\\lambda/(\\lambda_1+\\lambda_2)\\).'],
    history: 'Block and Basu (1974).',
    learn: ['joint', 'expo'] });

  /* ---------------- D. Gamma family ---------------- */
  add({ id: 'mckay', group: 'gamma', name: 'McKay bivariate gamma', kind: 'c',
    params: [P('p', 'p (shape of X)', 1, 6, 0.1, 2), P('q', 'q (shape of Y − X)', 1, 6, 0.1, 2), P('a', 'a (rate)', 0.3, 3, 0.1, 1)],
    range: function (p) { return { x: [0, (p.p + 4 * Math.sqrt(p.p)) / p.a], y: [0, (p.p + p.q + 4 * Math.sqrt(p.p + p.q)) / p.a] }; },
    pdf: function (x, y, p) {
      if (x <= 0 || y < x) return 0;
      var e = (p.p + p.q) * Math.log(p.a) - lgamma(p.p) - lgamma(p.q) + (p.p - 1) * Math.log(x) - p.a * y;
      if (y === x) return p.q === 1 ? 0.5 * Math.exp(e) : 0;     // on the edge y = x: half the inside value when q = 1, else 0
      return Math.exp((p.p + p.q) * Math.log(p.a) - lgamma(p.p) - lgamma(p.q) + (p.p - 1) * Math.log(x) + (p.q - 1) * Math.log(y - x) - p.a * y);
    },
    mom: function (p) { return { mx: p.p / p.a, my: (p.p + p.q) / p.a, vx: p.p / (p.a * p.a), vy: (p.p + p.q) / (p.a * p.a), cov: p.p / (p.a * p.a) }; },
    regYX: function (x, p) { return x + p.q / p.a; },
    ybreaks: function (x) { return [x]; },
    sample: function (p, R) { var x = R.gamma(p.p) / p.a; return [x, x + R.gamma(p.q) / p.a]; },
    sampler: '\\(X \\sim \\text{Gamma}(p, a)\\) and \\(Y = X + W\\), with \\(W \\sim \\text{Gamma}(q, a)\\) independent of \\(X\\).',
    tex: 'f(x,y)=\\frac{a^{p+q}}{\\Gamma(p)\\Gamma(q)}x^{p-1}(y-x)^{q-1}e^{-ay},\\quad 0<x<y',
    support: '\\(0 < x < y\\)',
    about: 'A running total: \\(X\\) is the amount up to one time, \\(Y\\) the amount up to a later time. The surface lives above the line \\(y = x\\).',
    facts: ['\\(X \\sim \\text{Gamma}(p, a)\\) and \\(Y \\sim \\text{Gamma}(p + q, a)\\).', '\\(Y - X\\) is independent of \\(X\\).',
      '\\(\\text{Corr}(X, Y) = \\sqrt{p/(p+q)}\\), always positive.', '\\(E(Y \\mid X = x) = x + q/a\\): a straight line of slope 1.'],
    notice: ['The regression line of \\(Y\\) on \\(X\\) runs parallel to the edge \\(y = x\\).'],
    history: 'A. T. McKay (1934).',
    learn: ['joint', 'gammad'] });

  function kibbleDens(x, y, al, rho, sc) {
    if (x <= 0 || y <= 0) return 0;
    x /= sc; y /= sc;
    if (rho === 0) return Math.exp((al - 1) * Math.log(x * y) - x - y - 2 * lgamma(al)) / (sc * sc);
    var z = 2 * Math.sqrt(rho * x * y) / (1 - rho);
    var lb = Math.log(besselI(al - 1, z));
    return Math.exp(((al - 1) / 2) * Math.log(x * y / rho) - (x + y) / (1 - rho) - lgamma(al) - Math.log(1 - rho) + lb) / (sc * sc);
  }
  add({ id: 'kibble', group: 'gamma', name: 'Kibble bivariate gamma (Wicksell–Kibble)', kind: 'c',
    params: [P('al', 'α (common shape)', 1, 6, 0.1, 2), P('rho', 'ρ (correlation)', 0, 0.9, 0.05, 0.5)],
    range: function (p) { var m = p.al + 4.5 * Math.sqrt(p.al); return { x: [0, m], y: [0, m] }; },
    pdf: function (x, y, p) { return kibbleDens(x, y, p.al, p.rho, 1); },
    mom: function (p) { return { mx: p.al, my: p.al, vx: p.al, vy: p.al, cov: p.rho * p.al }; },
    regYX: function (x, p) { return p.al * (1 - p.rho) + p.rho * x; },
    regXY: function (y, p) { return p.al * (1 - p.rho) + p.rho * y; },
    sample: function (p, R) {     // N is negative binomial; given N, X and Y are independent gamma(α + N) × (1 − ρ)
      var N = p.rho > 0 ? R.poisson(R.gamma(p.al) * p.rho / (1 - p.rho)) : 0;
      return [R.gamma(p.al + N) * (1 - p.rho), R.gamma(p.al + N) * (1 - p.rho)];
    },
    sampler: 'Draw \\(N\\) from the negative binomial law \\(P(N = k) = \\binom{\\alpha + k - 1}{k}\\rho^k(1-\\rho)^\\alpha\\) (a Poisson count with a gamma mean); then \\(X\\) and \\(Y\\) are independent, each \\((1-\\rho)\\times\\text{Gamma}(\\alpha + N)\\).',
    tex: 'f(x,y)=\\frac{(xy/\\rho)^{(\\alpha-1)/2}}{\\Gamma(\\alpha)(1-\\rho)}\\exp\\left(-\\frac{x+y}{1-\\rho}\\right)I_{\\alpha-1}\\!\\left(\\frac{2\\sqrt{\\rho xy}}{1-\\rho}\\right)',
    support: '\\(x > 0,\\ y > 0\\); \\(I_\\nu\\) is the modified Bessel function',
    about: 'Both marginals are \\(\\text{Gamma}(\\alpha, 1)\\) and the correlation is exactly \\(\\rho\\). It arises for sums of squares of correlated normal variables.',
    facts: ['Marginals: \\(\\text{Gamma}(\\alpha, 1)\\).', '\\(\\text{Corr}(X, Y) = \\rho\\), between 0 and 1.',
      'The regression is linear: \\(E(Y \\mid X = x) = \\alpha(1 - \\rho) + \\rho x\\).', '\\(\\rho = 0\\) gives independent gamma variables.'],
    notice: ['Raise \\(\\rho\\): the surface folds along the diagonal, like the bivariate normal does.'],
    history: 'Wicksell (1933) and Kibble (1941).',
    learn: ['joint', 'gammad'] });

  add({ id: 'chi-square', group: 'gamma', name: 'Bivariate chi-square', kind: 'c',
    params: [P('nu', 'ν (degrees of freedom)', 2, 12, 1, 4, 'int'), P('rho', 'ρ (correlation)', 0, 0.9, 0.05, 0.5)],
    range: function (p) { var m = p.nu + 4.5 * Math.sqrt(2 * p.nu); return { x: [0, m], y: [0, m] }; },
    pdf: function (x, y, p) { return kibbleDens(x, y, p.nu / 2, p.rho, 2); },
    mom: function (p) { return { mx: p.nu, my: p.nu, vx: 2 * p.nu, vy: 2 * p.nu, cov: 2 * p.nu * p.rho }; },
    regYX: function (x, p) { return p.nu * (1 - p.rho) + p.rho * x; },
    sample: function (p, R) {
      var x = 0, y = 0, c = Math.sqrt(p.rho);       // sums of squares of normal pairs with correlation √ρ
      for (var i = 0; i < p.nu; i++) {
        var z1 = R.norm(), z2 = R.norm(), u = z1, v = c * z1 + Math.sqrt(1 - p.rho) * z2;
        x += u * u; y += v * v;
      }
      return [x, y];
    },
    sampler: '\\(X = \\sum_{i=1}^{\\nu} U_i^2\\), \\(Y = \\sum V_i^2\\), with \\((U_i, V_i)\\) independent standard normal pairs of correlation \\(\\sqrt\\rho\\).',
    tex: 'f(x,y)=\\frac{1}{4}\\,g\\!\\left(\\frac x2,\\frac y2\\right),\\quad g=\\text{Kibble density with }\\alpha=\\nu/2',
    support: '\\(x > 0,\\ y > 0\\)',
    about: 'The joint law of two chi-square variables built from the same \\(\\nu\\) correlated normal pairs, as for two sums of squares in the same experiment.',
    facts: ['Each marginal is \\(\\chi^2_\\nu\\).', '\\(\\text{Corr}(X, Y) = \\rho\\), the square of the correlation of the normal pairs.',
      'It is Kibble\u2019s gamma with \\(\\alpha = \\nu/2\\) and scale 2.'],
    notice: ['Each slice parallel to an axis is a scaled noncentral-type curve, but every marginal stays exactly \\(\\chi^2_\\nu\\).'],
    history: 'Krishnaiah, Hagis and Steinberg (1963) and Jensen (1970), for simultaneous tests.',
    learn: ['joint', 'chisq'] });

  add({ id: 'cheriyan', group: 'gamma', name: 'Cheriyan–Ramabhadran bivariate gamma', kind: 'c',
    params: [P('t0', 'θ₀ (shape of the shared part)', 0.5, 4, 0.1, 1), P('t1', 'θ₁', 1, 5, 0.1, 2), P('t2', 'θ₂', 1, 5, 0.1, 2)],
    range: function (p) { var a = p.t0 + p.t1, b = p.t0 + p.t2; return { x: [0, a + 4.5 * Math.sqrt(a)], y: [0, b + 4.5 * Math.sqrt(b)] }; },
    pdf: function (x, y, p) {
      if (x <= 0 || y <= 0) return 0;
      // tanh-sinh quadrature over 0 < u < min(x, y): it copes with the power-law ends u^(θ0 - 1) and (x - u)^(θ1 - 1)
      var m = Math.min(x, y), c = -lgamma(p.t0) - lgamma(p.t1) - lgamma(p.t2), h = 1 / 9, s = 0;
      for (var k = -30; k <= 30; k++) {
        var t = k * h, sh = 0.5 * PI * Math.sinh(t), ch = Math.cosh(sh);
        var u = m / (1 + Math.exp(-2 * sh)), d = m / (1 + Math.exp(2 * sh));   // u and m - u, each computed directly
        if (u <= 0 || d <= 0) continue;
        var w = m * 0.25 * PI * Math.cosh(t) / (ch * ch);
        s += w * Math.exp(c + (p.t0 - 1) * Math.log(u) + (p.t1 - 1) * Math.log(x - m + d) + (p.t2 - 1) * Math.log(y - m + d) - (x + y - u));
      }
      return s * h;
    },
    ybreaks: function (x) { return [x]; },
    mom: function (p) { return { mx: p.t0 + p.t1, my: p.t0 + p.t2, vx: p.t0 + p.t1, vy: p.t0 + p.t2, cov: p.t0 }; },
    sample: function (p, R) { var u0 = R.gamma(p.t0); return [u0 + R.gamma(p.t1), u0 + R.gamma(p.t2)]; },
    sampler: 'Trivariate reduction: \\(X = U_0 + U_1\\), \\(Y = U_0 + U_2\\) with independent \\(U_i \\sim \\text{Gamma}(\\theta_i, 1)\\).',
    tex: 'f(x,y)=\\int_0^{\\min(x,y)} g_{\\theta_0}(u)\\,g_{\\theta_1}(x-u)\\,g_{\\theta_2}(y-u)\\,du,\\quad g_\\theta=\\text{Gamma}(\\theta,1)\\text{ density}',
    support: '\\(x > 0,\\ y > 0\\)',
    about: 'Two totals that share a common component \\(U_0\\). The density has no closed form; it is computed here by numerical integration.',
    facts: ['\\(X \\sim \\text{Gamma}(\\theta_0 + \\theta_1, 1)\\), \\(Y \\sim \\text{Gamma}(\\theta_0 + \\theta_2, 1)\\).',
      '\\(\\text{Cov}(X, Y) = \\theta_0\\), the variance of the shared part.', 'Only positive correlation is possible.'],
    notice: ['Increase \\(\\theta_0\\) with the others fixed: the correlation \\(\\theta_0/\\sqrt{(\\theta_0+\\theta_1)(\\theta_0+\\theta_2)}\\) rises.'],
    history: 'Cheriyan (1941) and Ramabhadran (1951); the "trivariate reduction" idea is general.',
    learn: ['joint', 'gammad'] });

  /* ---------------- E. Pareto, beta and bounded ---------------- */
  add({ id: 'mardia-pareto', group: 'bounded', heavy: true, name: 'Mardia bivariate Pareto (Type I)', kind: 'c',
    params: [P('a', 'a (tail index)', 1.5, 8, 0.1, 3), P('t1', 'θ₁ (lower bound of X)', 0.5, 3, 0.1, 1), P('t2', 'θ₂ (lower bound of Y)', 0.5, 3, 0.1, 1)],
    range: function (p) { var k = Math.pow(0.02, -1 / p.a); return { x: [p.t1, p.t1 * k], y: [p.t2, p.t2 * k] }; },
    pdf: function (x, y, p) {
      if (x < p.t1 || y < p.t2) return 0;
      return p.a * (p.a + 1) / (p.t1 * p.t2) * Math.pow(x / p.t1 + y / p.t2 - 1, -(p.a + 2));
    },
    mom: function (p) {
      if (p.a <= 1) return { mx: NaN, my: NaN, vx: NaN, vy: NaN, cov: NaN, why: 'The means do not exist for a ≤ 1.' };
      var mx = p.a * p.t1 / (p.a - 1), my = p.a * p.t2 / (p.a - 1);
      if (p.a <= 2) return { mx: mx, my: my, vx: NaN, vy: NaN, cov: NaN, why: 'The variances do not exist for a ≤ 2.' };
      var vx = p.a * p.t1 * p.t1 / ((p.a - 1) * (p.a - 1) * (p.a - 2)), vy = p.a * p.t2 * p.t2 / ((p.a - 1) * (p.a - 1) * (p.a - 2));
      return { mx: mx, my: my, vx: vx, vy: vy, cov: Math.sqrt(vx * vy) / p.a };
    },
    regYX: function (x, p) { return p.t2 + p.t2 * x / (p.a * p.t1); },
    sample: function (p, R) { var w = R.gamma(p.a); return [p.t1 * (1 + R.exp() / w), p.t2 * (1 + R.exp() / w)]; },
    sampler: 'A common gamma frailty: \\(W \\sim \\text{Gamma}(a, 1)\\), then \\(X = \\theta_1(1 + E_1/W)\\), \\(Y = \\theta_2(1 + E_2/W)\\) with independent exponentials \\(E_i\\).',
    tex: 'f(x,y)=\\frac{a(a+1)}{\\theta_1\\theta_2}\\left(\\frac{x}{\\theta_1}+\\frac{y}{\\theta_2}-1\\right)^{-(a+2)},\\quad x>\\theta_1,\\ y>\\theta_2',
    support: '\\(x > \\theta_1,\\ y > \\theta_2\\)',
    about: 'Heavy-tailed incomes or claims above thresholds, with a common factor that makes large values come together.',
    facts: ['Marginals are Pareto: \\(P(X > x) = (x/\\theta_1)^{-a}\\).', '\\(\\text{Corr}(X, Y) = 1/a\\) for \\(a > 2\\).',
      'The regression is linear: \\(E(Y \\mid X = x) = \\theta_2 + \\frac{\\theta_2 x}{a\\theta_1}\\).'],
    notice: ['Lower \\(a\\) towards 2: the tails thicken and the variance in the summary disappears.'],
    history: 'K. V. Mardia (1962).',
    learn: ['joint', 'pareto'] });

  add({ id: 'dirichlet', group: 'bounded', name: 'Dirichlet (bivariate beta)', kind: 'c',
    params: [P('a1', 'α₁', 1, 8, 0.1, 2), P('a2', 'α₂', 1, 8, 0.1, 3), P('a3', 'α₃ (for 1 − X − Y)', 1, 8, 0.1, 4)],
    range: function () { return { x: [0, 1], y: [0, 1] }; },
    ybreaks: function (x) { return [1 - x]; },
    pdf: function (x, y, p) {
      var z = 1 - x - y;
      if (x <= 0 || y <= 0 || z <= 0) return 0;
      return Math.exp(lgamma(p.a1 + p.a2 + p.a3) - lgamma(p.a1) - lgamma(p.a2) - lgamma(p.a3) + (p.a1 - 1) * Math.log(x) + (p.a2 - 1) * Math.log(y) + (p.a3 - 1) * Math.log(z));
    },
    mom: function (p) {
      var s = p.a1 + p.a2 + p.a3, d = s * s * (s + 1);
      return { mx: p.a1 / s, my: p.a2 / s, vx: p.a1 * (s - p.a1) / d, vy: p.a2 * (s - p.a2) / d, cov: -p.a1 * p.a2 / d };
    },
    regYX: function (x, p) { return (1 - x) * p.a2 / (p.a2 + p.a3); },
    regXY: function (y, p) { return (1 - y) * p.a1 / (p.a1 + p.a3); },
    sample: function (p, R) { var g1 = R.gamma(p.a1), g2 = R.gamma(p.a2), g3 = R.gamma(p.a3), s = g1 + g2 + g3; return [g1 / s, g2 / s]; },
    sampler: 'Three independent gamma variables \\(G_i \\sim \\text{Gamma}(\\alpha_i, 1)\\): \\(X = G_1/\\sum G\\), \\(Y = G_2/\\sum G\\).',
    tex: 'f(x,y)=\\frac{\\Gamma(\\alpha_1+\\alpha_2+\\alpha_3)}{\\Gamma(\\alpha_1)\\Gamma(\\alpha_2)\\Gamma(\\alpha_3)}x^{\\alpha_1-1}y^{\\alpha_2-1}(1-x-y)^{\\alpha_3-1}',
    support: 'the triangle \\(x > 0,\\ y > 0,\\ x + y < 1\\)',
    about: 'Shares of a whole split three ways. Because the shares must add up to at most 1, they are negatively correlated.',
    facts: ['\\(X \\sim \\text{Beta}(\\alpha_1, \\alpha_2 + \\alpha_3)\\).', '\\(\\text{Cov}(X, Y) = -\\frac{\\alpha_1\\alpha_2}{s^2(s+1)}\\), \\(s = \\sum\\alpha_i\\).',
      'Given \\(X = x\\), \\(Y/(1-x)\\) is \\(\\text{Beta}(\\alpha_2, \\alpha_3)\\), so \\(E(Y \\mid X = x)\\) is a straight line falling to 0 at \\(x = 1\\).',
      'It is the conjugate prior for the probabilities of a trinomial.'],
    notice: ['All \\(\\alpha_i = 1\\): the surface is flat over the triangle (the uniform law on it).'],
    history: 'Named after Dirichlet\u2019s integral (1839); in statistics through Wilks (1962) and Bayesian analysis.',
    learn: ['joint', 'dirichlet', 'betad'] });

  add({ id: 'inv-dirichlet', group: 'bounded', heavy: true, name: 'Inverted Dirichlet (bivariate inverted beta)', kind: 'c',
    params: [P('a1', 'α₁', 1, 6, 0.1, 2), P('a2', 'α₂', 1, 6, 0.1, 2), P('a3', 'α₃', 2.5, 10, 0.1, 5)],
    range: function (p) { var m = 4 * (p.a1 + p.a2) / (p.a3 - 1) + 1; return { x: [0, m], y: [0, m] }; },
    pdf: function (x, y, p) {
      if (x <= 0 || y <= 0) return 0;
      var s = p.a1 + p.a2 + p.a3;
      return Math.exp(lgamma(s) - lgamma(p.a1) - lgamma(p.a2) - lgamma(p.a3) + (p.a1 - 1) * Math.log(x) + (p.a2 - 1) * Math.log(y) - s * Math.log(1 + x + y));
    },
    mom: function (p) {
      var c = p.a3;
      if (c <= 2) return { mx: p.a1 / (c - 1), my: p.a2 / (c - 1), vx: NaN, vy: NaN, cov: NaN, why: 'The variances need α₃ > 2.' };
      var d = (c - 1) * (c - 1) * (c - 2);
      return { mx: p.a1 / (c - 1), my: p.a2 / (c - 1), vx: p.a1 * (p.a1 + c - 1) / d, vy: p.a2 * (p.a2 + c - 1) / d, cov: p.a1 * p.a2 / d };
    },
    sample: function (p, R) { var g3 = R.gamma(p.a3); return [R.gamma(p.a1) / g3, R.gamma(p.a2) / g3]; },
    sampler: 'Ratios of independent gamma variables with a common denominator: \\(X = G_1/G_3\\), \\(Y = G_2/G_3\\).',
    tex: 'f(x,y)=\\frac{\\Gamma(\\alpha_1+\\alpha_2+\\alpha_3)}{\\Gamma(\\alpha_1)\\Gamma(\\alpha_2)\\Gamma(\\alpha_3)}\\,\\frac{x^{\\alpha_1-1}y^{\\alpha_2-1}}{(1+x+y)^{\\alpha_1+\\alpha_2+\\alpha_3}}',
    support: '\\(x > 0,\\ y > 0\\)',
    about: 'Two ratios with the same denominator, such as two variance ratios sharing an error mean square; the common denominator makes them positively correlated.',
    facts: ['Each marginal is a beta law of the second kind.', '\\(X\\) and \\(Y\\) scaled by their degrees of freedom are jointly the bivariate \\(F\\).',
      '\\(\\text{Cov}(X, Y) = \\frac{\\alpha_1\\alpha_2}{(\\alpha_3-1)^2(\\alpha_3-2)} > 0\\).'],
    notice: ['Raise \\(\\alpha_3\\): the shared denominator varies less and the correlation weakens.'],
    history: 'Tiao and Guttman (1965); the bivariate \\(F\\) appears in Kimball (1951).',
    learn: ['joint', 'beta2'] });

  add({ id: 'triangle', group: 'bounded', name: 'Uniform on a triangle', kind: 'c',
    params: [P('c', 'c (side of the triangle)', 0.5, 3, 0.1, 1)],
    range: function (p) { return { x: [0, p.c], y: [0, p.c] }; },
    pdf: function (x, y, p) {           // on the edges the density is taken as half its inside value
      if (x < 0 || y < x || y > p.c) return 0;
      return (x > 0 && x < y && y < p.c ? 2 : 1) / (p.c * p.c);
    },
    ybreaks: function (x, p) { return [x, p.c]; },
    mom: function (p) { var c = p.c; return { mx: c / 3, my: 2 * c / 3, vx: c * c / 18, vy: c * c / 18, cov: c * c / 36 }; },
    regYX: function (x, p) { return (x + p.c) / 2; }, regXY: function (y) { return y / 2; },
    sample: function (p, R) { var u = R.u(), v = R.u(); return [p.c * Math.min(u, v), p.c * Math.max(u, v)]; },
    sampler: 'The smaller and the larger of two independent uniforms on \\((0, c)\\): the minimum and maximum of a sample of two.',
    tex: 'f(x,y)=\\frac{2}{c^2},\\quad 0<x<y<c',
    support: '\\(0 < x < y < c\\)',
    about: 'The joint law of the smallest and largest of two uniform observations: flat, but on a triangle, which makes the two dependent.',
    facts: ['\\(X\\) has density \\(2(c - x)/c^2\\) and \\(Y\\) has \\(2y/c^2\\).', '\\(\\text{Corr}(X, Y) = 1/2\\).',
      'Both regressions are linear: \\(E(Y \\mid X = x) = (x + c)/2\\), \\(E(X \\mid Y = y) = y/2\\).'],
    notice: ['The surface is flat, yet the correlation is 0.5: dependence comes from the shape of the support.'],
    history: 'The simplest case of the joint law of order statistics.',
    learn: ['joint', 'order'] });

  /* ---------------- F. Logistic ---------------- */
  add({ id: 'gumbel-logistic', group: 'logistic', name: 'Gumbel bivariate logistic', kind: 'c',
    params: [P('m1', 'μ₁', -3, 3, 0.1, 0), P('m2', 'μ₂', -3, 3, 0.1, 0), P('s1', 's₁ (scale)', 0.3, 2, 0.1, 1), P('s2', 's₂ (scale)', 0.3, 2, 0.1, 1)],
    range: function (p) { return { x: [p.m1 - 7 * p.s1, p.m1 + 7 * p.s1], y: [p.m2 - 7 * p.s2, p.m2 + 7 * p.s2] }; },
    pdf: function (x, y, p) {
      var u = (x - p.m1) / p.s1, v = (y - p.m2) / p.s2, a = Math.exp(-u), b = Math.exp(-v);
      return 2 * a * b / Math.pow(1 + a + b, 3) / (p.s1 * p.s2);
    },
    mom: function (p) { var k = PI * PI / 3; return { mx: p.m1, my: p.m2, vx: k * p.s1 * p.s1, vy: k * p.s2 * p.s2, cov: 0.5 * k * p.s1 * p.s2 }; },
    sample: function (p, R) {          // X logistic; Y | X by inverting its conditional cdf
      var u = R.u(), x = Math.log(u / (1 - u)), a = Math.exp(-x), w = R.u();
      var b = (1 + a) * (1 / Math.sqrt(w) - 1);    // P(Y ≤ y | x) = ((1+a)/(1+a+b))^2
      return [p.m1 + p.s1 * x, p.m2 - p.s2 * Math.log(b)];
    },
    sampler: '\\(X\\) from the logistic law, then \\(Y\\) by inverting its conditional distribution \\(P(Y \\le y \\mid x) = \\left[\\frac{1+e^{-x}}{1+e^{-x}+e^{-y}}\\right]^2\\).',
    tex: 'F(x,y)=\\frac{1}{1+e^{-u}+e^{-v}},\\qquad f(x,y)=\\frac{2e^{-u-v}}{s_1s_2\\left(1+e^{-u}+e^{-v}\\right)^3}',
    support: 'the whole plane; \\(u = (x-\\mu_1)/s_1\\), \\(v = (y-\\mu_2)/s_2\\)',
    about: 'Both marginals are logistic. The correlation is fixed at one half: there is no parameter for dependence.',
    facts: ['Marginals are logistic, with variance \\(\\pi^2 s^2/3\\).', '\\(\\text{Corr}(X, Y) = 1/2\\) whatever the parameters.',
      'The regression of \\(Y\\) on \\(X\\) is not linear.'],
    notice: ['Change the scales: the surface stretches but the correlation in the summary stays at 0.5.'],
    history: 'E. J. Gumbel (1961).',
    learn: ['joint', 'logisticd'] });

  /* ---------------- G. Bayesian ---------------- */
  add({ id: 'normal-gamma', group: 'bayes', heavy: true, name: 'Normal–gamma (conjugate prior)', kind: 'c',
    params: [P('m0', 'μ₀ (prior mean of μ)', -3, 3, 0.1, 0), P('k', 'κ (prior sample size)', 0.2, 10, 0.1, 2), P('al', 'α (shape)', 1, 8, 0.1, 3), P('be', 'β (rate)', 0.5, 8, 0.1, 2)],
    range: function (p) {
      var sdm = Math.sqrt(p.be / (p.k * (p.al - 1 > 0.3 ? p.al - 1 : 0.3)));
      return { x: [p.m0 - 4 * sdm, p.m0 + 4 * sdm], y: [0, (p.al + 4.5 * Math.sqrt(p.al)) / p.be] };
    },
    pdf: function (x, y, p) {
      if (y <= 0) return 0;
      return Math.exp(p.al * Math.log(p.be) + 0.5 * Math.log(p.k) - lgamma(p.al) - 0.5 * LN2PI + (p.al - 0.5) * Math.log(y) - p.be * y - p.k * y * (x - p.m0) * (x - p.m0) / 2);
    },
    mom: function (p) {
      var vx = p.al > 1 ? p.be / (p.k * (p.al - 1)) : NaN;
      return { mx: p.m0, my: p.al / p.be, vx: vx, vy: p.al / (p.be * p.be), cov: 0 };
    },
    regXY: function (y, p) { return p.m0; },
    sample: function (p, R) { var t = R.gamma(p.al) / p.be; return [p.m0 + R.norm() / Math.sqrt(p.k * t), t]; },
    sampler: '\\(\\tau \\sim \\text{Gamma}(\\alpha, \\beta)\\), then \\(\\mu \\mid \\tau \\sim N\\big(\\mu_0, 1/(\\kappa\\tau)\\big)\\).',
    tex: 'f(\\mu,\\tau)=\\frac{\\beta^\\alpha\\sqrt{\\kappa}}{\\Gamma(\\alpha)\\sqrt{2\\pi}}\\,\\tau^{\\alpha-1/2}e^{-\\beta\\tau}\\exp\\left\\{-\\frac{\\kappa\\tau(\\mu-\\mu_0)^2}{2}\\right\\}',
    support: '\\(\\mu\\) real (drawn as \\(x\\)), \\(\\tau > 0\\) (drawn as \\(y\\))',
    about: 'The usual prior for the mean \\(\\mu\\) and precision \\(\\tau = 1/\\sigma^2\\) of a normal population. Posterior to normal data it is again normal–gamma.',
    facts: ['The marginal of \\(\\tau\\) is \\(\\text{Gamma}(\\alpha, \\beta)\\).', 'The marginal of \\(\\mu\\) is a scaled Student \\(t\\) with \\(2\\alpha\\) degrees of freedom.',
      '\\(\\mu\\) and \\(\\tau\\) are uncorrelated but dependent: the spread of \\(\\mu\\) shrinks as \\(\\tau\\) grows.'],
    notice: ['Use the conditionals panel on \\(\\tau\\): the conditional of \\(\\mu\\) narrows as \\(\\tau\\) increases.'],
    history: 'Standard in Bayesian analysis since Raiffa and Schlaifer (1961).',
    learn: ['joint', 'bayes'] });

  /* ---------------- H. Copulas (uniform marginals) ---------------- */
  var COPR = function () { return { x: [0.005, 0.995], y: [0.005, 0.995] }; };
  var COPMOM = function () { return { mx: 0.5, my: 0.5, vx: 1 / 12, vy: 1 / 12, cov: NaN, why: 'numeric' }; };
  var TQ = {}, TQn = 0;
  function tq(u, nu) {            // t quantile, remembered: surfaces and integrals ask for the same u many times
    var k = nu + ':' + u;
    if (TQ[k] === undefined) { if (++TQn > 50000) { TQ = {}; TQn = 1; } TQ[k] = tQuant(u, nu); }
    return TQ[k];
  }
  function tQuant(u, nu) {        // Cornish–Fisher start, then Newton steps on the t distribution function
    if (u < 1e-4 || u > 1 - 1e-4) return S.tInv(u, nu);
    var z = S.normInv(u), z3 = z * z * z, x = z + (z3 + z) / (4 * nu) + (5 * z3 * z * z + 16 * z3 + 3 * z) / (96 * nu * nu);
    var c = Math.exp(lgamma((nu + 1) / 2) - lgamma(nu / 2)) / Math.sqrt(nu * PI);
    for (var i = 0; i < 8; i++) {
      var dx = (S.tCdf(x, nu) - u) / (c * Math.pow(1 + x * x / nu, -(nu + 1) / 2));
      x -= dx;
      if (Math.abs(dx) < 1e-13 * (1 + Math.abs(x))) return x;
    }
    return S.tInv(u, nu);
  }
  function copula(o) {
    o.kind = 'c'; o.group = 'copula'; o.copula = true; o.range = COPR; o.mom = o.mom || COPMOM;
    o.support = 'the unit square \\(0 < u, v < 1\\); both marginals are uniform';
    o.learn = ['joint'];
    add(o);
  }
  copula({ id: 'fgm', name: 'Farlie–Gumbel–Morgenstern copula', params: [P('t', 'θ', -1, 1, 0.05, 0.6)],
    pdf: function (u, v, p) { return (u <= 0 || u >= 1 || v <= 0 || v >= 1) ? 0 : 1 + p.t * (1 - 2 * u) * (1 - 2 * v); },
    cdf: function (u, v, p) { return u * v * (1 + p.t * (1 - u) * (1 - v)); },
    tau: function (p) { return 2 * p.t / 9; }, rhoS: function (p) { return p.t / 3; },
    mom: function (p) { return { mx: 0.5, my: 0.5, vx: 1 / 12, vy: 1 / 12, cov: p.t / 36 }; },
    regYX: function (u, p) { return 0.5 - p.t * (1 - 2 * u) / 6; },
    tex: 'C(u,v)=uv\\left[1+\\theta(1-u)(1-v)\\right],\\qquad c(u,v)=1+\\theta(1-2u)(1-2v)',
    about: 'The simplest perturbation of independence. It allows only weak dependence: Spearman\u2019s \\(\\rho_S = \\theta/3\\) never passes \\(1/3\\) in size.',
    facts: ['Kendall\u2019s \\(\\tau = 2\\theta/9\\), Spearman\u2019s \\(\\rho_S = \\theta/3\\).', 'Joined to any marginals it gives an FGM bivariate law with those marginals.', 'No tail dependence.'],
    notice: ['The surface is a saddle-shaped tilt of the flat square, never far from 1.'],
    history: 'Eyraud (1936), Morgenstern (1956), Gumbel (1958), Farlie (1960).' });
  copula({ id: 'clayton', name: 'Clayton copula', params: [P('t', 'θ', 0.1, 8, 0.1, 2)],
    pdf: function (u, v, p) {
      if (u <= 0 || u >= 1 || v <= 0 || v >= 1) return 0;
      var t = p.t;
      return (1 + t) * Math.pow(u * v, -t - 1) * Math.pow(Math.pow(u, -t) + Math.pow(v, -t) - 1, -1 / t - 2);
    },
    cdf: function (u, v, p) { return Math.pow(Math.pow(u, -p.t) + Math.pow(v, -p.t) - 1, -1 / p.t); },
    tau: function (p) { return p.t / (p.t + 2); },
    sample: function (p, R) { var w = R.gamma(1 / p.t); return [Math.pow(1 + R.exp() / w, -1 / p.t), Math.pow(1 + R.exp() / w, -1 / p.t)]; },
    sampler: 'A gamma frailty: \\(W \\sim \\text{Gamma}(1/\\theta, 1)\\), then \\(U_i = (1 + E_i/W)^{-1/\\theta}\\) with independent exponentials \\(E_i\\).',
    tex: 'C(u,v)=\\left(u^{-\\theta}+v^{-\\theta}-1\\right)^{-1/\\theta},\\qquad c(u,v)=(1+\\theta)(uv)^{-\\theta-1}\\left(u^{-\\theta}+v^{-\\theta}-1\\right)^{-1/\\theta-2}',
    about: 'Strong dependence in the lower-left corner: small values come together, large ones much less so.',
    facts: ['Kendall\u2019s \\(\\tau = \\theta/(\\theta+2)\\).', 'Lower tail dependence \\(2^{-1/\\theta}\\); no upper tail dependence.', 'An Archimedean copula with generator \\((t^{-\\theta} - 1)/\\theta\\).'],
    notice: ['Raise \\(\\theta\\): a spike grows at the corner (0, 0).'],
    history: 'D. G. Clayton (1978), for the joint survival of fathers and sons.' });
  copula({ id: 'frank', name: 'Frank copula', params: [P('t', 'θ', -15, 15, 0.5, 5)],
    check: function (p) { return Math.abs(p.t) < 1e-9 ? 'θ = 0 is the independence copula; choose θ ≠ 0.' : null; },
    pdf: function (u, v, p) {
      if (u <= 0 || u >= 1 || v <= 0 || v >= 1) return 0;
      var t = p.t, e = Math.exp(-t), num = t * (1 - e) * Math.exp(-t * (u + v));
      var den = (1 - e) - (1 - Math.exp(-t * u)) * (1 - Math.exp(-t * v));
      return num / (den * den);
    },
    cdf: function (u, v, p) { var t = p.t; return -Math.log(1 + (Math.exp(-t * u) - 1) * (Math.exp(-t * v) - 1) / (Math.exp(-t) - 1)) / t; },
    tau: function (p) { var t = p.t, n = 4000, h = Math.abs(t) / n, s = 0; for (var i = 0; i < n; i++) { var x = (i + 0.5) * h; s += x / (Math.exp(x) - 1); } var D1 = s * h / Math.abs(t); if (t < 0) D1 = D1 + Math.abs(t) / 2; return 1 - 4 / t * (1 - D1); },
    sample: function (p, R) {
      var t = p.t, u = R.u(), w = R.u();
      var v = -Math.log(1 + w * (Math.exp(-t) - 1) / (w + (1 - w) * Math.exp(-t * u))) / t;
      return [u, v];
    },
    sampler: '\\(U\\) uniform, then \\(V\\) by inverting the conditional distribution of the copula given \\(U = u\\), which has a closed form.',
    tex: 'C(u,v)=-\\frac1\\theta\\ln\\left[1+\\frac{(e^{-\\theta u}-1)(e^{-\\theta v}-1)}{e^{-\\theta}-1}\\right]',
    about: 'Symmetric dependence of either sign, with no tail dependence: the corners are not singled out.',
    facts: ['Kendall\u2019s \\(\\tau = 1 - \\frac{4}{\\theta}\\left[1 - D_1(\\theta)\\right]\\), \\(D_1\\) the Debye function.', 'Covers the whole range from \\(-1\\) to \\(1\\) as \\(\\theta\\) runs over the real line.', 'Radially symmetric: \\(c(u, v) = c(1-u, 1-v)\\).'],
    notice: ['Negative \\(\\theta\\) folds the surface onto the other diagonal.'],
    history: 'M. J. Frank (1979).' });
  copula({ id: 'gumbel-copula', name: 'Gumbel–Hougaard copula', params: [P('t', 'θ', 1, 6, 0.1, 2)],
    pdf: function (u, v, p) {
      if (u <= 0 || u >= 1 || v <= 0 || v >= 1) return 0;
      var t = p.t, x = -Math.log(u), y = -Math.log(v), Aa = Math.pow(x, t) + Math.pow(y, t), s = Math.pow(Aa, 1 / t);
      return Math.exp(-s) / (u * v) * Math.pow(x * y, t - 1) * Math.pow(Aa, 2 / t - 2) * (1 + (t - 1) / s);
    },
    cdf: function (u, v, p) { return Math.exp(-Math.pow(Math.pow(-Math.log(u), p.t) + Math.pow(-Math.log(v), p.t), 1 / p.t)); },
    tau: function (p) { return 1 - 1 / p.t; },
    sample: function (p, R) {          // positive stable frailty (Kanter's representation)
      var a = 1 / p.t, U = PI * R.u(), E = R.exp();
      var s = a === 1 ? 1 : Math.sin(a * U) / Math.pow(Math.sin(U), 1 / a) * Math.pow(Math.sin((1 - a) * U) / E, (1 - a) / a);
      return [Math.exp(-Math.pow(R.exp() / s, a)), Math.exp(-Math.pow(R.exp() / s, a))];
    },
    sampler: 'A positive stable frailty \\(S\\) with index \\(1/\\theta\\) (Kanter\u2019s formula), then \\(U_i = \\exp\\{-(E_i/S)^{1/\\theta}\\}\\).',
    tex: 'C(u,v)=\\exp\\left\\{-\\left[(-\\ln u)^\\theta+(-\\ln v)^\\theta\\right]^{1/\\theta}\\right\\}',
    about: 'Dependence concentrated in the upper-right corner: large values come together. The copula of bivariate extreme values.',
    facts: ['Kendall\u2019s \\(\\tau = 1 - 1/\\theta\\).', 'Upper tail dependence \\(2 - 2^{1/\\theta}\\).', '\\(\\theta = 1\\) is independence; \\(\\theta \\to \\infty\\) the comonotone case \\(U = V\\).'],
    notice: ['Raise \\(\\theta\\): the surface climbs at the corner (1, 1).'],
    history: 'Gumbel (1960) and Hougaard (1986).' });
  copula({ id: 'gaussian-copula', name: 'Gaussian (normal) copula', params: [P('r', 'ρ', -0.95, 0.95, 0.05, 0.6)],
    pdf: function (u, v, p) {
      if (u <= 0 || u >= 1 || v <= 0 || v >= 1) return 0;
      var a = S.normInv(u), b = S.normInv(v), q = 1 - p.r * p.r;
      return Math.exp(-(p.r * p.r * (a * a + b * b) - 2 * p.r * a * b) / (2 * q)) / Math.sqrt(q);
    },
    tau: function (p) { return 2 / PI * Math.asin(p.r); }, rhoS: function (p) { return 6 / PI * Math.asin(p.r / 2); },
    sample: function (p, R) { var z1 = R.norm(), z2 = R.norm(); return [S.normCdf(z1), S.normCdf(p.r * z1 + Math.sqrt(1 - p.r * p.r) * z2)]; },
    sampler: 'A bivariate normal pair with correlation \\(\\rho\\), each component passed through \\(\\Phi\\).',
    tex: 'c(u,v)=\\frac{1}{\\sqrt{1-\\rho^2}}\\exp\\left\\{-\\frac{\\rho^2(a^2+b^2)-2\\rho ab}{2(1-\\rho^2)}\\right\\},\\quad a=\\Phi^{-1}(u),\\ b=\\Phi^{-1}(v)',
    about: 'The dependence of the bivariate normal, separated from its normal marginals so that it can be joined to any others.',
    facts: ['Kendall\u2019s \\(\\tau = \\frac2\\pi\\arcsin\\rho\\); Spearman\u2019s \\(\\rho_S = \\frac6\\pi\\arcsin\\frac\\rho2\\).', 'No tail dependence for \\(|\\rho| < 1\\).', 'With normal marginals it gives back the bivariate normal.'],
    notice: ['Both corners on the diagonal rise together: the dependence is symmetric.'],
    history: 'Used widely in finance after Li (2000); the construction follows Sklar (1959).' });
  copula({ id: 't-copula', name: 'Student t copula', params: [P('r', 'ρ', -0.9, 0.9, 0.05, 0.5), P('nu', 'ν (degrees of freedom)', 3, 30, 1, 4, 'int')],
    pdf: function (u, v, p) {
      if (u <= 0 || u >= 1 || v <= 0 || v >= 1) return 0;
      var nu = p.nu, a = tq(u, nu), b = tq(v, nu), q = 1 - p.r * p.r;
      var joint = Math.exp(lgamma((nu + 2) / 2) - lgamma(nu / 2)) / (nu * PI * Math.sqrt(q)) * Math.pow(1 + (a * a - 2 * p.r * a * b + b * b) / (nu * q), -(nu + 2) / 2);
      var t1 = function (z) { return Math.exp(lgamma((nu + 1) / 2) - lgamma(nu / 2)) / Math.sqrt(nu * PI) * Math.pow(1 + z * z / nu, -(nu + 1) / 2); };
      return joint / (t1(a) * t1(b));
    },
    tau: function (p) { return 2 / PI * Math.asin(p.r); },
    sample: function (p, R) {
      var x = tSample({ m1: 0, m2: 0, s1: 1, s2: 1, r: p.r }, R, p.nu);
      return [S.tCdf(x[0], p.nu), S.tCdf(x[1], p.nu)];
    },
    sampler: 'A bivariate Student \\(t\\) pair, each component passed through the \\(t_\\nu\\) distribution function.',
    tex: 'c(u,v)=\\frac{t_{2,\\nu}(a,b;\\rho)}{t_\\nu(a)\\,t_\\nu(b)},\\quad a=T_\\nu^{-1}(u),\\ b=T_\\nu^{-1}(v)',
    about: 'Like the Gaussian copula, but extreme values in both variables come together more often: both corners on the diagonal are lifted.',
    facts: ['Kendall\u2019s \\(\\tau = \\frac2\\pi\\arcsin\\rho\\), as for the Gaussian copula.', 'Tail dependence in both corners, even for \\(\\rho = 0\\).', '\\(\\nu \\to \\infty\\) gives the Gaussian copula.'],
    notice: ['Compare with the Gaussian copula at the same \\(\\rho\\): the corners rise higher here.'],
    history: 'Demarta and McNeil (2005) give the standard account.' });
  copula({ id: 'plackett', name: 'Plackett copula', params: [P('t', 'θ (odds ratio)', 0.05, 20, 0.05, 4)],
    pdf: function (u, v, p) {
      if (u <= 0 || u >= 1 || v <= 0 || v >= 1) return 0;
      var t = p.t, s = 1 + (t - 1) * (u + v);
      return t * (1 + (t - 1) * (u + v - 2 * u * v)) / Math.pow(s * s - 4 * u * v * t * (t - 1), 1.5);
    },
    cdf: function (u, v, p) {
      var t = p.t; if (Math.abs(t - 1) < 1e-9) return u * v;
      var s = 1 + (t - 1) * (u + v);
      return (s - Math.sqrt(s * s - 4 * u * v * t * (t - 1))) / (2 * (t - 1));
    },
    rhoS: function (p) { var t = p.t; return Math.abs(t - 1) < 1e-9 ? 0 : (t + 1) / (t - 1) - 2 * t * Math.log(t) / ((t - 1) * (t - 1)); },
    tex: 'C(u,v)=\\frac{1+(\\theta-1)(u+v)-\\sqrt{[1+(\\theta-1)(u+v)]^2-4uv\\theta(\\theta-1)}}{2(\\theta-1)}',
    about: 'Built so that every 2 × 2 table made by cutting at \\(u\\) and \\(v\\) has the same odds ratio \\(\\theta\\).',
    facts: ['\\(\\theta = 1\\) is independence; \\(\\theta > 1\\) positive, \\(\\theta < 1\\) negative dependence.', 'Spearman\u2019s \\(\\rho_S = \\frac{\\theta+1}{\\theta-1} - \\frac{2\\theta\\ln\\theta}{(\\theta-1)^2}\\).', 'No tail dependence.'],
    notice: ['The surface is symmetric about both diagonals\u2019 centre, like the Frank copula.'],
    history: 'R. L. Plackett (1965), from the constant cross-ratio idea in contingency tables.' });
  copula({ id: 'amh', name: 'Ali–Mikhail–Haq copula', params: [P('t', 'θ', -1, 0.95, 0.05, 0.6)],
    pdf: function (u, v, p) {
      if (u <= 0 || u >= 1 || v <= 0 || v >= 1) return 0;
      var t = p.t, d = 1 - t * (1 - u) * (1 - v);
      return (1 + t * ((1 + u) * (1 + v) - 3) + t * t * (1 - u) * (1 - v)) / (d * d * d);
    },
    cdf: function (u, v, p) { return u * v / (1 - p.t * (1 - u) * (1 - v)); },
    tau: function (p) {
      var t = p.t; if (Math.abs(t) < 1e-9) return 0;
      return (3 * t - 2) / (3 * t) - 2 * Math.pow(1 - t, 2) * Math.log(1 - t) / (3 * t * t);
    },
    tex: 'C(u,v)=\\frac{uv}{1-\\theta(1-u)(1-v)}',
    about: 'A mild Archimedean copula: its dependence is limited, Kendall\u2019s \\(\\tau\\) lying between about \\(-0.18\\) and \\(1/3\\).',
    facts: ['\\(\\theta = 0\\) is independence.', 'Kendall\u2019s \\(\\tau = \\frac{3\\theta-2}{3\\theta} - \\frac{2(1-\\theta)^2\\ln(1-\\theta)}{3\\theta^2}\\).', 'Close to FGM for small \\(\\theta\\).'],
    notice: ['Even at \\(\\theta\\) near 1 the surface stays modest compared with Clayton or Gumbel.'],
    history: 'Ali, Mikhail and Haq (1978).' });

  /* ---------------- I. Discrete ---------------- */
  function disc(o) { o.kind = 'd'; o.group = 'discrete'; add(o); }
  disc({ id: 'bernoulli2', name: 'Bivariate Bernoulli', params: [P('p11', 'p₁₁ = P(1, 1)', 0, 1, 0.01, 0.4), P('p10', 'p₁₀ = P(1, 0)', 0, 1, 0.01, 0.2), P('p01', 'p₀₁ = P(0, 1)', 0, 1, 0.01, 0.1)],
    check: function (p) { return p.p11 + p.p10 + p.p01 > 1 + 1e-12 ? 'The three probabilities must add up to at most 1 (the rest is p₀₀).' : null; },
    range: function () { return { x: [0, 1], y: [0, 1] }; },
    pmf: function (i, j, p) { var q = [[1 - p.p11 - p.p10 - p.p01, p.p01], [p.p10, p.p11]]; return (i < 0 || i > 1 || j < 0 || j > 1) ? 0 : q[i][j]; },
    mom: function (p) { var a = p.p11 + p.p10, b = p.p11 + p.p01; return { mx: a, my: b, vx: a * (1 - a), vy: b * (1 - b), cov: p.p11 - a * b }; },
    sample: function (p, R) { var u = R.u(); return u < p.p11 ? [1, 1] : u < p.p11 + p.p10 ? [1, 0] : u < p.p11 + p.p10 + p.p01 ? [0, 1] : [0, 0]; },
    sampler: 'One uniform number, compared with the cumulative probabilities of the four outcomes.',
    tex: 'P(X=i,Y=j)=p_{ij},\\quad i,j\\in\\{0,1\\},\\quad p_{00}=1-p_{11}-p_{10}-p_{01}',
    support: '\\(\\{0,1\\}^2\\)',
    about: 'Two yes/no answers from the same person: a 2 × 2 table of probabilities.',
    facts: ['\\(X \\sim \\text{Bernoulli}(p_{11} + p_{10})\\).', '\\(\\text{Cov}(X, Y) = p_{11}p_{00} - p_{10}p_{01}\\).', 'Uncorrelated here does mean independent.'],
    notice: ['Make \\(p_{11}p_{00} = p_{10}p_{01}\\): the covariance vanishes and the table factorises.'],
    history: 'The building block of the bivariate binomial.', learn: ['joint', 'bernoulli'] });
  disc({ id: 'trinomial', name: 'Trinomial', params: [P('n', 'n (trials)', 1, 30, 1, 10, 'int'), P('p1', 'p₁', 0.01, 0.98, 0.01, 0.3), P('p2', 'p₂', 0.01, 0.98, 0.01, 0.4)],
    check: function (p) { return p.p1 + p.p2 >= 1 ? 'p₁ + p₂ must be less than 1.' : null; },
    range: function (p) { return { x: [0, p.n], y: [0, p.n] }; },
    pmf: function (i, j, p) {
      if (i < 0 || j < 0 || i + j > p.n) return 0;
      return Math.exp(lfact(p.n) - lfact(i) - lfact(j) - lfact(p.n - i - j) + i * Math.log(p.p1) + j * Math.log(p.p2) + (p.n - i - j) * Math.log(1 - p.p1 - p.p2));
    },
    mom: function (p) { return { mx: p.n * p.p1, my: p.n * p.p2, vx: p.n * p.p1 * (1 - p.p1), vy: p.n * p.p2 * (1 - p.p2), cov: -p.n * p.p1 * p.p2 }; },
    regYX: function (x, p) { return (p.n - x) * p.p2 / (1 - p.p1); },
    sample: function (p, R) { var x = 0, y = 0; for (var k = 0; k < p.n; k++) { var u = R.u(); if (u < p.p1) x++; else if (u < p.p1 + p.p2) y++; } return [x, y]; },
    sampler: '\\(n\\) independent trials, each falling in category 1, 2 or 3 with probabilities \\(p_1, p_2, 1 - p_1 - p_2\\).',
    tex: 'P(X=x,Y=y)=\\frac{n!}{x!\\,y!\\,(n-x-y)!}p_1^xp_2^y(1-p_1-p_2)^{n-x-y}',
    support: '\\(x, y = 0, 1, \\ldots;\\ x + y \\le n\\)',
    about: 'Counts in two of three categories from \\(n\\) independent trials: the multinomial with three classes.',
    facts: ['\\(X \\sim \\text{Bin}(n, p_1)\\).', '\\(\\text{Cov}(X, Y) = -np_1p_2\\): more in one class leaves fewer for the other.',
      'Given \\(X = x\\), \\(Y \\sim \\text{Bin}\\left(n - x, \\frac{p_2}{1 - p_1}\\right)\\), so \\(E(Y \\mid X = x)\\) is a falling straight line.'],
    notice: ['The bars fill a triangle: \\(x + y\\) cannot exceed \\(n\\).'], history: 'The multinomial goes back to de Moivre and Laplace.', learn: ['multinomial', 'joint'] });
  disc({ id: 'bivariate-binomial', name: 'Bivariate binomial (Aitken–Gonin)', params: [P('n', 'n (trials)', 1, 25, 1, 8, 'int'), P('p11', 'p₁₁', 0, 1, 0.01, 0.3), P('p10', 'p₁₀', 0, 1, 0.01, 0.2), P('p01', 'p₀₁', 0, 1, 0.01, 0.2)],
    check: function (p) { return p.p11 + p.p10 + p.p01 > 1 + 1e-12 ? 'p₁₁ + p₁₀ + p₀₁ must be at most 1.' : null; },
    range: function (p) { return { x: [0, p.n], y: [0, p.n] }; },
    pmf: function (i, j, p) {
      if (i < 0 || j < 0 || i > p.n || j > p.n) return 0;
      var p00 = 1 - p.p11 - p.p10 - p.p01, s = 0;
      for (var k = Math.max(0, i + j - p.n); k <= Math.min(i, j); k++) {
        var a = i - k, b = j - k, c = p.n - k - a - b;
        if (c < 0) continue;
        var lt = lfact(p.n) - lfact(k) - lfact(a) - lfact(b) - lfact(c);
        var term = Math.exp(lt) * Math.pow(p.p11, k) * Math.pow(p.p10, a) * Math.pow(p.p01, b) * Math.pow(p00, c);
        s += term;
      }
      return s;
    },
    mom: function (p) { var a = p.p11 + p.p10, b = p.p11 + p.p01; return { mx: p.n * a, my: p.n * b, vx: p.n * a * (1 - a), vy: p.n * b * (1 - b), cov: p.n * (p.p11 - a * b) }; },
    sample: function (p, R) { var x = 0, y = 0, d = A.byId('bernoulli2'); for (var k = 0; k < p.n; k++) { var t = d.sample(p, R); x += t[0]; y += t[1]; } return [x, y]; },
    sampler: 'The sum of \\(n\\) independent bivariate Bernoulli pairs.',
    tex: 'P(X=x,Y=y)=\\sum_k\\frac{n!}{k!(x-k)!(y-k)!(n-x-y+k)!}p_{11}^k\\,p_{10}^{x-k}\\,p_{01}^{y-k}\\,p_{00}^{n-x-y+k}',
    support: '\\(x, y = 0, 1, \\ldots, n\\)',
    about: 'Two attributes counted on the same \\(n\\) units: how many have A, how many have B, when A and B are related.',
    facts: ['\\(X \\sim \\text{Bin}(n, p_{1\\cdot})\\) and \\(Y \\sim \\text{Bin}(n, p_{\\cdot1})\\).', '\\(\\text{Cov}(X, Y) = n(p_{11} - p_{1\\cdot}p_{\\cdot1})\\).'],
    notice: ['Put \\(p_{10} = p_{01} = 0\\): every unit has both attributes or neither, and the bars lie on the diagonal.'], history: 'Aitken and Gonin (1935).', learn: ['joint', 'binomial'] });
  disc({ id: 'bivariate-poisson', name: 'Bivariate Poisson (Holgate)', params: [P('l1', 'λ₁', 0.1, 8, 0.1, 2), P('l2', 'λ₂', 0.1, 8, 0.1, 3), P('l12', 'λ₁₂ (common part)', 0, 6, 0.1, 1)],
    range: function (p) { var a = p.l1 + p.l12, b = p.l2 + p.l12; return { x: [0, Math.ceil(a + 4.5 * Math.sqrt(a) + 2)], y: [0, Math.ceil(b + 4.5 * Math.sqrt(b) + 2)] }; },
    pmf: function (i, j, p) {
      if (i < 0 || j < 0) return 0;
      var s = 0;
      for (var k = 0; k <= Math.min(i, j); k++) {
        var lt = -(p.l1 + p.l2 + p.l12) + (i - k) * Math.log(p.l1) + (j - k) * Math.log(p.l2) - lfact(i - k) - lfact(j - k) - lfact(k);
        if (k > 0) { if (p.l12 === 0) break; lt += k * Math.log(p.l12); }
        s += Math.exp(lt);
      }
      return s;
    },
    mom: function (p) { return { mx: p.l1 + p.l12, my: p.l2 + p.l12, vx: p.l1 + p.l12, vy: p.l2 + p.l12, cov: p.l12 }; },
    sample: function (p, R) { var z = R.poisson(p.l12); return [R.poisson(p.l1) + z, R.poisson(p.l2) + z]; },
    sampler: 'Trivariate reduction: \\(X = Z_1 + Z_{12}\\), \\(Y = Z_2 + Z_{12}\\) with independent Poisson \\(Z\\)s.',
    tex: 'P(X=x,Y=y)=e^{-(\\lambda_1+\\lambda_2+\\lambda_{12})}\\sum_{k=0}^{\\min(x,y)}\\frac{\\lambda_1^{x-k}\\lambda_2^{y-k}\\lambda_{12}^k}{(x-k)!\\,(y-k)!\\,k!}',
    support: '\\(x, y = 0, 1, 2, \\ldots\\)',
    about: 'Two counts that share a common source, such as accidents of two kinds that a single event can cause together.',
    facts: ['\\(X \\sim \\text{Poisson}(\\lambda_1 + \\lambda_{12})\\).', '\\(\\text{Cov}(X, Y) = \\lambda_{12} \\ge 0\\): only positive dependence.', '\\(X + Y\\) is not Poisson unless \\(\\lambda_{12} = 0\\).'],
    notice: ['With \\(\\lambda_{12} = 0\\) the bars are the product of two Poisson rows: independence.'], history: 'Campbell (1934); Holgate (1964) gave the standard form.', learn: ['joint', 'poisson'] });
  disc({ id: 'neg-multinomial', name: 'Negative multinomial (bivariate negative binomial)', params: [P('k', 'k (shape)', 1, 10, 0.5, 3), P('p1', 'p₁', 0.02, 0.6, 0.01, 0.25), P('p2', 'p₂', 0.02, 0.6, 0.01, 0.25)],
    check: function (p) { return p.p1 + p.p2 >= 0.9 ? 'p₁ + p₂ must be below 0.9 (p₀ = 1 − p₁ − p₂ must stay away from 0).' : null; },
    range: function (p) { var p0 = 1 - p.p1 - p.p2, m = Math.max(p.k * p.p1, p.k * p.p2) / p0, s = Math.sqrt(p.k * Math.max(p.p1, p.p2) * (p0 + Math.max(p.p1, p.p2))) / p0; return { x: [0, Math.ceil(m + 5 * s + 2)], y: [0, Math.ceil(m + 5 * s + 2)] }; },
    pmf: function (i, j, p) {
      if (i < 0 || j < 0) return 0;
      var p0 = 1 - p.p1 - p.p2;
      return Math.exp(lgamma(p.k + i + j) - lgamma(p.k) - lfact(i) - lfact(j) + p.k * Math.log(p0) + i * Math.log(p.p1) + j * Math.log(p.p2));
    },
    mom: function (p) { var p0 = 1 - p.p1 - p.p2; return { mx: p.k * p.p1 / p0, my: p.k * p.p2 / p0, vx: p.k * p.p1 * (p0 + p.p1) / (p0 * p0), vy: p.k * p.p2 * (p0 + p.p2) / (p0 * p0), cov: p.k * p.p1 * p.p2 / (p0 * p0) }; },
    sample: function (p, R) { var p0 = 1 - p.p1 - p.p2, g = R.gamma(p.k); return [R.poisson(g * p.p1 / p0), R.poisson(g * p.p2 / p0)]; },
    sampler: 'A gamma–Poisson mixture: \\(G \\sim \\text{Gamma}(k, 1)\\), then independent Poisson counts with means \\(Gp_1/p_0\\) and \\(Gp_2/p_0\\).',
    tex: 'P(X=x,Y=y)=\\frac{\\Gamma(k+x+y)}{\\Gamma(k)\\,x!\\,y!}\\,p_0^kp_1^xp_2^y,\\quad p_0=1-p_1-p_2',
    support: '\\(x, y = 0, 1, 2, \\ldots\\)',
    about: 'Counts in two categories before the \\(k\\)th outcome of a third; or, equally, two Poisson counts sharing a random gamma rate. Over-dispersed and positively correlated.',
    facts: ['Each marginal is negative binomial.', '\\(\\text{Cov}(X, Y) = kp_1p_2/p_0^2 > 0\\).', '\\(X + Y\\) is negative binomial.'],
    notice: ['Lower \\(k\\): the shared random rate varies more and the correlation grows.'], history: 'Bates and Neyman (1952), for accident proneness.', learn: ['joint', 'negbin'] });
  disc({ id: 'bivariate-hypergeometric', name: 'Bivariate hypergeometric', params: [P('N1', 'N₁ (items of type 1)', 1, 25, 1, 10, 'int'), P('N2', 'N₂ (items of type 2)', 1, 25, 1, 8, 'int'), P('N3', 'N₃ (items of type 3)', 1, 25, 1, 12, 'int'), P('n', 'n (drawn without replacement)', 1, 30, 1, 10, 'int')],
    check: function (p) { return p.n > p.N1 + p.N2 + p.N3 ? 'n cannot exceed N₁ + N₂ + N₃.' : null; },
    range: function (p) { return { x: [0, Math.min(p.n, p.N1)], y: [0, Math.min(p.n, p.N2)] }; },
    pmf: function (i, j, p) {
      var r = p.n - i - j;
      if (i < 0 || j < 0 || r < 0 || i > p.N1 || j > p.N2 || r > p.N3) return 0;
      var lc = function (a, b) { return lfact(a) - lfact(b) - lfact(a - b); };
      return Math.exp(lc(p.N1, i) + lc(p.N2, j) + lc(p.N3, r) - lc(p.N1 + p.N2 + p.N3, p.n));
    },
    mom: function (p) {
      var N = p.N1 + p.N2 + p.N3, f = p.n * (N - p.n) / (N * N * (N - 1 || 1));
      return { mx: p.n * p.N1 / N, my: p.n * p.N2 / N, vx: f * p.N1 * (N - p.N1), vy: f * p.N2 * (N - p.N2), cov: -f * p.N1 * p.N2 };
    },
    sample: function (p, R) {
      var a = p.N1, b = p.N2, c = p.N3, x = 0, y = 0;
      for (var k = 0; k < p.n; k++) { var u = R.u() * (a + b + c); if (u < a) { a--; x++; } else if (u < a + b) { b--; y++; } else c--; }
      return [x, y];
    },
    sampler: 'Draw \\(n\\) items one by one without replacement from an urn of \\(N_1 + N_2 + N_3\\).',
    tex: 'P(X=x,Y=y)=\\frac{\\binom{N_1}{x}\\binom{N_2}{y}\\binom{N_3}{n-x-y}}{\\binom{N_1+N_2+N_3}{n}}',
    support: '\\(x \\le N_1,\\ y \\le N_2,\\ n - x - y \\le N_3\\)',
    about: 'Counts of two types in a sample drawn without replacement: the finite-population version of the trinomial.',
    facts: ['Each marginal is hypergeometric.', 'The covariance is the trinomial one times the finite population correction \\(\\frac{N-n}{N-1}\\).'],
    notice: ['Increase all the \\(N_i\\) with \\(n\\) fixed: the bars approach the trinomial with \\(p_i = N_i/N\\).'], history: 'Sampling inspection of lots with several kinds of defect.', learn: ['joint', 'hyper'] });
  disc({ id: 'bivariate-geometric', name: 'Bivariate geometric (Marshall–Olkin type)', params: [P('q1', 'q₁ (survival chance of X alone)', 0.3, 0.97, 0.01, 0.8), P('q2', 'q₂ (survival chance of Y alone)', 0.3, 0.97, 0.01, 0.85), P('q12', 'q₁₂ (no common shock)', 0.3, 1, 0.01, 0.9)],
    range: function (p) { var a = p.q1 * p.q12, b = p.q2 * p.q12; return { x: [0, Math.ceil(Math.log(0.003) / Math.log(a))], y: [0, Math.ceil(Math.log(0.003) / Math.log(b))] }; },
    surv: function (i, j, p) { if (i < 0) i = -1; if (j < 0) j = -1; return Math.pow(p.q1, i + 1) * Math.pow(p.q2, j + 1) * Math.pow(p.q12, Math.max(i, j) + 1); },
    pmf: function (i, j, p) {
      if (i < 0 || j < 0) return 0;
      var s = function (a, b) { return Math.pow(p.q1, Math.max(a, 0)) * Math.pow(p.q2, Math.max(b, 0)) * Math.pow(p.q12, Math.max(a, b, 0)); };
      return s(i, j) - s(i + 1, j) - s(i, j + 1) + s(i + 1, j + 1);
    },
    mom: function (p) {
      var a = p.q1 * p.q12, b = p.q2 * p.q12, mx = a / (1 - a), my = b / (1 - b);
      var c = p.q1 * p.q2 * p.q12, exy = 0;
      // E(XY) = Σ_{i,j ≥ 1} P(X ≥ i, Y ≥ j)
      for (var i = 1; i < 2000; i++) { var t = 0; for (var j = 1; j < 2000; j++) { var v = Math.pow(p.q1, i) * Math.pow(p.q2, j) * Math.pow(p.q12, Math.max(i, j)); t += v; if (v < 1e-16) break; } exy += t; if (t < 1e-16) break; }
      return { mx: mx, my: my, vx: a / ((1 - a) * (1 - a)), vy: b / ((1 - b) * (1 - b)), cov: exy - mx * my };
    },
    sample: function (p, R) {
      var g = function (q) { return Math.floor(Math.log(R.u()) / Math.log(q)); };
      var t1 = g(p.q1), t2 = g(p.q2), t3 = p.q12 < 1 ? g(p.q12) : Infinity;
      return [Math.min(t1, t3), Math.min(t2, t3)];
    },
    sampler: 'Three independent geometric shock times: \\(X = \\min(T_1, T_{12})\\), \\(Y = \\min(T_2, T_{12})\\).',
    tex: 'P(X\\ge x,\\,Y\\ge y)=q_1^{x}\\,q_2^{y}\\,q_{12}^{\\max(x,y)},\\quad x,y=0,1,2,\\ldots',
    support: '\\(x, y = 0, 1, 2, \\ldots\\)',
    about: 'The discrete-time version of the Marshall–Olkin exponential: two devices fail from their own shocks or a common one, checked once a day.',
    facts: ['Marginals are geometric: \\(P(X \\ge x) = (q_1q_{12})^x\\).', 'It keeps the lack-of-memory property in two dimensions.', 'Extra probability sits on the diagonal \\(x = y\\) when \\(q_{12} < 1\\).'],
    notice: ['Lower \\(q_{12}\\): the bars on the diagonal stand out above their neighbours.'], history: 'Basu and Dhar (1995); Marshall and Olkin (1967) in continuous time.', learn: ['joint', 'geometric'] });
  disc({ id: 'log-series', name: 'Bivariate logarithmic series', params: [P('t1', 'θ₁', 0.02, 0.6, 0.01, 0.3), P('t2', 'θ₂', 0.02, 0.6, 0.01, 0.4)],
    check: function (p) { return p.t1 + p.t2 >= 0.95 ? 'θ₁ + θ₂ must be below 0.95.' : null; },
    range: function (p) { var m = Math.ceil(Math.log(1e-4) / Math.log(p.t1 + p.t2)) + 1; return { x: [0, m], y: [0, m] }; },
    pmf: function (i, j, p) {
      if (i < 0 || j < 0 || i + j === 0) return 0;
      return Math.exp(lgamma(i + j) - lfact(i) - lfact(j) + (i ? i * Math.log(p.t1) : 0) + (j ? j * Math.log(p.t2) : 0)) / (-Math.log(1 - p.t1 - p.t2));
    },
    mom: function (p) {
      var t = p.t1 + p.t2, L = -Math.log(1 - t), m = t / ((1 - t) * L), ex2 = t / ((1 - t) * (1 - t) * L);
      var mx = p.t1 / t * m, my = p.t2 / t * m;
      // E(X²) etc. from the sum S = X + Y (log-series) and X | S ~ Bin(S, θ₁/θ)
      var w = p.t1 / t, vS = ex2 - m * m;
      var vx = w * (1 - w) * m + w * w * vS, vy = (1 - w) * w * m + (1 - w) * (1 - w) * vS, cov = -w * (1 - w) * m + w * (1 - w) * vS;
      return { mx: mx, my: my, vx: vx, vy: vy, cov: cov };
    },
    sample: function (p, R) {
      var t = p.t1 + p.t2, L = -Math.log(1 - t), u = R.u(), k = 1, pk = t / L, c = pk;
      while (u > c && k < 10000) { pk *= t * k / (k + 1); k++; c += pk; }
      var x = R.binom(k, p.t1 / t);
      return [x, k - x];
    },
    sampler: 'The total \\(S = X + Y\\) from the logarithmic series law with parameter \\(\\theta_1 + \\theta_2\\), then \\(X \\mid S \\sim \\text{Bin}(S, \\theta_1/(\\theta_1+\\theta_2))\\).',
    tex: 'P(X=x,Y=y)=\\frac{\\Gamma(x+y)}{x!\\,y!}\\cdot\\frac{\\theta_1^x\\theta_2^y}{-\\ln(1-\\theta_1-\\theta_2)},\\quad x+y\\ge1',
    support: '\\(x, y = 0, 1, \\ldots;\\ (x, y) \\ne (0, 0)\\)',
    about: 'Counts of two kinds of species or items when the total follows Fisher\u2019s logarithmic series; the cell \\((0, 0)\\) is empty.',
    facts: ['\\(X + Y\\) has the univariate logarithmic series law.', 'Given the total, the split is binomial.', 'The marginals are not logarithmic series (\\(X = 0\\) is possible).'],
    notice: ['The bar at the origin is missing: the total is at least 1.'], history: 'Patil and Bildikar (1967), extending Fisher (1943).', learn: ['joint'] });
  disc({ id: 'discrete-uniform', name: 'Bivariate discrete uniform', params: [P('a', 'a (largest value of X)', 1, 12, 1, 5, 'int'), P('b', 'b (largest value of Y)', 1, 12, 1, 4, 'int')],
    range: function (p) { return { x: [0, p.a], y: [0, p.b] }; },
    pmf: function (i, j, p) { return (i >= 0 && j >= 0 && i <= p.a && j <= p.b) ? 1 / ((p.a + 1) * (p.b + 1)) : 0; },
    mom: function (p) { return { mx: p.a / 2, my: p.b / 2, vx: p.a * (p.a + 2) / 12, vy: p.b * (p.b + 2) / 12, cov: 0 }; },
    sample: function (p, R) { return [Math.floor(R.u() * (p.a + 1)), Math.floor(R.u() * (p.b + 1))]; },
    sampler: 'Each coordinate uniform on its own range, independently.',
    tex: 'P(X=x,Y=y)=\\frac{1}{(a+1)(b+1)},\\quad x=0,\\ldots,a;\\ y=0,\\ldots,b',
    support: '\\(\\{0, \\ldots, a\\} \\times \\{0, \\ldots, b\\}\\)',
    about: 'Every point of a rectangular grid equally likely, as for two independent fair dice.',
    facts: ['\\(X\\) and \\(Y\\) are independent discrete uniforms.', '\\(V(X) = a(a+2)/12\\).'],
    notice: ['A flat block of bars: the simplest case to check the summary measures by hand.'], history: 'Two dice, the oldest example in probability.', learn: ['joint', 'duniform'] });

  /* ---------------- J. Trivariate ---------------- */
  function tri(o) { o.group = 'trivariate'; add(o); }
  var NORM3 = function () {
    return [P('s1', 'σ₁', 0.3, 3, 0.1, 1), P('s2', 'σ₂', 0.3, 3, 0.1, 1), P('s3', 'σ₃', 0.3, 3, 0.1, 1),
      P('r12', 'ρ₁₂', -0.9, 0.9, 0.05, 0.5), P('r13', 'ρ₁₃', -0.9, 0.9, 0.05, 0.3), P('r23', 'ρ₂₃', -0.9, 0.9, 0.05, 0.2)];
  };
  function sig3(p) {
    var s = [p.s1, p.s2, p.s3], r = [[1, p.r12, p.r13], [p.r12, 1, p.r23], [p.r13, p.r23, 1]];
    return r.map(function (row, i) { return row.map(function (v, j) { return v * s[i] * s[j]; }); });
  }
  function det3(m) { return m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]); }
  function chol3(m) {
    var L = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
    for (var i = 0; i < 3; i++) for (var j = 0; j <= i; j++) {
      var s = m[i][j];
      for (var k = 0; k < j; k++) s -= L[i][k] * L[j][k];
      L[i][j] = i === j ? Math.sqrt(s) : s / L[j][j];
    }
    return L;
  }
  var CORR3 = function (p) { return det3([[1, p.r12, p.r13], [p.r12, 1, p.r23], [p.r13, p.r23, 1]]) > 1e-6 ? null : 'These three correlations are not possible together: the correlation matrix must be positive definite.'; };
  function quad3(x, y, z, Si) { var v = [x, y, z], q = 0; for (var i = 0; i < 3; i++) for (var j = 0; j < 3; j++) q += v[i] * Si[i][j] * v[j]; return q; }
  tri({ id: 'tri-normal', name: 'Trivariate normal', kind: 'c3', params: NORM3(), check: CORR3,
    range: function (p) { return { x: [-3.2 * p.s1, 3.2 * p.s1], y: [-3.2 * p.s2, 3.2 * p.s2], z: [-3.2 * p.s3, 3.2 * p.s3] }; },
    prep: function (p) { var Sg = sig3(p); return { S: Sg, Si: S.invertMatrix(Sg), det: det3(Sg), L: chol3(Sg) }; },
    pdf3: function (x, y, z, p, c) { return Math.exp(-0.5 * quad3(x, y, z, c.Si)) / (Math.pow(2 * PI, 1.5) * Math.sqrt(c.det)); },
    mom3: function (p, c) { return { m: [0, 0, 0], S: c.S }; },
    sample: function (p, R, c) { var z = [R.norm(), R.norm(), R.norm()], L = c.L; return [L[0][0] * z[0], L[1][0] * z[0] + L[1][1] * z[1], L[2][0] * z[0] + L[2][1] * z[1] + L[2][2] * z[2]]; },
    sampler: '\\(\\mathbf X = L\\mathbf Z\\), with \\(LL^\\top = \\Sigma\\) the Cholesky factor and \\(\\mathbf Z\\) three independent \\(N(0, 1)\\).',
    tex: 'f(\\mathbf x)=\\frac{1}{(2\\pi)^{3/2}|\\Sigma|^{1/2}}\\exp\\left\\{-\\tfrac12\\mathbf x^\\top\\Sigma^{-1}\\mathbf x\\right\\}',
    support: 'all of three-dimensional space (centred at 0)',
    about: 'Three jointly normal variables. The surfaces of equal density are nested ellipsoids.',
    facts: ['Every pair is bivariate normal; every slice \\(z = c\\) is a bivariate normal shape.', 'The partial correlation \\(\\rho_{12\\cdot3} = \\frac{\\rho_{12} - \\rho_{13}\\rho_{23}}{\\sqrt{(1-\\rho_{13}^2)(1-\\rho_{23}^2)}}\\) is the correlation of \\(X_1, X_2\\) given \\(X_3\\).', 'Not every triple of correlations is possible: \\(\\Sigma\\) must be positive definite.'],
    notice: ['Move the slice: the shape of the section stays the same while its centre slides, because the conditional covariance does not depend on \\(c\\).'],
    history: 'The general multivariate normal was set out by Edgeworth (1892) and Pearson (1896).', learn: ['mvn', 'partial'] });
  tri({ id: 'tri-t', name: 'Trivariate Student t', kind: 'c3', params: NORM3().concat([P('nu', 'ν (degrees of freedom)', 3, 30, 0.5, 5)]), check: CORR3,
    range: function (p) { return { x: [-4.5 * p.s1, 4.5 * p.s1], y: [-4.5 * p.s2, 4.5 * p.s2], z: [-4.5 * p.s3, 4.5 * p.s3] }; },
    prep: function (p) { var Sg = sig3(p); return { S: Sg, Si: S.invertMatrix(Sg), det: det3(Sg), L: chol3(Sg) }; },
    pdf3: function (x, y, z, p, c) { var nu = p.nu; return Math.exp(lgamma((nu + 3) / 2) - lgamma(nu / 2)) / (Math.pow(nu * PI, 1.5) * Math.sqrt(c.det)) * Math.pow(1 + quad3(x, y, z, c.Si) / nu, -(nu + 3) / 2); },
    mom3: function (p, c) { var f = p.nu / (p.nu - 2); return { m: [0, 0, 0], S: c.S.map(function (r) { return r.map(function (v) { return f * v; }); }) }; },
    sample: function (p, R, c) { var z = [R.norm(), R.norm(), R.norm()], L = c.L, w = Math.sqrt(p.nu / (2 * R.gamma(p.nu / 2))); return [w * L[0][0] * z[0], w * (L[1][0] * z[0] + L[1][1] * z[1]), w * (L[2][0] * z[0] + L[2][1] * z[1] + L[2][2] * z[2])]; },
    sampler: 'A trivariate normal vector divided by \\(\\sqrt{W/\\nu}\\), \\(W \\sim \\chi^2_\\nu\\).',
    tex: 'f(\\mathbf x)=\\frac{\\Gamma\\left(\\frac{\\nu+3}{2}\\right)}{\\Gamma\\left(\\frac\\nu2\\right)(\\nu\\pi)^{3/2}|\\Sigma|^{1/2}}\\left[1+\\frac{\\mathbf x^\\top\\Sigma^{-1}\\mathbf x}{\\nu}\\right]^{-(\\nu+3)/2}',
    support: 'all of three-dimensional space',
    about: 'Ellipsoidal like the normal, with heavier tails shared by all three variables.',
    facts: ['Covariance \\(\\frac{\\nu}{\\nu-2}\\Sigma\\).', 'Every pair is a bivariate \\(t\\) with the same \\(\\nu\\).'],
    notice: ['The outer isosurface spreads much further than for the normal with the same \\(\\Sigma\\).'], history: 'Dunnett and Sobel (1954).', learn: ['mvn', 'tdist'] });
  tri({ id: 'tri-dirichlet', name: 'Dirichlet (trivariate)', kind: 'c3', params: [P('a1', 'α₁', 1, 8, 0.1, 2), P('a2', 'α₂', 1, 8, 0.1, 2), P('a3', 'α₃', 1, 8, 0.1, 3), P('a4', 'α₄ (for 1 − X − Y − Z)', 1, 8, 0.1, 3)],
    range: function () { return { x: [0, 1], y: [0, 1], z: [0, 1] }; },
    prep: function (p) { return { c: lgamma(p.a1 + p.a2 + p.a3 + p.a4) - lgamma(p.a1) - lgamma(p.a2) - lgamma(p.a3) - lgamma(p.a4) }; },
    pdf3: function (x, y, z, p, c) { var w = 1 - x - y - z; if (x <= 0 || y <= 0 || z <= 0 || w <= 0) return 0; return Math.exp(c.c + (p.a1 - 1) * Math.log(x) + (p.a2 - 1) * Math.log(y) + (p.a3 - 1) * Math.log(z) + (p.a4 - 1) * Math.log(w)); },
    mom3: function (p) {
      var a = [p.a1, p.a2, p.a3], s = p.a1 + p.a2 + p.a3 + p.a4, d = s * s * (s + 1);
      return { m: a.map(function (v) { return v / s; }), S: a.map(function (ai, i) { return a.map(function (aj, j) { return i === j ? ai * (s - ai) / d : -ai * aj / d; }); }) };
    },
    sample: function (p, R) { var g = [R.gamma(p.a1), R.gamma(p.a2), R.gamma(p.a3), R.gamma(p.a4)], s = g[0] + g[1] + g[2] + g[3]; return [g[0] / s, g[1] / s, g[2] / s]; },
    sampler: 'Four independent gamma variables, each divided by their sum.',
    tex: 'f(x,y,z)=\\frac{\\Gamma(\\sum\\alpha_i)}{\\prod\\Gamma(\\alpha_i)}x^{\\alpha_1-1}y^{\\alpha_2-1}z^{\\alpha_3-1}(1-x-y-z)^{\\alpha_4-1}',
    support: 'the simplex \\(x, y, z > 0,\\ x + y + z < 1\\)',
    about: 'Shares of a whole split four ways, shown for the first three shares.',
    facts: ['Every pair of shares (with the rest lumped) is a bivariate Dirichlet.', 'All covariances are negative.'],
    notice: ['The isosurfaces stay inside the corner pyramid \\(x + y + z < 1\\).'], history: 'Conjugate prior for the multinomial.', learn: ['dirichlet', 'joint'] });
  tri({ id: 'tri-multinomial', name: 'Multinomial (four categories)', kind: 'd3', params: [P('n', 'n (trials)', 1, 15, 1, 8, 'int'), P('p1', 'p₁', 0.02, 0.9, 0.01, 0.25), P('p2', 'p₂', 0.02, 0.9, 0.01, 0.25), P('p3', 'p₃', 0.02, 0.9, 0.01, 0.25)],
    check: function (p) { return p.p1 + p.p2 + p.p3 >= 1 ? 'p₁ + p₂ + p₃ must be less than 1.' : null; },
    range: function (p) { return { x: [0, p.n], y: [0, p.n], z: [0, p.n] }; },
    pmf3: function (i, j, k, p) {
      var r = p.n - i - j - k;
      if (i < 0 || j < 0 || k < 0 || r < 0) return 0;
      return Math.exp(lfact(p.n) - lfact(i) - lfact(j) - lfact(k) - lfact(r) + i * Math.log(p.p1) + j * Math.log(p.p2) + k * Math.log(p.p3) + r * Math.log(1 - p.p1 - p.p2 - p.p3));
    },
    mom3: function (p) { var q = [p.p1, p.p2, p.p3]; return { m: q.map(function (v) { return p.n * v; }), S: q.map(function (a, i) { return q.map(function (b, j) { return i === j ? p.n * a * (1 - a) : -p.n * a * b; }); }) }; },
    sample: function (p, R) { var c = [0, 0, 0]; for (var t = 0; t < p.n; t++) { var u = R.u(); if (u < p.p1) c[0]++; else if (u < p.p1 + p.p2) c[1]++; else if (u < p.p1 + p.p2 + p.p3) c[2]++; } return c; },
    sampler: '\\(n\\) independent trials, each falling in one of four categories.',
    tex: 'P(x,y,z)=\\frac{n!}{x!\\,y!\\,z!\\,(n-x-y-z)!}p_1^xp_2^yp_3^z(1-p_1-p_2-p_3)^{n-x-y-z}',
    support: 'whole numbers with \\(x + y + z \\le n\\)',
    about: 'Counts in three of four categories; the fourth is what is left.',
    facts: ['Each count is binomial; \\(\\text{Cov}(X_i, X_j) = -np_ip_j\\).', 'Any two counts are jointly trinomial-type (with the rest lumped).'],
    notice: ['The points fill a tetrahedron; the largest sit near \\(n(p_1, p_2, p_3)\\).'], history: 'The law behind the chi-square goodness-of-fit test.', learn: ['multinomial'] });
  tri({ id: 'tri-poisson', name: 'Trivariate Poisson (common shock)', kind: 'd3', params: [P('l1', 'λ₁', 0.2, 5, 0.1, 1.5), P('l2', 'λ₂', 0.2, 5, 0.1, 1.5), P('l3', 'λ₃', 0.2, 5, 0.1, 1.5), P('l0', 'λ₀ (shared by all three)', 0, 4, 0.1, 1)],
    range: function (p) { var m = Math.max(p.l1, p.l2, p.l3) + p.l0; return { x: [0, Math.ceil(m + 4 * Math.sqrt(m) + 1)], y: [0, Math.ceil(m + 4 * Math.sqrt(m) + 1)], z: [0, Math.ceil(m + 4 * Math.sqrt(m) + 1)] }; },
    pmf3: function (i, j, k, p) {
      if (i < 0 || j < 0 || k < 0) return 0;
      var s = 0, lp = function (n, l) { return n === 0 ? -l : -l + n * Math.log(l) - lfact(n); };
      for (var t = 0; t <= Math.min(i, j, k); t++) {
        if (t > 0 && p.l0 === 0) break;
        s += Math.exp(lp(t, p.l0) + lp(i - t, p.l1) + lp(j - t, p.l2) + lp(k - t, p.l3));
      }
      return s;
    },
    mom3: function (p) { var l = [p.l1, p.l2, p.l3]; return { m: l.map(function (v) { return v + p.l0; }), S: l.map(function (a, i) { return l.map(function (b, j) { return i === j ? a + p.l0 : p.l0; }); }) }; },
    sample: function (p, R) { var z = R.poisson(p.l0); return [R.poisson(p.l1) + z, R.poisson(p.l2) + z, R.poisson(p.l3) + z]; },
    sampler: '\\(X_i = Z_i + Z_0\\) with four independent Poisson variables.',
    tex: 'X_i=Z_i+Z_0,\\quad Z_0\\sim\\text{Poisson}(\\lambda_0),\\ Z_i\\sim\\text{Poisson}(\\lambda_i)',
    support: 'whole numbers \\(x, y, z \\ge 0\\)',
    about: 'Three counts sharing one common source.',
    facts: ['Each count is Poisson with mean \\(\\lambda_i + \\lambda_0\\).', 'Every covariance equals \\(\\lambda_0\\).'],
    notice: ['With \\(\\lambda_0 = 0\\) the three counts are independent.'], history: 'A direct extension of the bivariate Poisson.', learn: ['poisson'] });

  /* Families, in the order the page lists them */
  A.GROUPS = [
    ['elliptical', 'Normal and elliptical', 'Elliptical contours: the normal and its heavier-tailed relatives.'],
    ['skewed', 'Skewed and transformed', 'Normal laws made skewed or positive by a factor or a transformation.'],
    ['lifetime', 'Exponential lifetimes', 'Two lifetimes with different ways of depending on each other.'],
    ['gamma', 'Gamma and chi-square', 'Totals, sums of squares and shared components.'],
    ['bounded', 'Pareto, beta and bounded supports', 'Heavy tails, proportions and laws on bounded regions.'],
    ['logistic', 'Logistic', 'Logistic marginals.'],
    ['bayes', 'Bayesian', 'A conjugate prior for a normal mean and precision.'],
    ['copula', 'Copulas', 'Pure dependence: uniform marginals, so only the way the variables move together is shown.'],
    ['discrete', 'Discrete', 'Pairs of counts: drawn as bars.'],
    ['trivariate', 'Trivariate', 'Three variables: nested surfaces of equal density and a movable slice.']
  ];
  A.list = D;
  A.byId = function (id) { for (var i = 0; i < D.length; i++) if (D[i].id === id) return D[i]; return null; };

  /* ------------------------------------------------------------------ */
  /* Shared computations on any bivariate law                            */
  /* ------------------------------------------------------------------ */

  /* A grid of density values (continuous) or probabilities (discrete). */
  A.grid = function (d, p, n, rng) {
    var r = rng || d.range(p), xs = [], ys = [], z = [], i, j;
    if (d.kind === 'd') {
      for (i = r.x[0]; i <= r.x[1]; i++) xs.push(i);
      for (j = r.y[0]; j <= r.y[1]; j++) ys.push(j);
      for (j = 0; j < ys.length; j++) { z.push([]); for (i = 0; i < xs.length; i++) z[j].push(d.pmf(xs[i], ys[j], p)); }
      return { x: xs, y: ys, z: z, hx: 1, hy: 1 };
    }
    var hx = (r.x[1] - r.x[0]) / n, hy = (r.y[1] - r.y[0]) / n;
    for (i = 0; i < n; i++) xs.push(r.x[0] + (i + 0.5) * hx);
    for (j = 0; j < n; j++) ys.push(r.y[0] + (j + 0.5) * hy);
    for (j = 0; j < n; j++) { z.push([]); for (i = 0; i < n; i++) z[j].push(d.pdf(xs[i], ys[j], p)); }
    return { x: xs, y: ys, z: z, hx: hx, hy: hy };
  };

  /* Moments by summing over a grid (midpoint rule; exact sums for discrete laws). */
  A.numMoments = function (g) {
    var m0 = 0, mx = 0, my = 0, xx = 0, yy = 0, xy = 0, w = g.hx * g.hy;
    for (var j = 0; j < g.y.length; j++) for (var i = 0; i < g.x.length; i++) {
      var f = g.z[j][i] * w, x = g.x[i], y = g.y[j];
      m0 += f; mx += f * x; my += f * y; xx += f * x * x; yy += f * y * y; xy += f * x * y;
    }
    mx /= m0; my /= m0;
    return { mass: m0, mx: mx, my: my, vx: xx / m0 - mx * mx, vy: yy / m0 - my * my, cov: xy / m0 - mx * my };
  };

  /* Marginal densities (or probabilities) along each axis, from the grid. */
  A.marginals = function (g) {
    var fx = g.x.map(function () { return 0; }), fy = g.y.map(function () { return 0; });
    for (var j = 0; j < g.y.length; j++) for (var i = 0; i < g.x.length; i++) { fx[i] += g.z[j][i] * g.hy; fy[j] += g.z[j][i] * g.hx; }
    return { fx: fx, fy: fy };
  };

  /* The window used for sums and integrals: the drawing range, widened where the law has more probability
     beyond it (far wider for heavy-tailed laws). An edge is kept where the density is zero just outside it
     (the support ends there). */
  A.window = function (d, p, k) {
    var r = d.range(p);
    if (d.copula) return { x: [0, 1], y: [0, 1] };
    if (d.kind === 'd') {
      var m = k || 4;
      return { x: [r.x[0], r.x[0] + (r.x[1] - r.x[0] + 1) * m], y: [r.y[0], r.y[0] + (r.y[1] - r.y[0] + 1) * m] };
    }
    var K = k || (d.heavy ? 1e5 : 6), wx = r.x[1] - r.x[0], wy = r.y[1] - r.y[0], T = [0.1, 0.3, 0.5, 0.7, 0.9];
    function zero(f) { return T.every(function (t) { return f(t) === 0; }); }
    var xl = zero(function (t) { return d.pdf(r.x[0] - 1e-9, r.y[0] + t * wy, p); }),
      xh = zero(function (t) { return d.pdf(r.x[1] + 1e-9, r.y[0] + t * wy, p); }),
      yl = zero(function (t) { return d.pdf(r.x[0] + t * wx, r.y[0] - 1e-9, p); }),
      yh = zero(function (t) { return d.pdf(r.x[0] + t * wx, r.y[1] + 1e-9, p); });
    return { x: [xl ? r.x[0] : r.x[0] - K * wx, xh ? r.x[1] : r.x[1] + K * wx],
      y: [yl ? r.y[0] : r.y[0] - K * wy, yh ? r.y[1] : r.y[1] + K * wy] };
  };
  /* Break points along one axis: the range's edges, then (for heavy tails) points spaced geometrically outwards. */
  function axisBreaks(lo, hi, heavy) {
    var w = hi - lo, out = [lo, hi];
    [1, 3, 10, 30, 100, 300, 1000, 3000, 1e4, 3e4].forEach(function (k) { if (heavy || k === 1 || k === 3) out.push(lo - k * w, hi + k * w); });
    return out;
  }

  /* Gauss–Legendre nodes and weights on [a, b], on pieces split at the break points. */
  var GLX = [-0.9739065285171717, -0.8650633666889845, -0.6794095682990244, -0.4333953941292472, -0.1488743389816312,
    0.1488743389816312, 0.4333953941292472, 0.6794095682990244, 0.8650633666889845, 0.9739065285171717];
  var GLW = [0.0666713443086881, 0.1494513491505806, 0.2190863625159820, 0.2692667193099963, 0.2955242247147529,
    0.2955242247147529, 0.2692667193099963, 0.2190863625159820, 0.1494513491505806, 0.0666713443086881];
  function glNodes(a, b, breaks, pieces) {
    var t = [], w = [];
    if (!(b > a)) return { t: t, w: w };
    var cuts = [a];
    (breaks || []).forEach(function (c) { if (c > a && c < b) cuts.push(c); });
    cuts.push(b); cuts.sort(function (u, v) { return u - v; });
    // On each piece x = lo + L g(s), with g(s) = 10s³ − 15s⁴ + 6s⁵: the nodes crowd towards the ends, which
    // turns a power-law edge (x − lo)^α into a smooth function of s, so Gauss–Legendre keeps its accuracy.
    for (var c = 0; c + 1 < cuts.length; c++) {
      var lo = cuts[c], L = cuts[c + 1] - lo, n = pieces || 16, h = 1 / n;
      if (!(L > 0)) continue;
      for (var i = 0; i < n; i++) {
        var mid = (i + 0.5) * h;
        for (var j = 0; j < 10; j++) {
          var sv = mid + 0.5 * h * GLX[j], g = sv * sv * sv * (10 - 15 * sv + 6 * sv * sv), dg = 30 * sv * sv * (1 - sv) * (1 - sv);
          t.push(lo + L * g); w.push(GLW[j] * 0.5 * h * L * dg);
        }
      }
    }
    return { t: t, w: w };
  }
  function integrate1(g, a, b, breaks, pieces) {
    var q = glNodes(a, b, breaks, pieces), s = 0;
    for (var i = 0; i < q.t.length; i++) s += q.w[i] * g(q.t[i]);
    return s;
  }
  A.integrate1 = integrate1;

  /* Double integral of f(x, y) h(x, y) over the window, with y restricted to yint(x) when given.
     hs is a list of functions h; returns one integral per h. */
  function integrate2(d, p, hs, yint, xr, xbExtra) {
    var W = A.window(d, p), r = d.range(p);
    var CB = [1e-4, 1e-3, 0.01, 0.05, 0.2, 0.5, 0.8, 0.95, 0.99, 0.999, 0.9999];   // copulas: corners can hold sharp peaks
    var xb = (d.copula ? CB : axisBreaks(r.x[0], r.x[1], d.heavy)).concat(d.xbreaks ? d.xbreaks(p) : [], xbExtra || []);
    var yb0 = d.copula ? CB : axisBreaks(r.y[0], r.y[1], d.heavy);
    var x0 = xr ? Math.max(xr[0], W.x[0]) : W.x[0], x1 = xr ? Math.min(xr[1], W.x[1]) : W.x[1];
    var X = glNodes(x0, x1, xb, 8), out = hs.map(function () { return 0; });
    for (var i = 0; i < X.t.length; i++) {
      var x = X.t[i], lo = W.y[0], hi = W.y[1];
      if (yint) { var I = yint(x); if (!I) continue; lo = Math.max(lo, I[0]); hi = Math.min(hi, I[1]); }
      var Y = glNodes(lo, hi, yb0.concat(d.ybreaks ? d.ybreaks(x, p) : [], d.copula ? [x] : []), 8);
      for (var j = 0; j < Y.t.length; j++) {
        var f = d.pdf(x, Y.t[j], p) * X.w[i] * Y.w[j];
        if (!f) continue;
        for (var k = 0; k < hs.length; k++) out[k] += f * hs[k](x, Y.t[j]);
      }
    }
    return out;
  }

  /* Marginal density (or probability) of X at x = t (axis 'x') or of Y at y = t (axis 'y'),
     by integrating (summing) over the other variable on the whole window. A line of probability
     (Marshall–Olkin) is not included: the page says so. */
  A.marginal = function (d, p, axis, t) {
    var W = A.window(d, p), r = d.range(p), s = 0, k;
    if (d.kind === 'd') {
      if (axis === 'x') for (k = W.y[0]; k <= W.y[1]; k++) s += d.pmf(t, k, p);
      else for (k = W.x[0]; k <= W.x[1]; k++) s += d.pmf(k, t, p);
      return s;
    }
    var CB = [1e-4, 1e-3, 0.01, 0.05, 0.2, 0.5, 0.8, 0.95, 0.99, 0.999, 0.9999];
    if (axis === 'x') {
      var yb = (d.copula ? CB : axisBreaks(r.y[0], r.y[1], d.heavy)).concat(d.ybreaks ? d.ybreaks(t, p) : [], [t]);
      return integrate1(function (y) { return d.pdf(t, y, p); }, W.y[0], W.y[1], yb, 8);
    }
    var xb = (d.copula ? CB : axisBreaks(r.x[0], r.x[1], d.heavy)).concat(d.xbreaks ? d.xbreaks(p) : [], [t]);
    return integrate1(function (x) { return d.pdf(x, t, p); }, W.x[0], W.x[1], xb, 8);
  };

  /* Moments by numerical integration (continuous) or summation (discrete); for checking the closed forms. */
  A.moments = function (d, p) {
    var m;
    if (d.kind === 'd') {
      var W = A.window(d, p); m = [0, 0, 0, 0, 0, 0];
      for (var i = W.x[0]; i <= W.x[1]; i++) for (var j = W.y[0]; j <= W.y[1]; j++) {
        var q = d.pmf(i, j, p); m[0] += q; m[1] += q * i; m[2] += q * j; m[3] += q * i * i; m[4] += q * j * j; m[5] += q * i * j;
      }
    } else {
      m = integrate2(d, p, [function () { return 1; }, function (x) { return x; }, function (x, y) { return y; },
        function (x) { return x * x; }, function (x, y) { return y * y; }, function (x, y) { return x * y; }]);
    }
    var mx = m[1] / m[0], my = m[2] / m[0];
    return { mass: m[0], mx: mx, my: my, vx: m[3] / m[0] - mx * mx, vy: m[4] / m[0] - my * my, cov: m[5] / m[0] - mx * my };
  };

  /* f(y | X = x0) (along = 'y') or f(x | Y = y0) (along = 'x'). The curve is drawn over the range; its
     total, mean and variance come from the whole window (wider still for heavy-tailed laws). */
  A.conditional = function (d, p, along, at, n) {
    var r = d.range(p), lo = along === 'y' ? r.y[0] : r.x[0], hi = along === 'y' ? r.y[1] : r.x[1], pts = [], s = 0, m = 0, m2 = 0;
    if (d.kind === 'd') {
      var W = A.window(d, p), a = along === 'y' ? W.y : W.x;
      for (var k = a[0]; k <= a[1]; k++) {
        var v = along === 'y' ? d.pmf(at, k, p) : d.pmf(k, at, p);
        s += v; m += k * v; m2 += k * k * v;
        if (k >= lo && k <= hi) pts.push([k, v]);
      }
      if (!(s > 0)) return null;
      return { pts: pts.map(function (q) { return [q[0], q[1] / s]; }), mean: m / s, var: m2 / s - (m / s) * (m / s), marg: s };
    }
    var Wc = A.window(d, p), b = along === 'y' ? Wc.y : Wc.x;
    var f = function (t) { return along === 'y' ? d.pdf(at, t, p) : d.pdf(t, at, p); };
    var br = axisBreaks(lo, hi, d.heavy).concat(along === 'y' && d.ybreaks ? d.ybreaks(at, p) : (along === 'x' && d.xbreaks ? d.xbreaks(at, p) : []));
    var Q = glNodes(b[0], b[1], br, 24);
    for (var qi = 0; qi < Q.t.length; qi++) { var fv = f(Q.t[qi]) * Q.w[qi]; s += fv; m += Q.t[qi] * fv; m2 += Q.t[qi] * Q.t[qi] * fv; }
    if (!(s > 0)) return null;
    m /= s; m2 /= s;
    n = n || 300;
    var h = (hi - lo) / (n - 1);
    for (var i = 0; i < n; i++) { var t = lo + i * h; pts.push([t, f(t) / s]); }
    return { pts: pts, mean: m, var: m2 - m * m, marg: s };
  };

  /* Probability of a region. A region gives test(x, y) (inside or not) and, for continuous laws,
     yint(x) = [lo, hi], the stretch of the line X = x that lies inside, plus an optional x-range xr.
     Continuous laws: an integral over x of the integral over that stretch, both by Gauss–Legendre on
     pieces split where the density or the region has an edge; also returns the total (mass) as a check.
     Discrete laws: an exact sum over the window. */
  A.probability = function (d, p, region) {
    var W = A.window(d, p), mass = 0, prob = 0;
    if (d.kind === 'd') {
      for (var i = W.x[0]; i <= W.x[1]; i++) for (var j = W.y[0]; j <= W.y[1]; j++) {
        var q = d.pmf(i, j, p); mass += q; if (region.test(i, j)) prob += q;
      }
      return { p: prob, mass: mass, method: 'exact sum over ' + (W.x[1] - W.x[0] + 1) * (W.y[1] - W.y[0] + 1) + ' points' };
    }
    mass = integrate2(d, p, [function () { return 1; }])[0];
    prob = integrate2(d, p, [function () { return 1; }], region.yint, region.xr, region.xbreaks)[0];
    var sing = d.singular ? d.singular(p) : null;
    if (sing) {          // the line x = y carries probability: add the part of it inside the region
      var tw = Math.min(W.x[1], W.y[1]), g = function (t) { return sing.density(t); };
      mass += integrate1(g, 0, tw, [], 40);
      prob += integrate1(function (t) { return region.test(t, t) ? sing.density(t) : 0; }, 0, tw, region.diagBreaks || [], 40);
    }
    return { p: prob, mass: mass, method: 'Gauss–Legendre integration, split at the edges of the region and of the density' };
  };

  /* The four regions the page offers. */
  A.regions = {
    rect: function (a, b, c, e) {
      return { test: function (x, y) { return x > a && x <= b && y > c && y <= e; }, yint: function () { return [c, e]; }, xr: [a, b], xbreaks: [c, e], diagBreaks: [a, b, c, e] };
    },
    sum: function (t) {
      return { test: function (x, y) { return x + y <= t; }, yint: function (x) { return [-Infinity, t - x]; }, xbreaks: [t / 2], diagBreaks: [t / 2] };
    },
    xley: function () {
      return { test: function (x, y) { return x <= y; }, yint: function (x) { return [x, Infinity]; }, diagBreaks: [] };
    },
    ylekx: function (k) {
      return { test: function (x, y) { return y <= k * x; }, yint: function (x) { return [-Infinity, k * x]; }, xbreaks: [0], diagBreaks: [0] };
    }
  };

  /* A sample. Laws without an exact sampler are sampled from the density on a fine grid. */
  A.sample = function (d, p, n, seed, c) {
    var R = A.rng(seed || 20261217), out = [], i;
    if (d.sample) { for (i = 0; i < n; i++) out.push(d.sample(p, R, c)); return { pts: out, exact: true }; }
    var g = A.grid(d, p, 300), cum = [], s = 0;
    for (var j = 0; j < g.y.length; j++) for (i = 0; i < g.x.length; i++) { s += g.z[j][i]; cum.push(s); }
    for (var k = 0; k < n; k++) {
      var u = R.u() * s, lo = 0, hi = cum.length - 1;
      while (lo < hi) { var mid = (lo + hi) >> 1; if (cum[mid] < u) lo = mid + 1; else hi = mid; }
      var ix = lo % g.x.length, iy = Math.floor(lo / g.x.length);
      out.push([g.x[ix] + (R.u() - 0.5) * g.hx, g.y[iy] + (R.u() - 0.5) * g.hy]);
    }
    return { pts: out, exact: false };
  };

  A.sampleStats = function (pts) {
    var n = pts.length, k = pts[0].length, m = [], i, j, t;
    for (j = 0; j < k; j++) { var s = 0; for (i = 0; i < n; i++) s += pts[i][j]; m.push(s / n); }
    var C = [];
    for (j = 0; j < k; j++) { C.push([]); for (t = 0; t < k; t++) { var c = 0; for (i = 0; i < n; i++) c += (pts[i][j] - m[j]) * (pts[i][t] - m[t]); C[j].push(c / (n - 1)); } }
    return { n: n, m: m, S: C };
  };

  A.kendall = function (pts) {          // Kendall's tau-a, O(n²), for samples of a few thousand
    var n = pts.length, c = 0;
    for (var i = 0; i < n; i++) for (var j = i + 1; j < n; j++) { var s = (pts[i][0] - pts[j][0]) * (pts[i][1] - pts[j][1]); c += s > 0 ? 1 : s < 0 ? -1 : 0; }
    return 2 * c / (n * (n - 1));
  };

  /* ------------------------------------------------------------------ */
  /* Fitting to data                                                     */
  /* ------------------------------------------------------------------ */
  A.fitNormal = function (x, y) {
    var n = x.length, mx = 0, my = 0, sxx = 0, syy = 0, sxy = 0, i;
    for (i = 0; i < n; i++) { mx += x[i]; my += y[i]; }
    mx /= n; my /= n;
    for (i = 0; i < n; i++) { sxx += (x[i] - mx) * (x[i] - mx); syy += (y[i] - my) * (y[i] - my); sxy += (x[i] - mx) * (y[i] - my); }
    return { n: n, m1: mx, m2: my, s1: Math.sqrt(sxx / n), s2: Math.sqrt(syy / n), r: sxy / Math.sqrt(sxx * syy),
      s1u: Math.sqrt(sxx / (n - 1)), s2u: Math.sqrt(syy / (n - 1)), sxx: sxx, syy: syy, sxy: sxy };
  };

  /* Mardia's measures of bivariate skewness and kurtosis, and their tests (p = 2). */
  A.mardia = function (x, y) {
    var f = A.fitNormal(x, y), n = f.n, a = f.sxx / n, b = f.sxy / n, c = f.syy / n, det = a * c - b * b;
    var i11 = c / det, i12 = -b / det, i22 = a / det, u = [], v = [], i, j;
    for (i = 0; i < n; i++) { u.push(x[i] - f.m1); v.push(y[i] - f.m2); }
    var b1 = 0, b2 = 0;
    for (i = 0; i < n; i++) {
      for (j = 0; j < n; j++) {
        var g = u[i] * i11 * u[j] + u[i] * i12 * v[j] + v[i] * i12 * u[j] + v[i] * i22 * v[j];
        b1 += g * g * g;
      }
      var gii = u[i] * i11 * u[i] + 2 * u[i] * i12 * v[i] + v[i] * i22 * v[i];
      b2 += gii * gii;
    }
    b1 /= n * n; b2 /= n;
    var skewStat = n * b1 / 6, df = 4, kurtZ = (b2 - 8) / Math.sqrt(64 / n);
    return { n: n, b1: b1, b2: b2, skewStat: skewStat, df: df, pSkew: S.chi2Sf(skewStat, df), kurtZ: kurtZ, pKurt: 2 * S.normSf(Math.abs(kurtZ)) };
  };

  A.fitPoisson2 = function (x, y) {
    var f = A.fitNormal(x, y), n = f.n, cov = f.sxy / (n - 1);
    return { n: n, mx: f.m1, my: f.m2, cov: cov, l12: cov, l1: f.m1 - cov, l2: f.m2 - cov,
      ok: cov >= 0 && cov < Math.min(f.m1, f.m2) };
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = A;
  else root.Atlas = A;
})(this);
