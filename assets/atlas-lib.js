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

  /* ================================================================== */
  /* Phase 2 (December 2026)                                             */
  /* ================================================================== */

  /* K0, the modified Bessel function of the second kind of order 0: the series for small x, the
     trapezoidal rule on K0(x) = ∫ exp(-x cosh t) dt (0 to ∞) otherwise; that rule converges
     geometrically fast here, so 0.2-spaced nodes give full double precision. */
  function besselK0(x) {
    if (x <= 0) return Infinity;
    if (x <= 1) {
      var q = x * x / 4, t = 1, s = 0, H = 0, I0 = 1, k;
      for (k = 1; k < 40; k++) { t *= q / (k * k); H += 1 / k; s += t * H; I0 += t; if (t < 1e-18) break; }
      return -(Math.log(x / 2) + 0.5772156649015329) * I0 + s;
    }
    var h = 0.2, sum = 0.5 * Math.exp(-x), u;
    for (var i = 1; i < 400; i++) { u = Math.exp(-x * Math.cosh(i * h)); sum += u; if (u < 1e-20 * sum) break; }
    return sum * h;
  }
  A.besselK0 = besselK0;

  /* Invert a copula's conditional distribution h(v) = ∂C/∂u at w by bisection (h rises from 0 to 1 in v). */
  function hinv(h, u, w, p) {
    var lo = 0, hi = 1;
    for (var i = 0; i < 54; i++) { var m = 0.5 * (lo + hi); if (h(u, m, p) < w) lo = m; else hi = m; }
    return 0.5 * (lo + hi);
  }
  function hsampler(h) { return function (p, R) { var u = R.u(); return [u, hinv(h, u, R.u(), p)]; }; }
  /* The FGM conditional distribution v + k v(1 - v) = w, solved for v. */
  function fgmInv(k, w) { return Math.abs(k) < 1e-12 ? w : ((1 + k) - Math.sqrt((1 + k) * (1 + k) - 4 * k * w)) / (2 * k); }
  /* A positive stable variable with index a (Laplace transform exp(-s^a)), by Kanter's formula. */
  function stable(a, R) {
    if (a >= 1) return 1;
    var U = PI * R.u(), E = R.exp();
    return Math.sin(a * U) / Math.pow(Math.sin(U), 1 / a) * Math.pow(Math.sin((1 - a) * U) / E, (1 - a) / a);
  }
  /* Density of the Gumbel Type III pair (survival exp{-(x^m + y^m)^(1/m)}), in logs, for x, y > 0. */
  function lgum3(x, y, m) {
    var lx = Math.log(x), ly = Math.log(y), big = Math.max(m * lx, m * ly), L = big + Math.log1p(Math.exp(-Math.abs(m * lx - m * ly)));
    var s = Math.exp(L / m);
    return -s + (m - 1) * (lx + ly) + (1 / m - 2) * L + Math.log(s + m - 1);
  }
  /* An elliptical generator: Q, the squared Mahalanobis distance for scales s1, s2 and correlation r. */
  function ellQ(x, y, p) { var u = x / p.s1, v = y / p.s2; return (u * u - 2 * p.r * u * v + v * v) / (1 - p.r * p.r); }
  function ellPair(p, R, rad) {      // a point with the given radius on the unit circle, made elliptical
    var t = 2 * PI * R.u(), z1 = rad * Math.cos(t), z2 = rad * Math.sin(t);
    return [p.s1 * z1, p.s2 * (p.r * z1 + Math.sqrt(1 - p.r * p.r) * z2)];
  }
  var SCALE3 = function () {
    return [P('s1', 'σ₁ (scale of X)', 0.2, 4, 0.1, 1), P('s2', 'σ₂ (scale of Y)', 0.2, 4, 0.1, 1), P('r', 'ρ (correlation)', -0.95, 0.95, 0.05, 0.5)];
  };
  var EULER = 0.5772156649015329;
  var GEO = [1e-8, 1e-6, 1e-4, 1e-3, 0.01, 0.1];     // extra breaks for an integrable spike at 0
  function geoAround(c) { var out = []; for (var k = -8; k <= 14; k++) out.push(c * Math.pow(2, k)); return out; }
  function gumbelPdf(t) { return Math.exp(-t - Math.exp(-t)); }

  /* ---------------- Elliptical ---------------- */
  add({ id: 'pearson2', group: 'elliptical', name: 'Pearson Type II (bounded elliptical)', kind: 'c',
    params: SCALE3().concat([P('m', 'm (shape)', 1, 8, 0.5, 2)]),
    range: function (p) { return { x: [-p.s1, p.s1], y: [-p.s2, p.s2] }; },
    pdf: function (x, y, p) { var q = ellQ(x, y, p); return q >= 1 ? 0 : p.m / (PI * p.s1 * p.s2 * Math.sqrt(1 - p.r * p.r)) * Math.pow(1 - q, p.m - 1); },
    ybreaks: function (x, p) {
      var u = x / p.s1; if (Math.abs(u) >= 1) return [];
      var w = Math.sqrt((1 - p.r * p.r) * (1 - u * u));
      return [p.s2 * (p.r * u - w), p.s2 * (p.r * u + w)];
    },
    mom: function (p) { var k = 1 / (2 * (p.m + 1)); return { mx: 0, my: 0, vx: k * p.s1 * p.s1, vy: k * p.s2 * p.s2, cov: k * p.r * p.s1 * p.s2 }; },
    regYX: function (x, p) { return p.r * p.s2 / p.s1 * x; }, regXY: function (y, p) { return p.r * p.s1 / p.s2 * y; },
    sample: function (p, R) { return ellPair(p, R, Math.sqrt(1 - Math.pow(R.u(), 1 / p.m))); },
    sampler: 'A direction chosen uniformly and a squared radius \\(R^2 \\sim \\text{Beta}(1, m)\\), so \\(R^2 = 1 - U^{1/m}\\); the point is then stretched and sheared to the ellipse.',
    tex: 'f(x,y)=\\frac{m}{\\pi\\sigma_1\\sigma_2\\sqrt{1-\\rho^2}}\\,(1-Q)^{m-1},\\quad Q=\\frac{1}{1-\\rho^2}\\left[\\frac{x^2}{\\sigma_1^2}-\\frac{2\\rho xy}{\\sigma_1\\sigma_2}+\\frac{y^2}{\\sigma_2^2}\\right] < 1',
    support: 'the inside of the ellipse \\(Q < 1\\)',
    about: 'An elliptical law with no tails at all: the density falls to zero on an ellipse. It sits at the opposite end from the Student \\(t\\), with the normal in between.',
    facts: ['\\(m = 1\\) is the uniform law on the (tilted) ellipse.', '\\(V(X) = \\frac{\\sigma_1^2}{2(m+1)}\\), \\(\\text{Cov}(X, Y) = \\frac{\\rho\\sigma_1\\sigma_2}{2(m+1)}\\), so \\(\\text{Corr}(X, Y) = \\rho\\).',
      'As \\(m\\) grows, with the scales enlarged by \\(\\sqrt{2(m+1)}\\), the law tends to the bivariate normal.', 'The regression of \\(Y\\) on \\(X\\) is the straight line \\(\\rho\\frac{\\sigma_2}{\\sigma_1}x\\), as for every elliptical law.'],
    notice: ['Raise \\(m\\): the flat plateau of \\(m = 1\\) becomes a dome and then a bell, but it never leaves the ellipse.'],
    history: 'Karl Pearson\u2019s system of curves (1895) has a Type II; its many-variable form was studied by Kotz (1975) and Johnson (1987).',
    learn: ['joint', 'bvn'] });

  add({ id: 'pearson7', group: 'elliptical', heavy: true, name: 'Pearson Type VII (heavy-tailed elliptical)', kind: 'c',
    params: SCALE3().concat([P('m', 'm (shape; tails thicken as m falls)', 1.6, 10, 0.1, 3.5)]),
    range: function (p) { var k = 7 / Math.sqrt(2 * p.m - 2); return { x: [-k * p.s1, k * p.s1], y: [-k * p.s2, k * p.s2] }; },
    pdf: function (x, y, p) { return (p.m - 1) / (PI * p.s1 * p.s2 * Math.sqrt(1 - p.r * p.r)) * Math.pow(1 + ellQ(x, y, p), -p.m); },
    mom: function (p) {
      if (p.m <= 2) return { mx: 0, my: 0, vx: NaN, vy: NaN, cov: NaN, why: 'The variances do not exist for m ≤ 2.' };
      var k = 1 / (2 * (p.m - 2));
      return { mx: 0, my: 0, vx: k * p.s1 * p.s1, vy: k * p.s2 * p.s2, cov: k * p.r * p.s1 * p.s2 };
    },
    regYX: function (x, p) { return p.r * p.s2 / p.s1 * x; }, regXY: function (y, p) { return p.r * p.s1 / p.s2 * y; },
    sample: function (p, R) {
      var g = R.gamma(p.m - 1), z1 = R.norm(), z2 = R.norm(), c = 1 / Math.sqrt(2 * g);
      return [c * p.s1 * z1, c * p.s2 * (p.r * z1 + Math.sqrt(1 - p.r * p.r) * z2)];
    },
    sampler: 'A scale mixture: \\(G \\sim \\text{Gamma}(m - 1, 1)\\), then a normal pair with covariance \\(\\Sigma/(2G)\\).',
    tex: 'f(x,y)=\\frac{m-1}{\\pi\\sigma_1\\sigma_2\\sqrt{1-\\rho^2}}\\,(1+Q)^{-m},\\quad Q=\\frac{1}{1-\\rho^2}\\left[\\frac{x^2}{\\sigma_1^2}-\\frac{2\\rho xy}{\\sigma_1\\sigma_2}+\\frac{y^2}{\\sigma_2^2}\\right]',
    support: 'the whole plane',
    about: 'Elliptical contours with polynomial tails. It is the bivariate Student \\(t\\) written with a different scale: \\(\\nu = 2m - 2\\) degrees of freedom.',
    facts: ['The variances exist only for \\(m > 2\\): \\(V(X) = \\frac{\\sigma_1^2}{2(m-2)}\\).', '\\(m = 3/2\\) would be the bivariate Cauchy shape; the slider stops just above it.',
      'A normal pair with a random precision: the gamma mixture is what makes the tails heavy.'],
    notice: ['Lower \\(m\\) towards 2: the summary loses its variances while the surface still looks like a bell.'],
    history: 'Pearson\u2019s Type VII (1916); the multivariate form is in Kotz, Balakrishnan and Johnson (2000).',
    learn: ['joint', 'tdist', 'mixture'] });

  add({ id: 'laplace2', group: 'elliptical', name: 'Bivariate Laplace (symmetric)', kind: 'c',
    params: SCALE3(),
    range: function (p) { return { x: [-4.5 * p.s1, 4.5 * p.s1], y: [-4.5 * p.s2, 4.5 * p.s2] }; },
    pdf: function (x, y, p) { return besselK0(Math.sqrt(2 * ellQ(x, y, p))) / (PI * p.s1 * p.s2 * Math.sqrt(1 - p.r * p.r)); },
    xbreaks: function () { return [0]; },
    ybreaks: function (x, p) {
      var b = [0, p.r * p.s2 / p.s1 * x];
      return Math.abs(x) > 0.1 * p.s1 ? b : b.concat(GEO.map(function (g) { return g * p.s2; }), GEO.map(function (g) { return -g * p.s2; }));
    },
    mom: function (p) { return { mx: 0, my: 0, vx: p.s1 * p.s1, vy: p.s2 * p.s2, cov: p.r * p.s1 * p.s2 }; },
    regYX: function (x, p) { return p.r * p.s2 / p.s1 * x; }, regXY: function (y, p) { return p.r * p.s1 / p.s2 * y; },
    sample: function (p, R) {
      var w = Math.sqrt(R.exp()), z1 = R.norm(), z2 = R.norm();
      return [w * p.s1 * z1, w * p.s2 * (p.r * z1 + Math.sqrt(1 - p.r * p.r) * z2)];
    },
    sampler: 'A normal pair with covariance \\(W\\Sigma\\), where \\(W\\) is exponential with mean 1.',
    tex: 'f(x,y)=\\frac{1}{\\pi\\sigma_1\\sigma_2\\sqrt{1-\\rho^2}}\\,K_0\\!\\left(\\sqrt{2Q}\\right),\\quad Q=\\frac{1}{1-\\rho^2}\\left[\\frac{x^2}{\\sigma_1^2}-\\frac{2\\rho xy}{\\sigma_1\\sigma_2}+\\frac{y^2}{\\sigma_2^2}\\right]',
    support: 'the whole plane',
    about: 'A sharp peak and exponential tails, with elliptical contours. \\(K_0\\) is the modified Bessel function of the second kind; it grows like \\(-\\ln\\) near 0, so the peak is a (very thin) spike.',
    facts: ['Each marginal is a Laplace (double exponential) law: \\(f(x) = \\frac{1}{\\sqrt2\\,\\sigma_1}e^{-\\sqrt2|x|/\\sigma_1}\\).', '\\(V(\\mathbf X) = \\Sigma\\): the same covariance as the normal with these parameters, but more mass at the centre and in the tails.',
      'A normal law whose variance is drawn from an exponential: one more scale mixture.'],
    notice: ['Compare with the bivariate normal at the same \\(\\sigma\\)s and \\(\\rho\\): a much taller centre and longer skirts.'],
    history: 'Studied in detail by Kotz, Kozubowski and Podg\u00f3rski (2001); the univariate law is Laplace\u2019s first law of errors (1774).',
    learn: ['joint', 'laplace', 'mixture'] });

  /* ---------------- Skewed ---------------- */
  add({ id: 'skew-t', group: 'skewed', heavy: true, name: 'Bivariate skew-t (Azzalini–Capitanio)', kind: 'c',
    params: [P('r', 'ρ (correlation parameter)', -0.9, 0.9, 0.05, 0.3), P('a1', 'α₁ (skewness in X)', -6, 6, 0.25, 3), P('a2', 'α₂ (skewness in Y)', -6, 6, 0.25, 1), P('nu', 'ν (degrees of freedom)', 3, 30, 0.5, 6)],
    range: function () { return { x: [-5, 7], y: [-5, 7] }; },
    xbreaks: function () { return [-2, 0, 2]; }, ybreaks: function () { return [-2, 0, 2]; },
    pdf: function (x, y, p) {
      var q = (x * x - 2 * p.r * x * y + y * y) / (1 - p.r * p.r), nu = p.nu;
      var t2 = Math.pow(1 + q / nu, -(nu + 2) / 2) / (2 * PI * Math.sqrt(1 - p.r * p.r));
      return 2 * t2 * S.tCdf((p.a1 * x + p.a2 * y) * Math.sqrt((nu + 2) / (q + nu)), nu + 2);
    },
    mom: function (p) {
      var o1 = p.a1 + p.r * p.a2, o2 = p.r * p.a1 + p.a2, den = Math.sqrt(1 + p.a1 * o1 + p.a2 * o2), d1 = o1 / den, d2 = o2 / den, nu = p.nu;
      var b = Math.sqrt(nu / PI) * Math.exp(lgamma((nu - 1) / 2) - lgamma(nu / 2)), f = nu / (nu - 2);
      return { mx: b * d1, my: b * d2, vx: f - b * b * d1 * d1, vy: f - b * b * d2 * d2, cov: f * p.r - b * b * d1 * d2 };
    },
    sample: function (p, R) {
      var z = A.byId('skew-normal').sample(p, R), w = Math.sqrt(p.nu / (2 * R.gamma(p.nu / 2)));
      return [w * z[0], w * z[1]];
    },
    sampler: 'A skew-normal pair divided by \\(\\sqrt{W/\\nu}\\), with \\(W \\sim \\chi^2_\\nu\\) independent of it.',
    tex: 'f(x,y)=2\\,t_2(x,y;\\rho,\\nu)\\;T_{\\nu+2}\\!\\left((\\alpha_1x+\\alpha_2y)\\sqrt{\\frac{\\nu+2}{Q+\\nu}}\\right),\\quad Q=\\frac{x^2-2\\rho xy+y^2}{1-\\rho^2}',
    support: 'the whole plane',
    about: 'The skew-normal with heavy tails added: one parameter pair for skewness, one number for the tails.',
    facts: ['\\(\\nu \\to \\infty\\) gives the skew-normal; \\(\\alpha_1 = \\alpha_2 = 0\\) gives the bivariate Student \\(t\\).',
      'With \\(b_\\nu = \\sqrt{\\nu/\\pi}\\,\\Gamma(\\frac{\\nu-1}{2})/\\Gamma(\\frac\\nu2)\\): \\(E(\\mathbf X) = b_\\nu\\boldsymbol\\delta\\) and \\(V(\\mathbf X) = \\frac{\\nu}{\\nu-2}\\Omega - b_\\nu^2\\boldsymbol\\delta\\boldsymbol\\delta^\\top\\).',
      'Widely used for asset returns, which are both skewed and heavy-tailed.'],
    notice: ['Set the same \\(\\alpha\\)s as on the skew-normal page and lower \\(\\nu\\): the long side stretches much further.'],
    history: 'Azzalini and Capitanio (2003); Branco and Dey (2001) gave a related family.',
    learn: ['joint', 'tdist'] });

  /* ---------------- Lifetimes ---------------- */
  add({ id: 'gumbel-exp2', group: 'lifetime', name: 'Gumbel bivariate exponential (Type II)', kind: 'c',
    params: [P('t', 'θ (dependence, −1 to 1)', -1, 1, 0.05, 0.6)],
    range: function () { return { x: [0, 5], y: [0, 5] }; },
    pdf: function (x, y, p) { return (x < 0 || y < 0) ? 0 : Math.exp(-x - y) * (1 + p.t * (2 * Math.exp(-x) - 1) * (2 * Math.exp(-y) - 1)); },
    mom: function (p) { return { mx: 1, my: 1, vx: 1, vy: 1, cov: p.t / 4 }; },
    regYX: function (x, p) { return 1 - p.t * (2 * Math.exp(-x) - 1) / 2; }, regXY: function (y, p) { return 1 - p.t * (2 * Math.exp(-y) - 1) / 2; },
    sample: function (p, R) { var u = R.u(), v = fgmInv(p.t * (1 - 2 * u), R.u()); return [-Math.log(1 - u), -Math.log(1 - v)]; },
    sampler: '\\(U\\) uniform and \\(V\\) from the FGM conditional distribution \\(v + \\theta(1-2u)v(1-v)\\) (a quadratic, solved exactly); then \\(X = -\\ln(1-U)\\), \\(Y = -\\ln(1-V)\\).',
    tex: 'f(x,y)=e^{-x-y}\\left[1+\\theta(2e^{-x}-1)(2e^{-y}-1)\\right],\\quad x,y>0',
    support: '\\(x > 0,\\ y > 0\\)',
    about: 'Two exponential lifetimes joined by the Farlie\u2013Gumbel\u2013Morgenstern copula: a gentle tilt of independence, either way.',
    facts: ['Marginals are exponential with mean 1.', '\\(\\text{Corr}(X, Y) = \\theta/4\\), so it never passes \\(1/4\\) in size.',
      '\\(E(Y \\mid X = x) = 1 - \\frac\\theta2(2e^{-x} - 1)\\): a curve that levels off.'],
    notice: ['Move \\(\\theta\\) from \\(-1\\) to 1: the surface hardly changes shape, because the dependence is weak.'],
    history: 'E. J. Gumbel (1960), the second of his bivariate exponentials.',
    learn: ['joint', 'expo', 'copula'] });

  add({ id: 'gumbel-exp3', group: 'lifetime', name: 'Gumbel bivariate exponential (Type III)', kind: 'c',
    params: [P('m', 'm (dependence, 1 = independent)', 1, 5, 0.1, 2)],
    range: function () { return { x: [0, 5], y: [0, 5] }; },
    pdf: function (x, y, p) { return (x <= 0 || y <= 0) ? 0 : Math.exp(lgum3(x, y, p.m)); },
    ybreaks: function (x) { return geoAround(x); },
    mom: function (p) { var c = Math.exp(2 * lgamma(1 + 1 / p.m) - lgamma(1 + 2 / p.m)); return { mx: 1, my: 1, vx: 1, vy: 1, cov: 2 * c - 1 }; },
    tau: function (p) { return 1 - 1 / p.m; },
    sample: function (p, R) { var s = stable(1 / p.m, R); return [Math.pow(R.exp() / s, 1 / p.m), Math.pow(R.exp() / s, 1 / p.m)]; },
    sampler: 'A positive stable frailty \\(S\\) of index \\(1/m\\) (Kanter\u2019s formula), then \\(X = (E_1/S)^{1/m}\\), \\(Y = (E_2/S)^{1/m}\\) with independent exponentials \\(E_i\\).',
    tex: 'P(X>x,Y>y)=e^{-(x^m+y^m)^{1/m}},\\qquad f(x,y)=e^{-s}(xy)^{m-1}(x^m+y^m)^{\\frac1m-2}(s+m-1),\\ \\ s=(x^m+y^m)^{1/m}',
    support: '\\(x > 0,\\ y > 0\\)',
    about: 'Exponential lifetimes with positive dependence that can be made as strong as you like: the survival function uses the \\(m\\)-norm of \\((x, y)\\).',
    facts: ['Marginals are exponential with mean 1; \\(m = 1\\) is independence and \\(m \\to \\infty\\) gives \\(X = Y\\).',
      '\\(\\text{Cov}(X, Y) = \\frac{2\\Gamma(1+1/m)^2}{\\Gamma(1+2/m)} - 1\\) and Kendall\u2019s \\(\\tau = 1 - 1/m\\).',
      'Its copula is the Gumbel\u2013Hougaard copula (applied to the survival functions).'],
    notice: ['Raise \\(m\\): a ridge rises along the diagonal \\(x = y\\).'],
    history: 'E. J. Gumbel (1960), his third bivariate exponential; Hougaard (1986) gave the frailty view.',
    learn: ['joint', 'expo', 'copula'] });

  add({ id: 'hougaard-weibull', group: 'lifetime', name: 'Hougaard bivariate Weibull', kind: 'c',
    params: [P('b1', 'β₁ (Weibull shape of X)', 1, 4, 0.1, 1.5), P('b2', 'β₂ (Weibull shape of Y)', 1, 4, 0.1, 2), P('s1', 'σ₁ (scale of X)', 0.5, 3, 0.1, 1), P('s2', 'σ₂ (scale of Y)', 0.5, 3, 0.1, 1), P('dl', 'δ (1 = independent)', 0.2, 1, 0.05, 0.5)],
    range: function (p) { return { x: [0, p.s1 * Math.pow(6, 1 / p.b1)], y: [0, p.s2 * Math.pow(6, 1 / p.b2)] }; },
    pdf: function (x, y, p) {
      if (x <= 0 || y <= 0) return 0;
      var u = Math.pow(x / p.s1, p.b1), v = Math.pow(y / p.s2, p.b2);
      return Math.exp(lgum3(u, v, 1 / p.dl)) * p.b1 / x * u * p.b2 / y * v;
    },
    ybreaks: function (x, p) { return geoAround(p.s2 * Math.pow(x / p.s1, p.b1 / p.b2)); },
    mom: function (p) {
      var a = 1 / p.b1, b = 1 / p.b2, d = p.dl, mx = p.s1 * Math.exp(lgamma(1 + a)), my = p.s2 * Math.exp(lgamma(1 + b));
      var exy = p.s1 * p.s2 * Math.exp(lgamma(1 + a + b) + lgamma(1 + d * a) + lgamma(1 + d * b) - lgamma(1 + d * (a + b)));
      return { mx: mx, my: my, vx: p.s1 * p.s1 * Math.exp(lgamma(1 + 2 * a)) - mx * mx, vy: p.s2 * p.s2 * Math.exp(lgamma(1 + 2 * b)) - my * my, cov: exy - mx * my };
    },
    tau: function (p) { return 1 - p.dl; },
    sample: function (p, R) { var s = stable(p.dl, R); return [p.s1 * Math.pow(R.exp() / s, p.dl / p.b1), p.s2 * Math.pow(R.exp() / s, p.dl / p.b2)]; },
    sampler: 'A positive stable frailty \\(S\\) of index \\(\\delta\\), then \\(X = \\sigma_1(E_1/S)^{\\delta/\\beta_1}\\) and \\(Y = \\sigma_2(E_2/S)^{\\delta/\\beta_2}\\).',
    tex: 'P(X>x,Y>y)=\\exp\\left\\{-\\left[\\left(\\tfrac{x}{\\sigma_1}\\right)^{\\beta_1/\\delta}+\\left(\\tfrac{y}{\\sigma_2}\\right)^{\\beta_2/\\delta}\\right]^{\\delta}\\right\\}',
    support: '\\(x > 0,\\ y > 0\\)',
    about: 'Two Weibull lifetimes (say, of the two kidneys of a patient, or two engines of one aircraft) sharing an unseen frailty.',
    facts: ['Each marginal is Weibull: \\(P(X > x) = e^{-(x/\\sigma_1)^{\\beta_1}}\\).', '\\(\\delta = 1\\) is independence; Kendall\u2019s \\(\\tau = 1 - \\delta\\).',
      'With \\(a = 1/\\beta_1\\), \\(b = 1/\\beta_2\\): \\(E(XY) = \\sigma_1\\sigma_2\\frac{\\Gamma(1+a+b)\\Gamma(1+\\delta a)\\Gamma(1+\\delta b)}{\\Gamma(1+\\delta(a+b))}\\).',
      '\\(\\beta_1 = \\beta_2 = 1\\), \\(\\sigma_1 = \\sigma_2 = 1\\) gives the Gumbel Type III exponential with \\(m = 1/\\delta\\).'],
    notice: ['Lower \\(\\delta\\): the ridge along the curve where the two lifetimes are equally far into their lives sharpens.'],
    history: 'P. Hougaard (1986), from his work on frailty models in survival analysis.',
    learn: ['joint', 'weibull', 'copula'] });

  /* ---------------- Pareto and beta ---------------- */
  add({ id: 'lomax2', group: 'bounded', heavy: true, name: 'Bivariate Lomax (Pareto Type II)', kind: 'c',
    params: [P('a', 'a (tail index)', 1.5, 10, 0.1, 5), P('t1', 'θ₁ (scale of X)', 0.5, 3, 0.1, 1), P('t2', 'θ₂ (scale of Y)', 0.5, 3, 0.1, 1)],
    range: function (p) { var k = Math.pow(0.02, -1 / p.a) - 1; return { x: [0, p.t1 * k], y: [0, p.t2 * k] }; },
    pdf: function (x, y, p) { return (x < 0 || y < 0) ? 0 : p.a * (p.a + 1) / (p.t1 * p.t2) * Math.pow(1 + x / p.t1 + y / p.t2, -(p.a + 2)); },
    mom: function (p) {
      if (p.a <= 1) return { mx: NaN, my: NaN, vx: NaN, vy: NaN, cov: NaN, why: 'The means do not exist for a ≤ 1.' };
      var mx = p.t1 / (p.a - 1), my = p.t2 / (p.a - 1);
      if (p.a <= 2) return { mx: mx, my: my, vx: NaN, vy: NaN, cov: NaN, why: 'The variances do not exist for a ≤ 2.' };
      var k = 1 / ((p.a - 1) * (p.a - 1) * (p.a - 2));
      return { mx: mx, my: my, vx: p.a * k * p.t1 * p.t1, vy: p.a * k * p.t2 * p.t2, cov: k * p.t1 * p.t2 };
    },
    regYX: function (x, p) { return p.t2 * (1 + x / p.t1) / p.a; }, regXY: function (y, p) { return p.t1 * (1 + y / p.t2) / p.a; },
    sample: function (p, R) { var w = R.gamma(p.a); return [p.t1 * R.exp() / w, p.t2 * R.exp() / w]; },
    sampler: 'A gamma frailty: \\(W \\sim \\text{Gamma}(a, 1)\\); given \\(W\\), \\(X\\) and \\(Y\\) are independent exponentials with rates \\(W/\\theta_1\\) and \\(W/\\theta_2\\).',
    tex: 'f(x,y)=\\frac{a(a+1)}{\\theta_1\\theta_2}\\left(1+\\frac{x}{\\theta_1}+\\frac{y}{\\theta_2}\\right)^{-(a+2)},\\quad x,y>0',
    support: '\\(x > 0,\\ y > 0\\)',
    about: 'Two exponential waiting times whose common rate is uncertain and gamma distributed: averaging over the rate gives heavy, Pareto-like tails and positive dependence.',
    facts: ['Marginals are Lomax: \\(P(X > x) = (1 + x/\\theta_1)^{-a}\\).', '\\(\\text{Corr}(X, Y) = 1/a\\) for \\(a > 2\\).',
      'Given \\(X = x\\), \\(Y\\) is again Lomax, with \\(E(Y \\mid X = x) = \\theta_2(1 + x/\\theta_1)/a\\): a straight line.',
      'Shifted by \\(\\theta_1\\) and \\(\\theta_2\\) it is Mardia\u2019s Pareto Type I law.'],
    notice: ['The regression line climbs: a long first wait suggests a slow common rate, so a long second wait too.'],
    history: 'Lomax (1954) for business failures; the bivariate form is Mardia (1962) and Lindley and Singpurwalla (1986).',
    learn: ['joint', 'pareto', 'compound'] });

  add({ id: 'olkin-liu', group: 'bounded', name: 'Olkin–Liu bivariate beta', kind: 'c',
    params: [P('a', 'a', 1, 6, 0.1, 2), P('b', 'b', 1, 6, 0.1, 3), P('c', 'c (shared part)', 2, 8, 0.1, 2.5)],
    range: function () { return { x: [0, 1], y: [0, 1] }; },
    pdf: function (x, y, p) {
      if (x <= 0 || y <= 0 || x >= 1 || y >= 1) return 0;
      var lB = lgamma(p.a) + lgamma(p.b) + lgamma(p.c) - lgamma(p.a + p.b + p.c);
      return Math.exp((p.a - 1) * Math.log(x) + (p.b - 1) * Math.log(y) + (p.b + p.c - 1) * Math.log1p(-x) + (p.a + p.c - 1) * Math.log1p(-y) - (p.a + p.b + p.c) * Math.log1p(-x * y) - lB);
    },
    mom: function (p) {
      // E(XY) = E[g_a(T) g_b(T)], T ~ Gamma(c), g_a(t) = E[U/(U + t)] with U ~ Gamma(a): given T the two are independent.
      var g = function (a, t) { var la = lgamma(a); return integrate1(function (u) { return u <= 0 ? 0 : Math.exp(a * Math.log(u) - u - la) / (u + t); }, 0, 90, [1, 3, 10, 30], 6); };
      var lc = lgamma(p.c), exy = integrate1(function (t) { return t <= 0 ? 0 : Math.exp((p.c - 1) * Math.log(t) - t - lc) * g(p.a, t) * g(p.b, t); }, 0, 90, [1, 3, 10, 30], 6);
      var A1 = p.a + p.c, B1 = p.b + p.c, mx = p.a / A1, my = p.b / B1;
      return { mx: mx, my: my, vx: p.a * p.c / (A1 * A1 * (A1 + 1)), vy: p.b * p.c / (B1 * B1 * (B1 + 1)), cov: exy - mx * my };
    },
    sample: function (p, R) { var u = R.gamma(p.a), v = R.gamma(p.b), w = R.gamma(p.c); return [u / (u + w), v / (v + w)]; },
    sampler: 'Three independent gamma variables \\(U, V, W\\) with shapes \\(a, b, c\\); \\(X = U/(U + W)\\), \\(Y = V/(V + W)\\).',
    tex: 'f(x,y)=\\frac{\\Gamma(a+b+c)}{\\Gamma(a)\\Gamma(b)\\Gamma(c)}\\,\\frac{x^{a-1}y^{b-1}(1-x)^{b+c-1}(1-y)^{a+c-1}}{(1-xy)^{a+b+c}},\\quad 0 < x,y < 1',
    support: 'the unit square \\(0 < x, y < 1\\)',
    about: 'Two proportions that share a denominator part \\(W\\): unlike the Dirichlet, they live on the whole square and are positively dependent.',
    facts: ['\\(X \\sim \\text{Beta}(a, c)\\) and \\(Y \\sim \\text{Beta}(b, c)\\).', 'The correlation is always positive; it has no simple closed form, so the summary computes it.',
      'Compare the Dirichlet: there \\(X + Y < 1\\) and the dependence is negative.'],
    notice: ['Lower \\(c\\): the shared part weighs more and the surface leans towards the corner (1, 1).'],
    history: 'I. Olkin and R. Liu (2003).',
    learn: ['joint', 'betad', 'transform'] });

  /* ---------------- Built from conditionals or marginals ---------------- */
  var memo = {};     // normalising constants found by integration, remembered (the density asks for them at every point)
  function remember(key, f) { if (!(key in memo)) { if (Object.keys(memo).length > 200) memo = {}; memo[key] = f(); } return memo[key]; }
  function asJ(t) { return remember('as' + t, function () { return integrate1(function (x) { return Math.exp(-x) / (1 + t * x); }, 0, 60, [1, 3, 10, 30], 16); }); }
  add({ id: 'arnold-strauss', group: 'built', name: 'Exponential conditionals (Arnold–Strauss)', kind: 'c',
    params: [P('t', 'θ (interaction, 0 = independent)', 0, 8, 0.1, 1)],
    range: function () { return { x: [0, 5], y: [0, 5] }; },
    pdf: function (x, y, p) { return (x < 0 || y < 0) ? 0 : Math.exp(-x - y - p.t * x * y) / asJ(p.t); },
    mom: function (p) {
      var J = asJ(p.t), m1 = integrate1(function (x) { return x * Math.exp(-x) / (1 + p.t * x); }, 0, 60, [1, 3, 10, 30], 16) / J;
      var m2 = integrate1(function (x) { return x * x * Math.exp(-x) / (1 + p.t * x); }, 0, 60, [1, 3, 10, 30], 16) / J;
      var mxy = integrate1(function (x) { return x * Math.exp(-x) / Math.pow(1 + p.t * x, 2); }, 0, 60, [1, 3, 10, 30], 16) / J;
      return { mx: m1, my: m1, vx: m2 - m1 * m1, vy: m2 - m1 * m1, cov: mxy - m1 * m1 };
    },
    regYX: function (x, p) { return 1 / (1 + p.t * x); }, regXY: function (y, p) { return 1 / (1 + p.t * y); },
    sample: function (p, R) {
      var x; do { x = R.exp(); } while (R.u() * (1 + p.t * x) > 1);
      return [x, R.exp() / (1 + p.t * x)];
    },
    sampler: '\\(X\\) by rejection: propose an exponential \\(x\\) and accept it with probability \\(1/(1+\\theta x)\\); then \\(Y\\) is exponential with rate \\(1 + \\theta x\\).',
    tex: 'f(x,y)=k(\\theta)\\,e^{-x-y-\\theta xy},\\quad \\frac{1}{k(\\theta)}=\\int_0^\\infty\\frac{e^{-x}}{1+\\theta x}\\,dx',
    support: '\\(x > 0,\\ y > 0\\)',
    about: 'Built from its conditionals: every conditional law of \\(Y\\) given \\(X = x\\) is exponential, with rate \\(1 + \\theta x\\), and the same the other way round.',
    facts: ['\\(E(Y \\mid X = x) = \\frac{1}{1 + \\theta x}\\): a falling curve, so the correlation is negative.', 'The marginals are not exponential: \\(f_X(x) = k\\,e^{-x}/(1 + \\theta x)\\).',
      'Compare Gumbel\u2019s Type I law, whose marginals are exponential but whose conditionals are not.'],
    notice: ['Open the conditionals panel: at every \\(x\\) the slice is an exponential curve, steeper as \\(x\\) grows.'],
    history: 'B. C. Arnold and D. Strauss (1988); Arnold, Castillo and Sarabia (1999) set out the theory of conditionally specified laws.',
    learn: ['conditional', 'expo', 'condexp'] });

  function ncJ(c, pw) {
    return remember('nc' + c + ':' + pw, function () { return ncJ0(c, pw); });
  }
  function ncJ0(c, pw) {
    return integrate1(function (x) { return Math.pow(x, pw) * Math.exp(-0.5 * x * x) / Math.sqrt(1 + c * x * x); }, -12, 12, [-4, -1, 0, 1, 4], 16);
  }
  add({ id: 'normal-conditionals', group: 'built', name: 'Normal conditionals (uncorrelated but dependent)', kind: 'c',
    params: [P('c', 'c (interaction, 0 = independent)', 0, 10, 0.1, 3)],
    range: function () { return { x: [-3.5, 3.5], y: [-3.5, 3.5] }; },
    xbreaks: function (p) { var h = 1 / Math.sqrt(1 + p.c); return [0, -h, h, -3 * h, 3 * h]; },
    ybreaks: function (x, p) { var h = 1 / Math.sqrt(1 + p.c * x * x); return [0, -h, h, -3 * h, 3 * h]; },
    pdf: function (x, y, p) { return Math.exp(-0.5 * (x * x + y * y + p.c * x * x * y * y)) / (Math.sqrt(2 * PI) * ncJ(p.c, 0)); },
    mom: function (p) { var v = ncJ(p.c, 2) / ncJ(p.c, 0); return { mx: 0, my: 0, vx: v, vy: v, cov: 0 }; },
    regYX: function () { return 0; }, regXY: function () { return 0; },
    sample: function (p, R) {
      var x; do { x = R.norm(); } while (R.u() * Math.sqrt(1 + p.c * x * x) > 1);
      return [x, R.norm() / Math.sqrt(1 + p.c * x * x)];
    },
    sampler: '\\(X\\) by rejection: propose \\(x \\sim N(0, 1)\\) and accept it with probability \\(1/\\sqrt{1 + cx^2}\\); then \\(Y \\sim N(0, 1/(1 + cx^2))\\).',
    tex: 'f(x,y)=k\\,\\exp\\left\\{-\\tfrac12\\left(x^2+y^2+c\\,x^2y^2\\right)\\right\\}',
    support: 'the whole plane',
    about: 'Every conditional law is normal, yet the pair is not bivariate normal: given \\(X = x\\), \\(Y\\) is normal with mean 0 and variance \\(1/(1 + cx^2)\\).',
    facts: ['\\(\\text{Corr}(X, Y) = 0\\) for every \\(c\\), but for \\(c > 0\\) the variables are dependent.', 'Normal conditionals do not force a normal joint law: this is the standard counter-example.',
      'The contours are cross-shaped (like a plus sign) rather than elliptical.'],
    notice: ['Raise \\(c\\): the surface pinches into a cross, and the conditional density narrows as \\(|x|\\) grows.'],
    history: 'Gelman and Meng (1991) and Arnold, Castillo and Sarabia (1999).',
    learn: ['conditional', 'indep', 'bvn'] });

  add({ id: 'fgm-normal', group: 'built', name: 'FGM law with normal marginals', kind: 'c',
    params: [P('t', 'θ (−1 to 1)', -1, 1, 0.05, 0.8)],
    range: function () { return { x: [-3.5, 3.5], y: [-3.5, 3.5] }; },
    pdf: function (x, y, p) { return S.normPdf(x) * S.normPdf(y) * (1 + p.t * (2 * S.normCdf(x) - 1) * (2 * S.normCdf(y) - 1)); },
    mom: function (p) { return { mx: 0, my: 0, vx: 1, vy: 1, cov: p.t / PI }; },
    regYX: function (x, p) { return p.t * (2 * S.normCdf(x) - 1) / Math.sqrt(PI); }, regXY: function (y, p) { return p.t * (2 * S.normCdf(y) - 1) / Math.sqrt(PI); },
    sample: function (p, R) { var u = R.u(), v = fgmInv(p.t * (1 - 2 * u), R.u()); return [S.normInv(u), S.normInv(v)]; },
    sampler: '\\((U, V)\\) from the FGM copula (exact conditional inversion), then \\(X = \\Phi^{-1}(U)\\), \\(Y = \\Phi^{-1}(V)\\).',
    tex: 'f(x,y)=\\phi(x)\\phi(y)\\left[1+\\theta\\,(2\\Phi(x)-1)(2\\Phi(y)-1)\\right]',
    support: 'the whole plane',
    about: 'Both marginals are standard normal, but the pair is not bivariate normal: the FGM copula joins them.',
    facts: ['\\(\\text{Corr}(X, Y) = \\theta/\\pi\\), at most about 0.318 in size.', '\\(E(Y \\mid X = x) = \\frac{\\theta}{\\sqrt\\pi}(2\\Phi(x) - 1)\\): an S-shaped curve, not a straight line.',
      'Normal marginals do not make a normal pair: compare the bivariate normal with \\(\\rho = \\theta/\\pi\\).'],
    notice: ['Look at the regression curve: it flattens at both ends, which no bivariate normal can do.'],
    history: 'Morgenstern (1956) and Gumbel (1958); the example is used to show that marginals do not fix the joint law.',
    learn: ['joint', 'marginal', 'copula'] });

  /* ---------------- Extreme values ---------------- */
  add({ id: 'bev-logistic', group: 'extreme', name: 'Bivariate extreme-value (logistic model)', kind: 'c',
    params: [P('m', 'm (dependence, 1 = independent)', 1, 5, 0.1, 2)],
    range: function () { return { x: [-2.5, 7], y: [-2.5, 7] }; },
    pdf: function (x, y, p) {
      var m = p.m, la = -x, lb = -y, big = Math.max(m * la, m * lb), L = big + Math.log1p(Math.exp(-Math.abs(m * la - m * lb))), s = Math.exp(L / m);
      return Math.exp(-s + m * (la + lb) + (1 / m - 2) * L + Math.log(s + m - 1));
    },
    ybreaks: function (x) { return [x]; },
    mom: function (p) { var v = PI * PI / 6; return { mx: EULER, my: EULER, vx: v, vy: v, cov: v * (1 - 1 / (p.m * p.m)) }; },
    tau: function (p) { return 1 - 1 / p.m; },
    sample: function (p, R) { var s = stable(1 / p.m, R); return [-Math.log(R.exp() / s) / p.m, -Math.log(R.exp() / s) / p.m]; },
    sampler: 'A positive stable frailty \\(S\\) of index \\(1/m\\); then \\(X = -\\frac1m\\ln(E_1/S)\\), \\(Y = -\\frac1m\\ln(E_2/S)\\).',
    tex: 'F(x,y)=\\exp\\left\\{-\\left(e^{-mx}+e^{-my}\\right)^{1/m}\\right\\}',
    support: 'the whole plane',
    about: 'The limit law of the yearly maxima of two related quantities (say, river levels at two gauges): Gumbel marginals joined by the Gumbel\u2013Hougaard copula.',
    facts: ['Each marginal is the standard Gumbel law \\(F(x) = e^{-e^{-x}}\\), mean \\(\\gamma = 0.5772\\), variance \\(\\pi^2/6\\).',
      '\\(\\text{Corr}(X, Y) = 1 - 1/m^2\\) and Kendall\u2019s \\(\\tau = 1 - 1/m\\).', 'Upper tail dependence \\(2 - 2^{1/m}\\): big floods tend to come together.'],
    notice: ['Raise \\(m\\): the surface draws in along the diagonal, with its long tail towards the upper right.'],
    history: 'E. J. Gumbel (1960); bivariate extreme-value theory goes back to Finkelstein (1953) and Tiago de Oliveira (1958).',
    learn: ['joint', 'extreme', 'copula'] });

  function mixV(x, y, t) {
    var a = Math.exp(-x), b = Math.exp(-y), s = a + b;
    return { a: a, b: b, s: s, V: s - t * a * b / s, Va: 1 - t * b * b / (s * s), Vb: 1 - t * a * a / (s * s) };
  }
  add({ id: 'bev-mixed', group: 'extreme', name: 'Bivariate extreme-value (mixed model)', kind: 'c',
    params: [P('t', 'θ (0 = independent, 1 = strongest)', 0, 1, 0.05, 0.7)],
    range: function () { return { x: [-2.5, 7], y: [-2.5, 7] }; },
    pdf: function (x, y, p) {
      var q = mixV(x, y, p.t);
      if (!isFinite(q.V) || q.V > 745) return 0;
      return Math.exp(-q.V) * q.a * q.b * (q.Va * q.Vb + 2 * p.t * q.a * q.b / (q.s * q.s * q.s));
    },
    mom: function (p) { var v = PI * PI / 6, c = Math.acos(1 - p.t / 2); return { mx: EULER, my: EULER, vx: v, vy: v, cov: c * c }; },
    tau: function (p) { return integrate1(function (t) { return 2 * p.t * t * (1 - t) / (1 - p.t * t * (1 - t)); }, 0, 1, [], 8); },
    sample: function (p, R) {
      // X is Gumbel; given X = x, solve G(y | x) = w, where G = exp(-b + θab/(a+b)) (1 - θb²/(a+b)²), b = e^{-y}
      var a = R.exp(), x = -Math.log(a), w = R.u(), lo = -40, hi = 40;
      for (var i = 0; i < 60; i++) {
        var m = 0.5 * (lo + hi), b = Math.exp(-m), s = a + b;
        var G = Math.exp(-b + p.t * a * b / s) * (1 - p.t * b * b / (s * s));
        if (G < w) lo = m; else hi = m;
      }
      return [x, 0.5 * (lo + hi)];
    },
    sampler: '\\(X\\) from the Gumbel law; then \\(Y\\) by inverting its conditional distribution function given \\(X = x\\) (bisection; the function is known in closed form).',
    tex: 'F(x,y)=\\exp\\left\\{-e^{-x}-e^{-y}+\\frac{\\theta}{e^{x}+e^{y}}\\right\\}',
    support: 'the whole plane',
    about: 'Another limit law for pairs of maxima, with Gumbel marginals. Its dependence is limited: even at \\(\\theta = 1\\) the correlation is only about 0.66.',
    facts: ['\\(\\text{Corr}(X, Y) = \\frac{6}{\\pi^2}\\left[\\cos^{-1}(1 - \\theta/2)\\right]^2\\).', '\\(\\theta = 0\\) is independence; \\(\\theta = 1\\) is the strongest dependence the model allows.',
      'Its Pickands dependence function is the quadratic \\(A(t) = 1 - \\theta t(1-t)\\).'],
    notice: ['Compare with the logistic model at a similar correlation: the mixed model has no way to concentrate on the diagonal.'],
    history: 'Gumbel (1962) and Sibuya (1960).',
    learn: ['joint', 'extreme'] });

  /* ---------------- More copulas ---------------- */
  function evRho(Afn, p) { return 12 * integrate1(function (t) { var a = 1 + Afn(t, p); return 1 / (a * a); }, 0, 1, [0.5], 16) - 3; }
  function evMom(rho) { return function (p) { return { mx: 0.5, my: 0.5, vx: 1 / 12, vy: 1 / 12, cov: rho(p) / 12 }; }; }

  var joeH = function (u, v, p) {
    var a = Math.pow(1 - u, p.t), b = Math.pow(1 - v, p.t), P1 = a + b - a * b;
    return Math.pow(P1, 1 / p.t - 1) * Math.pow(1 - u, p.t - 1) * (1 - b);
  };
  copula({ id: 'joe', name: 'Joe copula', params: [P('t', 'θ', 1, 8, 0.1, 2.5)],
    pdf: function (u, v, p) {
      if (u <= 0 || u >= 1 || v <= 0 || v >= 1) return 0;
      var t = p.t, a = Math.pow(1 - u, t), b = Math.pow(1 - v, t), P1 = a + b - a * b;
      return Math.pow(P1, 1 / t - 2) * Math.pow((1 - u) * (1 - v), t - 1) * (t - 1 + P1);
    },
    cdf: function (u, v, p) { var a = Math.pow(1 - u, p.t), b = Math.pow(1 - v, p.t); return 1 - Math.pow(a + b - a * b, 1 / p.t); },
    tau: function (p) {
      var t = p.t, s = 0, N = 4000;
      for (var k = 1; k <= N; k++) s += 1 / (k * (t * k + 2) * (t * (k - 1) + 2));
      s += 1 / (2 * t * t * (N + 0.5) * (N + 0.5));      // the tail beyond N, from the integral of 1/(θ²k³)
      return 1 - 4 * s;
    },
    sample: hsampler(joeH),
    sampler: '\\(U\\) uniform, then \\(V\\) by inverting \\(\\partial C/\\partial u\\) at a second uniform (bisection).',
    tex: 'C(u,v)=1-\\left[\\bar u^\\theta+\\bar v^\\theta-\\bar u^\\theta\\bar v^\\theta\\right]^{1/\\theta},\\quad \\bar u=1-u,\\ \\bar v=1-v',
    about: 'An Archimedean copula with dependence in the upper-right corner, stronger there than the Gumbel copula with the same \\(\\tau\\).',
    facts: ['\\(\\theta = 1\\) is independence.', 'Upper tail dependence \\(2 - 2^{1/\\theta}\\); no lower tail dependence.',
      'Kendall\u2019s \\(\\tau = 1 - 4\\sum_{k\\ge1}\\frac{1}{k(\\theta k+2)(\\theta(k-1)+2)}\\).'],
    notice: ['Compare with the Gumbel copula: Joe\u2019s surface is flatter in the middle and steeper at (1, 1).'],
    history: 'H. Joe (1993); see his book Multivariate Models and Dependence Concepts (1997).' });

  var galA = function (t, p) { return 1 - Math.pow(Math.pow(1 - t, -p.t) + Math.pow(t, -p.t), -1 / p.t); };
  function galL(u, v, p) {
    var x = -Math.log(u), y = -Math.log(v), Sg = Math.pow(x, -p.t) + Math.pow(y, -p.t);
    return { x: x, y: y, Sg: Sg, l: x + y - Math.pow(Sg, -1 / p.t) };
  }
  var galH = function (u, v, p) { var q = galL(u, v, p); return Math.exp(-q.l) * (1 - Math.pow(q.Sg, -1 / p.t - 1) * Math.pow(q.x, -p.t - 1)) / u; };
  var galRho = function (p) { return evRho(galA, p); };
  copula({ id: 'galambos', name: 'Galambos copula', params: [P('t', 'θ', 0.2, 5, 0.1, 1.5)],
    pdf: function (u, v, p) {
      if (u <= 0 || u >= 1 || v <= 0 || v >= 1) return 0;
      var q = galL(u, v, p), t = p.t;
      var lx = 1 - Math.pow(q.Sg, -1 / t - 1) * Math.pow(q.x, -t - 1), ly = 1 - Math.pow(q.Sg, -1 / t - 1) * Math.pow(q.y, -t - 1);
      var mixed = (1 + t) * Math.pow(q.Sg, -1 / t - 2) * Math.pow(q.x * q.y, -t - 1);
      return Math.exp(-q.l) / (u * v) * (lx * ly + mixed);
    },
    cdf: function (u, v, p) { return Math.exp(-galL(u, v, p).l); },
    rhoS: galRho, mom: evMom(galRho),
    sample: hsampler(galH),
    sampler: '\\(U\\) uniform, then \\(V\\) by inverting \\(\\partial C/\\partial u\\) at a second uniform (bisection).',
    tex: 'C(u,v)=uv\\exp\\left\\{\\left[(-\\ln u)^{-\\theta}+(-\\ln v)^{-\\theta}\\right]^{-1/\\theta}\\right\\}',
    about: 'An extreme-value copula, the limit for maxima of many laws whose tails are like the Pareto. Large values come together.',
    facts: ['Upper tail dependence \\(2^{-1/\\theta}\\).', 'Pickands function \\(A(t) = 1 - \\left[t^{-\\theta} + (1-t)^{-\\theta}\\right]^{-1/\\theta}\\); Spearman\u2019s \\(\\rho_S = 12\\int_0^1 \\frac{dt}{[1 + A(t)]^2} - 3\\).',
      'Close to the Gumbel\u2013Hougaard copula for matching \\(\\tau\\): the two are hard to tell apart from data.'],
    notice: ['Raise \\(\\theta\\): the ridge along the diagonal rises towards (1, 1).'],
    history: 'J. Galambos (1975).' });

  function hrW(x, y, l) { return 1 / l + (l / 2) * Math.log(x / y); }
  var hrA = function (t, p) { var l = p.l; return (1 - t) * S.normCdf(1 / l + (l / 2) * Math.log((1 - t) / t)) + t * S.normCdf(1 / l + (l / 2) * Math.log(t / (1 - t))); };
  var hrH = function (u, v, p) {
    var x = -Math.log(u), y = -Math.log(v), w1 = hrW(x, y, p.l), w2 = hrW(y, x, p.l);
    return Math.exp(-(x * S.normCdf(w1) + y * S.normCdf(w2))) * S.normCdf(w1) / u;
  };
  var hrRho = function (p) { return evRho(hrA, p); };
  copula({ id: 'husler-reiss', name: 'Hüsler–Reiss copula', params: [P('l', 'λ (0 = independent)', 0.2, 5, 0.1, 1.5)],
    pdf: function (u, v, p) {
      if (u <= 0 || u >= 1 || v <= 0 || v >= 1) return 0;
      var x = -Math.log(u), y = -Math.log(v), w1 = hrW(x, y, p.l), w2 = hrW(y, x, p.l);
      var C = Math.exp(-(x * S.normCdf(w1) + y * S.normCdf(w2)));
      return C / (u * v) * (S.normCdf(w1) * S.normCdf(w2) + p.l * S.normPdf(w1) / (2 * y));
    },
    cdf: function (u, v, p) { var x = -Math.log(u), y = -Math.log(v); return Math.exp(-(x * S.normCdf(hrW(x, y, p.l)) + y * S.normCdf(hrW(y, x, p.l)))); },
    rhoS: hrRho, mom: evMom(hrRho),
    sample: hsampler(hrH),
    sampler: '\\(U\\) uniform, then \\(V\\) by inverting \\(\\partial C/\\partial u\\) at a second uniform (bisection).',
    tex: 'C(u,v)=\\exp\\left\\{-x\\,\\Phi\\!\\left(\\tfrac1\\lambda+\\tfrac\\lambda2\\ln\\tfrac xy\\right)-y\\,\\Phi\\!\\left(\\tfrac1\\lambda+\\tfrac\\lambda2\\ln\\tfrac yx\\right)\\right\\},\\quad x=-\\ln u,\\ y=-\\ln v',
    about: 'The extreme-value copula that arises from maxima of bivariate normal pairs whose correlation creeps up to 1 as the sample grows.',
    facts: ['\\(\\lambda \\to 0\\) gives independence and \\(\\lambda \\to \\infty\\) the comonotone copula \\(U = V\\).', 'Upper tail dependence \\(2 - 2\\Phi(1/\\lambda)\\).',
      'Used for joint extremes of rainfall or wind at nearby sites.'],
    notice: ['The surface resembles the Gumbel\u2013Hougaard copula; the differences are in the corner (1, 1).'],
    history: 'J. H\u00fcsler and R.-D. Reiss (1989).' });

  var gbH = function (u, v, p) { var lv = Math.log(v); return v * Math.exp(-p.t * Math.log(u) * lv) * (1 - p.t * lv); };
  var gbRho = function (p) { return 12 * integrate1(function (a) { return Math.exp(-2 * a) / (2 + p.t * a); }, 0, 40, [1, 3, 10], 16) - 3; };
  copula({ id: 'gumbel-barnett', name: 'Gumbel–Barnett copula', params: [P('t', 'θ (0 = independent)', 0.05, 1, 0.05, 0.6)],
    pdf: function (u, v, p) {
      if (u <= 0 || u >= 1 || v <= 0 || v >= 1) return 0;
      var a = Math.log(u), b = Math.log(v);
      return Math.exp(-p.t * a * b) * ((1 - p.t * a) * (1 - p.t * b) - p.t);
    },
    cdf: function (u, v, p) { return u * v * Math.exp(-p.t * Math.log(u) * Math.log(v)); },
    tau: function (p) { return 1 - 4 / p.t * integrate1(function (t) { var l = 1 - p.t * Math.log(t); return t * l * Math.log(l); }, 0, 1, [1e-4, 1e-3, 0.01, 0.1], 16); },
    rhoS: gbRho, mom: evMom(gbRho),
    sample: hsampler(gbH),
    sampler: '\\(U\\) uniform, then \\(V\\) by inverting \\(\\partial C/\\partial u\\) at a second uniform (bisection).',
    tex: 'C(u,v)=uv\\,e^{-\\theta\\ln u\\ln v},\\qquad c(u,v)=e^{-\\theta\\ln u\\ln v}\\left[(1-\\theta\\ln u)(1-\\theta\\ln v)-\\theta\\right]',
    about: 'Negative dependence only. It is the copula of Gumbel\u2019s Type I bivariate exponential, read through the survival functions.',
    facts: ['An Archimedean copula with generator \\(\\ln(1 - \\theta\\ln t)\\).', 'Spearman\u2019s \\(\\rho_S\\) lies between about \\(-0.52\\) (at \\(\\theta = 1\\)) and 0.',
      'No tail dependence.'],
    notice: ['Compare with the Gumbel Type I exponential page: the same dependence, shown on the unit square.'],
    history: 'Gumbel (1960) and Barnett (1980).' });

  copula({ id: 'clayton-survival', name: 'Survival Clayton copula', params: [P('t', 'θ', 0.1, 8, 0.1, 2)],
    pdf: function (u, v, p) { return A.byId('clayton').pdf(1 - u, 1 - v, p); },
    cdf: function (u, v, p) { return u + v - 1 + A.byId('clayton').cdf(1 - u, 1 - v, p); },
    tau: function (p) { return p.t / (p.t + 2); },
    sample: function (p, R) { var q = A.byId('clayton').sample(p, R); return [1 - q[0], 1 - q[1]]; },
    sampler: 'A Clayton pair \\((U, V)\\), turned round: \\((1 - U, 1 - V)\\).',
    tex: '\\hat C(u,v)=u+v-1+\\left[(1-u)^{-\\theta}+(1-v)^{-\\theta}-1\\right]^{-1/\\theta}',
    about: 'The Clayton copula rotated by 180 degrees: the strong dependence now sits in the upper-right corner.',
    facts: ['Kendall\u2019s \\(\\tau = \\theta/(\\theta + 2)\\), as for the Clayton copula.', 'Upper tail dependence \\(2^{-1/\\theta}\\); none in the lower tail.',
      'Any copula can be rotated this way: \\(\\hat C\\) is the copula of \\((1 - U, 1 - V)\\).'],
    notice: ['Open the Clayton copula in another tab: the two surfaces are mirror images through the centre.'],
    history: 'Rotations of copulas are standard; see Nelsen, An Introduction to Copulas (2006).' });

  copula({ id: 'gumbel-survival', name: 'Survival Gumbel copula', params: [P('t', 'θ', 1, 6, 0.1, 2)],
    pdf: function (u, v, p) { return A.byId('gumbel-copula').pdf(1 - u, 1 - v, p); },
    cdf: function (u, v, p) { return u + v - 1 + A.byId('gumbel-copula').cdf(1 - u, 1 - v, p); },
    tau: function (p) { return 1 - 1 / p.t; },
    sample: function (p, R) { var q = A.byId('gumbel-copula').sample(p, R); return [1 - q[0], 1 - q[1]]; },
    sampler: 'A Gumbel\u2013Hougaard pair \\((U, V)\\), turned round: \\((1 - U, 1 - V)\\).',
    tex: '\\hat C(u,v)=u+v-1+\\exp\\left\\{-\\left[(-\\ln(1-u))^\\theta+(-\\ln(1-v))^\\theta\\right]^{1/\\theta}\\right\\}',
    about: 'The Gumbel\u2013Hougaard copula rotated by 180 degrees: small values now come together.',
    facts: ['Kendall\u2019s \\(\\tau = 1 - 1/\\theta\\).', 'Lower tail dependence \\(2 - 2^{1/\\theta}\\); none in the upper tail.',
      'A rival to the Clayton copula for joint crashes, with a different shape away from the corner.'],
    notice: ['Compare with the Clayton copula at the same \\(\\tau\\): the spike at (0, 0) is broader here.'],
    history: 'See Nelsen (2006) on rotated copulas.' });

  var hkH = function (u, v, p) { return v * (1 + p.t * (1 - (1 + p.q) * Math.pow(u, p.q)) * (1 - Math.pow(v, p.q))); };
  copula({ id: 'huang-kotz', name: 'Huang–Kotz (extended FGM) copula', params: [P('t', 'θ', -1, 2, 0.05, 0.5), P('q', 'p (power; 1 gives FGM)', 0.5, 3, 0.1, 1.5)],
    check: function (p) {
      var lo = -Math.min(1, 1 / (p.q * p.q)), hi = 1 / p.q;
      return (p.t < lo - 1e-12 || p.t > hi + 1e-12) ? 'For p = ' + p.q + ', θ must lie between ' + lo.toFixed(3) + ' and ' + hi.toFixed(3) + ' (otherwise the density goes negative).' : null;
    },
    pdf: function (u, v, p) {
      if (u <= 0 || u >= 1 || v <= 0 || v >= 1) return 0;
      return 1 + p.t * (1 - (1 + p.q) * Math.pow(u, p.q)) * (1 - (1 + p.q) * Math.pow(v, p.q));
    },
    cdf: function (u, v, p) { return u * v * (1 + p.t * (1 - Math.pow(u, p.q)) * (1 - Math.pow(v, p.q))); },
    rhoS: function (p) { return 3 * p.t * p.q * p.q / Math.pow(p.q + 2, 2); },
    mom: function (p) { return { mx: 0.5, my: 0.5, vx: 1 / 12, vy: 1 / 12, cov: p.t * p.q * p.q / (4 * Math.pow(p.q + 2, 2)) }; },
    sample: hsampler(hkH),
    sampler: '\\(U\\) uniform, then \\(V\\) by inverting \\(\\partial C/\\partial u\\) at a second uniform (bisection).',
    tex: 'C(u,v)=uv\\left[1+\\theta(1-u^p)(1-v^p)\\right],\\qquad c(u,v)=1+\\theta\\left[1-(1+p)u^p\\right]\\left[1-(1+p)v^p\\right]',
    about: 'FGM with one more parameter, which widens the range of dependence it can show (though it stays modest).',
    facts: ['\\(p = 1\\) is the FGM copula.', 'Spearman\u2019s \\(\\rho_S = \\frac{3\\theta p^2}{(p+2)^2}\\); the allowed \\(\\theta\\) runs from \\(-\\min(1, 1/p^2)\\) to \\(1/p\\).',
      'The largest positive \\(\\rho_S\\) it can reach is \\(3p/(p+2)^2\\), at most \\(3/8\\) (at \\(p = 2\\)).'],
    notice: ['At \\(p = 2\\) and the largest \\(\\theta\\), compare the surface with FGM at \\(\\theta = 1\\).'],
    history: 'J. S. Huang and S. Kotz (1999).' });

  /* ---------------- More discrete laws ---------------- */
  disc({ id: 'dirichlet-multinomial', name: 'Dirichlet-multinomial (bivariate Pólya)', params: [P('n', 'n (trials)', 1, 30, 1, 10, 'int'), P('a1', 'α₁', 0.2, 8, 0.1, 2), P('a2', 'α₂', 0.2, 8, 0.1, 3), P('a3', 'α₃ (third category)', 0.2, 8, 0.1, 2)],
    range: function (p) { return { x: [0, p.n], y: [0, p.n] }; },
    pmf: function (i, j, p) {
      var k = p.n - i - j; if (i < 0 || j < 0 || k < 0) return 0;
      var As = p.a1 + p.a2 + p.a3;
      return Math.exp(lfact(p.n) - lfact(i) - lfact(j) - lfact(k) + lgamma(As) - lgamma(p.n + As) +
        lgamma(i + p.a1) - lgamma(p.a1) + lgamma(j + p.a2) - lgamma(p.a2) + lgamma(k + p.a3) - lgamma(p.a3));
    },
    mom: function (p) {
      var As = p.a1 + p.a2 + p.a3, f = p.n * (p.n + As) / (As * As * (1 + As));
      return { mx: p.n * p.a1 / As, my: p.n * p.a2 / As, vx: f * p.a1 * (As - p.a1), vy: f * p.a2 * (As - p.a2), cov: -f * p.a1 * p.a2 };
    },
    regYX: function (x, p) { return (p.n - x) * p.a2 / (p.a2 + p.a3); }, regXY: function (y, p) { return (p.n - y) * p.a1 / (p.a1 + p.a3); },
    sample: function (p, R) {
      var g1 = R.gamma(p.a1), g2 = R.gamma(p.a2), g3 = R.gamma(p.a3), s = g1 + g2 + g3, x = 0, y = 0;
      for (var t = 0; t < p.n; t++) { var u = R.u() * s; if (u < g1) x++; else if (u < g1 + g2) y++; }
      return [x, y];
    },
    sampler: 'Category chances \\((P_1, P_2, P_3)\\) from a Dirichlet law (three gammas over their sum), then \\(n\\) trials with those chances.',
    tex: 'P(x,y)=\\frac{n!}{x!\\,y!\\,z!}\\,\\frac{\\Gamma(\\alpha_0)}{\\Gamma(n+\\alpha_0)}\\,\\frac{\\Gamma(x+\\alpha_1)\\Gamma(y+\\alpha_2)\\Gamma(z+\\alpha_3)}{\\Gamma(\\alpha_1)\\Gamma(\\alpha_2)\\Gamma(\\alpha_3)},\\quad z=n-x-y,\\ \\alpha_0=\\sum\\alpha_i',
    support: 'whole numbers with \\(x + y \\le n\\)',
    about: 'A trinomial whose category chances are themselves uncertain: the counts spread out more than the trinomial allows (over-dispersion).',
    facts: ['Each count is beta-binomial.', 'Variances and covariance are the trinomial ones multiplied by \\(\\frac{n + \\alpha_0}{1 + \\alpha_0}\\).',
      'P\u00f3lya\u2019s urn gives the same law: draw a ball, put it back with another of the same colour.', '\\(E(Y \\mid X = x) = (n - x)\\frac{\\alpha_2}{\\alpha_2 + \\alpha_3}\\): a straight line.'],
    notice: ['Make all three \\(\\alpha\\)s large: the bars settle down to a trinomial.'], history: 'Mosimann (1962); the urn is due to Eggenberger and P\u00f3lya (1923).', learn: ['jointd', 'multinomial', 'compound'] });

  function bpois(i, j, l1, l2, l12) {
    if (i < 0 || j < 0) return 0;
    var s = 0;
    for (var k = 0; k <= Math.min(i, j); k++) {
      if (k > 0 && l12 === 0) break;
      var lt = -(l1 + l2 + l12) + (i - k > 0 ? (i - k) * Math.log(l1) : 0) + (j - k > 0 ? (j - k) * Math.log(l2) : 0) - lfact(i - k) - lfact(j - k) - lfact(k) + (k > 0 ? k * Math.log(l12) : 0);
      if ((i - k > 0 && l1 === 0) || (j - k > 0 && l2 === 0)) continue;
      s += Math.exp(lt);
    }
    return s;
  }
  var BP3 = function () { return [P('l1', 'λ₁', 0.1, 8, 0.1, 2), P('l2', 'λ₂', 0.1, 8, 0.1, 1.5), P('l12', 'λ₁₂ (common part)', 0, 6, 0.1, 1)]; };
  function bpRange(p, extra) { var a = p.l1 + p.l12 + (extra || 0), b = p.l2 + p.l12 + (extra || 0); return { x: [0, Math.ceil(a + 4.5 * Math.sqrt(a) + 2)], y: [0, Math.ceil(b + 4.5 * Math.sqrt(b) + 2)] }; }
  disc({ id: 'zip2', name: 'Zero-inflated bivariate Poisson', params: [P('w', 'π (extra chance of (0, 0))', 0, 0.8, 0.01, 0.3)].concat(BP3()),
    range: function (p) { return bpRange(p); },
    pmf: function (i, j, p) { return (1 - p.w) * bpois(i, j, p.l1, p.l2, p.l12) + (i === 0 && j === 0 ? p.w : 0); },
    mom: function (p) {
      var m1 = p.l1 + p.l12, m2 = p.l2 + p.l12, q = 1 - p.w;
      return { mx: q * m1, my: q * m2, vx: q * m1 + p.w * q * m1 * m1, vy: q * m2 + p.w * q * m2 * m2, cov: q * p.l12 + p.w * q * m1 * m2 };
    },
    sample: function (p, R) { if (R.u() < p.w) return [0, 0]; var z = R.poisson(p.l12); return [R.poisson(p.l1) + z, R.poisson(p.l2) + z]; },
    sampler: 'With chance \\(\\pi\\) the pair is \\((0, 0)\\); otherwise it is a bivariate Poisson pair \\(Z_1 + Z_{12},\\ Z_2 + Z_{12}\\).',
    tex: 'P(x,y)=\\pi\\,\\mathbf 1\\{x=y=0\\}+(1-\\pi)\\,P_{\\text{BP}}(x,y;\\lambda_1,\\lambda_2,\\lambda_{12})',
    support: '\\(x, y = 0, 1, 2, \\ldots\\)',
    about: 'Counts with too many double zeros: for example, visits to a doctor and to a hospital, where many people use neither.',
    facts: ['\\(E(X) = (1 - \\pi)(\\lambda_1 + \\lambda_{12})\\).', '\\(\\text{Cov}(X, Y) = (1 - \\pi)\\lambda_{12} + \\pi(1 - \\pi)\\mu_1\\mu_2\\): the extra zeros alone make the counts positively related.',
      'Each marginal is a zero-inflated Poisson, with variance larger than its mean.'],
    notice: ['Set \\(\\lambda_{12} = 0\\): the counts are still correlated, only because of the extra zeros.'], history: 'Zero-inflated models: Lambert (1992); the bivariate form is in Karlis and Ntzoufras (2003).', learn: ['jointd', 'poisson', 'mixture'] });

  disc({ id: 'diag-inflated', name: 'Diagonal-inflated bivariate Poisson', params: BP3().concat([P('w', 'p (chance of a tie)', 0, 0.8, 0.01, 0.25), P('th', 'θ (mean of the tied value)', 0.1, 6, 0.1, 1.5)]),
    range: function (p) { return bpRange(p, p.th); },
    pmf: function (i, j, p) {
      var d = i === j && i >= 0 ? Math.exp(-p.th + (i > 0 ? i * Math.log(p.th) : 0) - lfact(i)) : 0;
      return (1 - p.w) * bpois(i, j, p.l1, p.l2, p.l12) + p.w * d;
    },
    mom: function (p) {
      var m1 = p.l1 + p.l12, m2 = p.l2 + p.l12, q = 1 - p.w, t = p.th;
      var mx = q * m1 + p.w * t, my = q * m2 + p.w * t;
      return { mx: mx, my: my, vx: q * (m1 + m1 * m1) + p.w * (t + t * t) - mx * mx, vy: q * (m2 + m2 * m2) + p.w * (t + t * t) - my * my,
        cov: q * (p.l12 + m1 * m2) + p.w * (t + t * t) - mx * my };
    },
    sample: function (p, R) { if (R.u() < p.w) { var d = R.poisson(p.th); return [d, d]; } var z = R.poisson(p.l12); return [R.poisson(p.l1) + z, R.poisson(p.l2) + z]; },
    sampler: 'With chance \\(p\\) a tie \\((D, D)\\), \\(D \\sim \\text{Poisson}(\\theta)\\); otherwise a bivariate Poisson pair.',
    tex: 'P(x,y)=(1-p)\\,P_{\\text{BP}}(x,y)+p\\,\\mathbf 1\\{x=y\\}\\,e^{-\\theta}\\theta^x/x!',
    support: '\\(x, y = 0, 1, 2, \\ldots\\)',
    about: 'A model for football scores and similar paired counts, where draws happen more often than independent (or bivariate Poisson) goals would give.',
    facts: ['Ties (\\(x = y\\)) get extra probability; the rest of the table is a bivariate Poisson.', 'The marginals are mixtures of two Poisson laws.',
      'Fitting \\(p\\) tells you how much more common draws are than the plain model expects.'],
    notice: ['Raise \\(p\\): a row of taller bars appears along the diagonal.'], history: 'D. Karlis and I. Ntzoufras (2003), for football scores.', learn: ['jointd', 'poisson', 'mixture'] });

  disc({ id: 'binomial-thinning', name: 'Binomial with binomial thinning', params: [P('n', 'n (trials)', 1, 30, 1, 12, 'int'), P('p', 'p (chance of X-success)', 0.05, 0.95, 0.01, 0.6), P('q', 'q (chance a success is kept)', 0.05, 0.95, 0.01, 0.5)],
    range: function (p) { return { x: [0, p.n], y: [0, p.n] }; },
    pmf: function (i, j, p) {
      if (i < 0 || j < 0 || j > i || i > p.n) return 0;
      return Math.exp(lfact(p.n) - lfact(i) - lfact(p.n - i) + i * Math.log(p.p) + (p.n - i) * Math.log(1 - p.p) +
        lfact(i) - lfact(j) - lfact(i - j) + j * Math.log(p.q) + (i - j) * Math.log(1 - p.q));
    },
    mom: function (p) {
      var n = p.n, a = p.p, b = p.q;
      return { mx: n * a, my: n * a * b, vx: n * a * (1 - a), vy: n * a * b * (1 - a * b), cov: b * n * a * (1 - a) };
    },
    regYX: function (x, p) { return p.q * x; },
    sample: function (p, R) { var x = R.binom(p.n, p.p); return [x, R.binom(x, p.q)]; },
    sampler: '\\(X \\sim \\text{Bin}(n, p)\\), then \\(Y \\sim \\text{Bin}(X, q)\\): each of the \\(X\\) successes is kept with chance \\(q\\).',
    tex: 'P(x,y)=\\binom nx p^x(1-p)^{n-x}\\binom xy q^y(1-q)^{x-y},\\quad 0\\le y\\le x\\le n',
    support: 'whole numbers with \\(0 \\le y \\le x \\le n\\)',
    about: 'Two stages: \\(X\\) of \\(n\\) seeds germinate, then \\(Y\\) of those survive. The bars fill a triangle.',
    facts: ['\\(Y \\sim \\text{Bin}(n, pq)\\): thinning a binomial gives a binomial.', '\\(E(Y \\mid X = x) = qx\\) exactly: a straight-line regression through the origin.',
      '\\(\\text{Cov}(X, Y) = q\\,np(1 - p)\\).'],
    notice: ['Read the conditional panel at different \\(x\\): each slice is a binomial row with \\(x\\) trials.'], history: 'The thinning idea is used throughout queueing and population models.', learn: ['jointd', 'binomial', 'condexp'] });

  disc({ id: 'poisson-thinning', name: 'Poisson with binomial thinning', params: [P('l', 'λ (mean of X)', 0.2, 15, 0.1, 5), P('q', 'q (chance each event is kept)', 0.05, 0.95, 0.01, 0.4)],
    range: function (p) { var top = Math.ceil(p.l + 4.5 * Math.sqrt(p.l) + 2); return { x: [0, top], y: [0, top] }; },
    pmf: function (i, j, p) {
      if (i < 0 || j < 0 || j > i) return 0;
      return Math.exp(-p.l + i * Math.log(p.l) - lfact(j) - lfact(i - j) + j * Math.log(p.q) + (i - j) * Math.log(1 - p.q));
    },
    mom: function (p) { return { mx: p.l, my: p.l * p.q, vx: p.l, vy: p.l * p.q, cov: p.l * p.q }; },
    regYX: function (x, p) { return p.q * x; }, regXY: function (y, p) { return y + p.l * (1 - p.q); },
    sample: function (p, R) { var x = R.poisson(p.l); return [x, R.binom(x, p.q)]; },
    sampler: '\\(X \\sim \\text{Poisson}(\\lambda)\\), then \\(Y \\sim \\text{Bin}(X, q)\\).',
    tex: 'P(x,y)=e^{-\\lambda}\\frac{\\lambda^x}{x!}\\binom xy q^y(1-q)^{x-y},\\quad 0\\le y\\le x',
    support: 'whole numbers with \\(0 \\le y \\le x\\)',
    about: 'Events arrive as a Poisson count \\(X\\) and each is recorded with chance \\(q\\); \\(Y\\) is the number recorded.',
    facts: ['\\(Y \\sim \\text{Poisson}(\\lambda q)\\), and the missed events \\(X - Y \\sim \\text{Poisson}(\\lambda(1 - q))\\) are independent of \\(Y\\).',
      'So this is the bivariate Poisson with \\(\\lambda_{12} = \\lambda q\\), \\(\\lambda_1 = \\lambda(1 - q)\\) and \\(\\lambda_2 = 0\\).',
      '\\(E(Y \\mid X = x) = qx\\) and \\(E(X \\mid Y = y) = y + \\lambda(1 - q)\\): both regressions are straight lines.'],
    notice: ['Both regression lines are straight, but they are not the same line: compare their slopes.'], history: 'R\u00e9nyi (1956) on thinning of point processes.', learn: ['jointd', 'poisson', 'compound'] });

  /* ---------------- More trivariate laws ---------------- */
  tri({ id: 'tri-lognormal', name: 'Trivariate lognormal', kind: 'c3', params: [P('s1', 'σ₁ (of ln X)', 0.2, 1, 0.05, 0.4), P('s2', 'σ₂ (of ln Y)', 0.2, 1, 0.05, 0.4), P('s3', 'σ₃ (of ln Z)', 0.2, 1, 0.05, 0.4),
    P('r12', 'ρ₁₂ (of the logs)', -0.9, 0.9, 0.05, 0.5), P('r13', 'ρ₁₃', -0.9, 0.9, 0.05, 0.3), P('r23', 'ρ₂₃', -0.9, 0.9, 0.05, 0.2)], check: CORR3,
    range: function (p) { return { x: [0, Math.exp(3 * p.s1)], y: [0, Math.exp(3 * p.s2)], z: [0, Math.exp(3 * p.s3)] }; },
    prep: function (p) { var Sg = sig3(p); return { S: Sg, Si: S.invertMatrix(Sg), det: det3(Sg), L: chol3(Sg) }; },
    pdf3: function (x, y, z, p, c) {
      if (x <= 0 || y <= 0 || z <= 0) return 0;
      return Math.exp(-0.5 * quad3(Math.log(x), Math.log(y), Math.log(z), c.Si)) / (Math.pow(2 * PI, 1.5) * Math.sqrt(c.det) * x * y * z);
    },
    mom3: function (p, c) {
      var s = [p.s1, p.s2, p.s3], m = s.map(function (v) { return Math.exp(v * v / 2); });
      return { m: m, S: c.S.map(function (row, i) { return row.map(function (v, j) { return m[i] * m[j] * (Math.exp(v) - 1); }); }) };
    },
    sample: function (p, R, c) { var z = [R.norm(), R.norm(), R.norm()], L = c.L; return [Math.exp(L[0][0] * z[0]), Math.exp(L[1][0] * z[0] + L[1][1] * z[1]), Math.exp(L[2][0] * z[0] + L[2][1] * z[1] + L[2][2] * z[2])]; },
    sampler: 'A trivariate normal vector (Cholesky), each component exponentiated.',
    tex: 'f(x,y,z)=\\frac{\\exp\\left\\{-\\frac12\\mathbf w^\\top\\Sigma^{-1}\\mathbf w\\right\\}}{(2\\pi)^{3/2}|\\Sigma|^{1/2}\\,xyz},\\quad \\mathbf w=(\\ln x,\\ln y,\\ln z)',
    support: '\\(x, y, z > 0\\)',
    about: 'Three positive, right-skewed quantities (say, the prices of three shares a year ahead) whose logarithms are jointly normal.',
    facts: ['\\(E(X_i) = e^{\\sigma_i^2/2}\\) and \\(\\text{Cov}(X_i, X_j) = E(X_i)E(X_j)(e^{\\sigma_{ij}} - 1)\\).', 'The correlations of \\(X_i\\) are smaller in size than those of the logs, and cannot reach \\(-1\\).'],
    notice: ['The isosurfaces lean towards the origin and stretch out along the diagonal.'], history: 'The multivariate lognormal goes back to Galton\u2019s and McAlister\u2019s lognormal (1879).', learn: ['lognormal', 'mvn'] });

  tri({ id: 'tri-clayton', name: 'Clayton copula (trivariate)', kind: 'c3', bounded3: true, params: [P('t', 'θ', 0.2, 4, 0.1, 1)],
    range: function () { return { x: [0, 1], y: [0, 1], z: [0, 1] }; },
    pdf3: function (u, v, w, p) {
      if (u <= 0 || v <= 0 || w <= 0 || u >= 1 || v >= 1 || w >= 1) return 0;
      var t = p.t;
      return (1 + t) * (1 + 2 * t) * Math.pow(u * v * w, -t - 1) * Math.pow(Math.pow(u, -t) + Math.pow(v, -t) + Math.pow(w, -t) - 2, -1 / t - 3);
    },
    mom3: function (p) { var c = A.moments(A.byId('clayton'), { t: p.t }).cov; return { m: [0.5, 0.5, 0.5], S: [[1 / 12, c, c], [c, 1 / 12, c], [c, c, 1 / 12]] }; },
    sample: function (p, R) { var g = R.gamma(1 / p.t), f = function () { return Math.pow(1 + R.exp() / g, -1 / p.t); }; return [f(), f(), f()]; },
    sampler: 'One gamma frailty \\(W \\sim \\text{Gamma}(1/\\theta, 1)\\) shared by all three: \\(U_i = (1 + E_i/W)^{-1/\\theta}\\).',
    tex: 'C(u,v,w)=\\left(u^{-\\theta}+v^{-\\theta}+w^{-\\theta}-2\\right)^{-1/\\theta}',
    support: 'the unit cube; all three marginals are uniform',
    about: 'Three variables with the same Clayton dependence between every pair: joint lows come together.',
    facts: ['Every pair has the bivariate Clayton copula with the same \\(\\theta\\), so Kendall\u2019s \\(\\tau = \\theta/(\\theta + 2)\\) for each pair.', 'Archimedean copulas extend to more variables this simply, but only with one common dependence.'],
    notice: ['The isosurfaces crowd into the corner (0, 0, 0).'], history: 'Clayton (1978); the many-variable form follows from the frailty construction.', learn: ['copula', 'joint'] });

  tri({ id: 'tri-fgm', name: 'FGM copula (trivariate)', kind: 'c3', bounded3: true,
    params: [P('t12', 'θ₁₂', -1, 1, 0.05, 0.5), P('t13', 'θ₁₃', -1, 1, 0.05, 0.3), P('t23', 'θ₂₃', -1, 1, 0.05, 0.2), P('t123', 'θ₁₂₃ (three-way)', -1, 1, 0.05, 0)],
    check: function (p) {
      for (var a = -1; a <= 1; a += 2) for (var b = -1; b <= 1; b += 2) for (var c = -1; c <= 1; c += 2)
        if (1 + p.t12 * a * b + p.t13 * a * c + p.t23 * b * c + p.t123 * a * b * c < -1e-12) return 'These θs make the density negative in a corner of the cube; make them smaller in size.';
      return null;
    },
    range: function () { return { x: [0, 1], y: [0, 1], z: [0, 1] }; },
    pdf3: function (u, v, w, p) {
      if (u <= 0 || v <= 0 || w <= 0 || u >= 1 || v >= 1 || w >= 1) return 0;
      var a = 1 - 2 * u, b = 1 - 2 * v, c = 1 - 2 * w;
      return 1 + p.t12 * a * b + p.t13 * a * c + p.t23 * b * c + p.t123 * a * b * c;
    },
    mom3: function (p) { var k = 1 / 12, f = 1 / 36; return { m: [0.5, 0.5, 0.5], S: [[k, f * p.t12, f * p.t13], [f * p.t12, k, f * p.t23], [f * p.t13, f * p.t23, k]] }; },
    sample: function (p, R) {
      var u = R.u(), a = 1 - 2 * u, v = fgmInv(p.t12 * a, R.u()), b = 1 - 2 * v;
      var w = fgmInv((p.t13 * a + p.t23 * b + p.t123 * a * b) / (1 + p.t12 * a * b), R.u());
      return [u, v, w];
    },
    sampler: 'One variable at a time: \\(U\\) uniform; \\(V\\) given \\(U\\), then \\(W\\) given \\(U, V\\), each from a conditional distribution of the form \\(w + kw(1-w)\\), solved exactly.',
    tex: 'c(u,v,w)=1+\\theta_{12}ab+\\theta_{13}ac+\\theta_{23}bc+\\theta_{123}abc,\\quad a=1-2u,\\ b=1-2v,\\ c=1-2w',
    support: 'the unit cube; all three marginals are uniform',
    about: 'Weak dependence of any sign for each pair, plus a three-way term that no pair can see.',
    facts: ['\\(\\text{Cov}(U_i, U_j) = \\theta_{ij}/36\\).', 'With \\(\\theta_{12} = \\theta_{13} = \\theta_{23} = 0\\) and \\(\\theta_{123} \\ne 0\\), every pair is independent but the three are not: pairwise independence is not independence.'],
    notice: ['Set the three pair parameters to 0 and move \\(\\theta_{123}\\): the isosurfaces still bend.'], history: 'Johnson and Kotz (1975) on the multivariate FGM family.', learn: ['copula', 'indep'] });

  tri({ id: 'tri-gamma', name: 'Trivariate gamma (common component)', kind: 'c3',
    params: [P('a1', 'α₁', 1, 6, 0.1, 2), P('a2', 'α₂', 1, 6, 0.1, 2), P('a3', 'α₃', 1, 6, 0.1, 2), P('a0', 'α₀ (shared part)', 1, 4, 0.1, 1.5)],
    range: function (p) { var r = function (a) { var m = a + p.a0; return [0, m + 4 * Math.sqrt(m)]; }; return { x: r(p.a1), y: r(p.a2), z: r(p.a3) }; },
    prep: function (p) { return { l: [p.a0, p.a1, p.a2, p.a3].map(lgamma) }; },
    pdf3: function (x, y, z, p, c) {
      var m = Math.min(x, y, z); if (m <= 0) return 0;
      var lg = function (t, a, la) { return t <= 0 ? -Infinity : (a - 1) * Math.log(t) - t - la; };
      return integrate1(function (g) { return Math.exp(lg(g, p.a0, c.l[0]) + lg(x - g, p.a1, c.l[1]) + lg(y - g, p.a2, c.l[2]) + lg(z - g, p.a3, c.l[3])); }, 0, m, [], 3);
    },
    mom3: function (p) { var a = [p.a1, p.a2, p.a3]; return { m: a.map(function (v) { return v + p.a0; }), S: a.map(function (ai, i) { return a.map(function (aj, j) { return i === j ? ai + p.a0 : p.a0; }); }) }; },
    sample: function (p, R) { var g = R.gamma(p.a0); return [R.gamma(p.a1) + g, R.gamma(p.a2) + g, R.gamma(p.a3) + g]; },
    sampler: '\\(X_i = G_i + G_0\\) with four independent gamma variables.',
    tex: 'X_i=G_i+G_0,\\qquad f(x,y,z)=\\int_0^{\\min(x,y,z)}g_{\\alpha_0}(t)\\,g_{\\alpha_1}(x-t)\\,g_{\\alpha_2}(y-t)\\,g_{\\alpha_3}(z-t)\\,dt',
    support: '\\(x, y, z > 0\\)',
    about: 'Three totals that share one gamma part, as in three claims that include a common shock. The trivariate form of the Cheriyan law.',
    facts: ['\\(X_i \\sim \\text{Gamma}(\\alpha_i + \\alpha_0)\\).', 'Every covariance equals \\(\\alpha_0\\), so all correlations are positive.', 'The density is a one-dimensional integral (here by Gauss\u2013Legendre).'],
    notice: ['Raise \\(\\alpha_0\\): the isosurfaces stretch along the main diagonal.'], history: 'Cheriyan (1941) and Ramabhadran (1951); Mathai and Moschopoulos (1991) for more variables.', learn: ['gammad', 'joint'] });

  tri({ id: 'tri-neg-multinomial', name: 'Negative multinomial (trivariate)', kind: 'd3',
    params: [P('k', 'k (shape)', 1, 10, 0.5, 3), P('p1', 'p₁', 0.02, 0.5, 0.01, 0.15), P('p2', 'p₂', 0.02, 0.5, 0.01, 0.15), P('p3', 'p₃', 0.02, 0.5, 0.01, 0.15)],
    check: function (p) { return p.p1 + p.p2 + p.p3 >= 0.85 ? 'p₁ + p₂ + p₃ must be below 0.85 (p₀ = 1 − p₁ − p₂ − p₃ must stay away from 0).' : null; },
    range: function (p) {
      var p0 = 1 - p.p1 - p.p2 - p.p3, r = function (q) { var m = p.k * q / p0, v = p.k * q * (p0 + q) / (p0 * p0); return [0, Math.ceil(m + 4.5 * Math.sqrt(v) + 2)]; };
      return { x: r(p.p1), y: r(p.p2), z: r(p.p3) };
    },
    pmf3: function (i, j, l, p) {
      if (i < 0 || j < 0 || l < 0) return 0;
      var p0 = 1 - p.p1 - p.p2 - p.p3;
      return Math.exp(lgamma(p.k + i + j + l) - lgamma(p.k) - lfact(i) - lfact(j) - lfact(l) + p.k * Math.log(p0) + i * Math.log(p.p1) + j * Math.log(p.p2) + l * Math.log(p.p3));
    },
    mom3: function (p) {
      var p0 = 1 - p.p1 - p.p2 - p.p3, q = [p.p1, p.p2, p.p3];
      return { m: q.map(function (v) { return p.k * v / p0; }), S: q.map(function (a, i) { return q.map(function (b, j) { return i === j ? p.k * a * (p0 + a) / (p0 * p0) : p.k * a * b / (p0 * p0); }); }) };
    },
    sample: function (p, R) { var p0 = 1 - p.p1 - p.p2 - p.p3, g = R.gamma(p.k) / p0; return [R.poisson(g * p.p1), R.poisson(g * p.p2), R.poisson(g * p.p3)]; },
    sampler: 'A gamma-mixed Poisson: \\(\\Lambda \\sim \\text{Gamma}(k, 1)\\), then three independent Poisson counts with means \\(\\Lambda p_i/p_0\\).',
    tex: 'P(x,y,z)=\\frac{\\Gamma(k+x+y+z)}{\\Gamma(k)\\,x!\\,y!\\,z!}\\,p_0^k\\,p_1^x\\,p_2^y\\,p_3^z,\\quad p_0=1-p_1-p_2-p_3',
    support: 'whole numbers \\(x, y, z \\ge 0\\)',
    about: 'Three kinds of event counted until the \\(k\\)-th \u201cstop\u201d event, or three counts sharing a gamma-distributed rate (accident proneness).',
    facts: ['Each count is negative binomial; every covariance \\(k p_ip_j/p_0^2\\) is positive.', 'The bivariate version is on this atlas as the negative multinomial.'],
    notice: ['Raise \\(k\\) with the \\(p\\)s fixed: the cloud moves out and becomes rounder.'], history: 'Bates and Neyman (1952) on accident proneness.', learn: ['negbin', 'compound'] });

  tri({ id: 'tri-hypergeometric', name: 'Multivariate hypergeometric (four types)', kind: 'd3',
    params: [P('N1', 'N₁', 1, 20, 1, 6, 'int'), P('N2', 'N₂', 1, 20, 1, 8, 'int'), P('N3', 'N₃', 1, 20, 1, 5, 'int'), P('N4', 'N₄ (the fourth type)', 1, 20, 1, 9, 'int'), P('n', 'n (drawn without replacement)', 1, 30, 1, 10, 'int')],
    check: function (p) { return p.n > p.N1 + p.N2 + p.N3 + p.N4 ? 'n cannot exceed the number of items, N₁ + N₂ + N₃ + N₄.' : null; },
    range: function (p) { return { x: [0, Math.min(p.n, p.N1)], y: [0, Math.min(p.n, p.N2)], z: [0, Math.min(p.n, p.N3)] }; },
    pmf3: function (i, j, l, p) {
      var r = p.n - i - j - l;
      if (i < 0 || j < 0 || l < 0 || r < 0 || i > p.N1 || j > p.N2 || l > p.N3 || r > p.N4) return 0;
      var lc = function (a, b) { return lfact(a) - lfact(b) - lfact(a - b); }, N = p.N1 + p.N2 + p.N3 + p.N4;
      return Math.exp(lc(p.N1, i) + lc(p.N2, j) + lc(p.N3, l) + lc(p.N4, r) - lc(N, p.n));
    },
    mom3: function (p) {
      var N = p.N1 + p.N2 + p.N3 + p.N4, q = [p.N1 / N, p.N2 / N, p.N3 / N], f = N > 1 ? (N - p.n) / (N - 1) : 0;
      return { m: q.map(function (v) { return p.n * v; }), S: q.map(function (a, i) { return q.map(function (b, j) { return i === j ? p.n * a * (1 - a) * f : -p.n * a * b * f; }); }) };
    },
    sample: function (p, R) {
      var left = [p.N1, p.N2, p.N3, p.N4], tot = p.N1 + p.N2 + p.N3 + p.N4, c = [0, 0, 0];
      for (var t = 0; t < p.n; t++) {
        var u = R.u() * tot, k = 0, s = left[0];
        while (u >= s && k < 3) { k++; s += left[k]; }
        if (k < 3) c[k]++;
        left[k]--; tot--;
      }
      return c;
    },
    sampler: '\\(n\\) items drawn one at a time without replacement from \\(N_1 + N_2 + N_3 + N_4\\).',
    tex: 'P(x,y,z)=\\frac{\\binom{N_1}{x}\\binom{N_2}{y}\\binom{N_3}{z}\\binom{N_4}{n-x-y-z}}{\\binom{N}{n}},\\quad N=N_1+N_2+N_3+N_4',
    support: 'whole numbers with \\(x \\le N_1,\\ y \\le N_2,\\ z \\le N_3,\\ x + y + z \\le n\\)',
    about: 'Counts of three types in a sample drawn without replacement, as when a committee is chosen from four departments.',
    facts: ['Each count is hypergeometric.', 'The covariances are the multinomial ones times the finite population correction \\(\\frac{N - n}{N - 1}\\).'],
    notice: ['Make \\(n\\) close to \\(N\\): the cloud shrinks to a point, because almost every item is drawn.'], history: 'The many-type urn is in de Moivre (1712) and Laplace.', learn: ['hyper', 'multinomial'] });


  /* ================================================================== */
  /* Phase 3 (December 2026)                                             */
  /* ================================================================== */

  function lse(a, b) { var m = Math.max(a, b); return m === -Infinity ? m : m + Math.log(Math.exp(a - m) + Math.exp(b - m)); }
  function out01(u, v) { return u <= 0 || u >= 1 || v <= 0 || v >= 1; }
  var HSAMP = '\\(U\\) uniform, then \\(V\\) by inverting \\(\\partial C/\\partial u\\) at a second uniform (bisection).';

  /* An Archimedean copula C(u, v) = φ⁻¹(φ(u) + φ(v)) from its generator φ, given as
     C(u, v) in a numerically safe closed form, l1(t) = ln(−φ'(t)), l2(t) = ln φ''(t) and ratio(t) = φ(t)/φ'(t).
     Then c = −φ''(C) φ'(u) φ'(v) / φ'(C)³, ∂C/∂u = φ'(u)/φ'(C), and Kendall's τ = 1 + 4 ∫ φ/φ' (Genest and MacKay, 1986). */
  function arch(o) {
    var C = o.C, l1 = o.l1, l2 = o.l2;
    o.cdf = C;
    // Copulas with strong upper tails also give 1 − C directly (Cb), so that l1 and l2 keep their precision next to (1, 1).
    var Cw = function (u, v, p) {
      if (o.Cb) { var wb = o.Cb(u, v, p); return [1 - wb, wb]; }
      var w = Math.min(C(u, v, p), u, v);       // C ≤ min(u, v); this also mends rounding next to (1, 1)
      return [w, 1 - w];
    };
    o.pdf = function (u, v, p) {
      if (out01(u, v)) return 0;
      var w = Cw(u, v, p);
      if (!(w[1] > 0)) return 0;
      return Math.exp(l2(w[0], p, w[1]) + l1(u, p) + l1(v, p) - 3 * l1(w[0], p, w[1]));
    };
    var h = function (u, v, p) { if (v <= 0) return 0; if (v >= 1) return 1; var w = Cw(u, v, p); return Math.exp(l1(u, p) - l1(w[0], p, w[1])); };
    o.h = h;
    o.sample = hsampler(h);
    o.sampler = HSAMP;
    if (!o.tau) o.tau = function (p) {
      return 1 + 4 * integrate1(function (t) { return o.ratio(t, p); }, 0, 1, [1e-6, 1e-4, 1e-3, 0.01, 0.1, 0.5, 0.9, 0.99, 0.999, 0.9999], 8);
    };
    o.facts = ['It is Archimedean: \\(C(u, v) = \\varphi^{-1}(\\varphi(u) + \\varphi(v))\\) with the generator \\(' + o.gen + '\\).'].concat(o.facts || []);
    copula(o);
  }

  arch({ id: 'bb1', name: 'BB1 copula (Clayton–Gumbel)', params: [P('t', 'θ (Clayton part)', 0.1, 4, 0.05, 0.5), P('d', 'δ (Gumbel part)', 1, 4, 0.05, 1.5)],
    gen: '\\varphi(t) = (t^{-\\theta} - 1)^{\\delta}',
    C: function (u, v, p) {
      var a = p.d * Math.log(Math.expm1(-p.t * Math.log(u))), b = p.d * Math.log(Math.expm1(-p.t * Math.log(v)));
      return Math.exp(-Math.log1p(Math.exp(lse(a, b) / p.d)) / p.t);
    },
    l1: function (t, p) { var lt = Math.log(t); return Math.log(p.d * p.t) + (p.d - 1) * Math.log(Math.expm1(-p.t * lt)) - (p.t + 1) * lt; },
    l2: function (t, p) {
      var lt = Math.log(t), g = Math.expm1(-p.t * lt);
      return Math.log(p.d * p.t) + (p.d - 2) * Math.log(g) - (p.t + 2) * lt + Math.log((p.d - 1) * p.t * Math.exp(-p.t * lt) + (p.t + 1) * g);
    },
    tau: function (p) { return 1 - 2 / (p.d * (p.t + 2)); },
    tex: 'C(u,v)=\\left\\{1+\\left[(u^{-\\theta}-1)^{\\delta}+(v^{-\\theta}-1)^{\\delta}\\right]^{1/\\delta}\\right\\}^{-1/\\theta},\\quad \\theta>0,\\ \\delta\\ge1',
    about: 'Two kinds of tail dependence in one copula: the Clayton part ties small values together, the Gumbel part ties large values together.',
    facts: ['\\(\\delta = 1\\) is the Clayton copula; \\(\\theta \\to 0\\) gives the Gumbel\u2013Hougaard copula.', 'Kendall\u2019s \\(\\tau = 1 - \\frac{2}{\\delta(\\theta + 2)}\\).',
      'Lower tail dependence \\(2^{-1/(\\theta\\delta)}\\); upper tail dependence \\(2 - 2^{1/\\delta}\\).'],
    notice: ['Raise \\(\\delta\\) with \\(\\theta\\) fixed: a second spike grows at (1, 1) while the one at (0, 0) stays.'],
    history: 'One of the two-parameter families of H. Joe, Multivariate Models and Dependence Concepts (1997), where they are numbered BB1 to BB10.' });

  arch({ id: 'bb3', name: 'BB3 copula', params: [P('t', 'θ', 1, 3, 0.05, 1.5), P('d', 'δ', 0.1, 3, 0.05, 0.8)],
    gen: '\\varphi(t) = \\exp\\{\\delta(-\\ln t)^{\\theta}\\} - 1',
    C: function (u, v, p) {
      var a = p.d * Math.pow(-Math.log(u), p.t), b = p.d * Math.pow(-Math.log(v), p.t), L;
      if (Math.max(a, b) < 30) L = Math.log1p(Math.expm1(a) + Math.expm1(b));
      else { var m = Math.max(a, b); L = m + Math.log(Math.exp(a - m) + Math.exp(b - m) - Math.exp(-m)); }
      return Math.exp(-Math.pow(L / p.d, 1 / p.t));
    },
    l1: function (t, p) { var x = -Math.log(t); return p.d * Math.pow(x, p.t) + Math.log(p.d * p.t) + (p.t - 1) * Math.log(x) + x; },
    l2: function (t, p) {
      var x = -Math.log(t), l = p.d * Math.pow(x, p.t) + Math.log(p.d * p.t) + (p.t - 1) * Math.log(x) + x;
      return l + x + Math.log(p.d * p.t * Math.pow(x, p.t - 1) + 1 + (p.t - 1) / x);
    },
    ratio: function (t, p) { var x = -Math.log(t); return x <= 0 ? 0 : Math.expm1(-p.d * Math.pow(x, p.t)) * t / (p.d * p.t * Math.pow(x, p.t - 1)); },
    tex: 'C(u,v)=\\exp\\left\\{-\\left[\\delta^{-1}\\ln\\left(e^{\\delta\\tilde u^{\\theta}}+e^{\\delta\\tilde v^{\\theta}}-1\\right)\\right]^{1/\\theta}\\right\\},\\quad \\tilde u=-\\ln u,\\ \\tilde v=-\\ln v',
    about: 'A copula with dependence in both corners; at \\(\\theta = 1\\) only the lower corner shows it.',
    facts: ['\\(\\theta = 1\\) is the Clayton copula with parameter \\(\\delta\\); \\(\\delta \\to 0\\) gives the Gumbel\u2013Hougaard copula.', 'Upper tail dependence \\(2 - 2^{1/\\theta}\\); lower tail dependence 1 when \\(\\theta > 1\\) and \\(2^{-1/\\delta}\\) when \\(\\theta = 1\\).',
      'Kendall\u2019s \\(\\tau\\) has no simple closed form; the atlas finds it by integrating \\(\\varphi/\\varphi\'\\).'],
    notice: ['At \\(\\theta = 1\\) move \\(\\delta\\): the copula runs from independence (small \\(\\delta\\)) to strong lower dependence.'],
    history: 'H. Joe (1993, 1997).' });

  function bb6g(t, p) { return -Math.log1p(-Math.exp(p.t * Math.log1p(-t))); }
  arch({ id: 'bb6', name: 'BB6 copula (Joe–Gumbel)', params: [P('t', 'θ (Joe part)', 1, 4, 0.05, 1.5), P('d', 'δ (Gumbel part)', 1, 4, 0.05, 1.5)],
    gen: '\\varphi(t) = \\left[-\\ln\\left(1 - (1 - t)^{\\theta}\\right)\\right]^{\\delta}',
    C: function (u, v, p) {
      var s = Math.exp(lse(p.d * Math.log(bb6g(u, p)), p.d * Math.log(bb6g(v, p))) / p.d);
      return -Math.expm1(Math.log(-Math.expm1(-s)) / p.t);
    },
    Cb: function (u, v, p) {
      var s = Math.exp(lse(p.d * Math.log(bb6g(u, p)), p.d * Math.log(bb6g(v, p))) / p.d);
      return Math.exp(Math.log(-Math.expm1(-s)) / p.t);
    },
    l1: function (t, p, tb) {
      var lb = tb === undefined ? Math.log1p(-t) : Math.log(tb), a = Math.exp(p.t * lb), g = -Math.log1p(-a);
      return Math.log(p.d * p.t) + (p.d - 1) * Math.log(g) + (p.t - 1) * lb - Math.log1p(-a);
    },
    l2: function (t, p, tb) {
      var lb = tb === undefined ? Math.log1p(-t) : Math.log(tb), a = Math.exp(p.t * lb), g = -Math.log1p(-a);
      return Math.log(p.d * p.t) + (p.d - 2) * Math.log(g) + (p.t - 2) * lb - 2 * Math.log1p(-a) + Math.log((p.d - 1) * p.t * a + g * (p.t - 1 + a));
    },
    ratio: function (t, p) { var a = Math.exp(p.t * Math.log1p(-t)); return -bb6g(t, p) * (1 - a) / (p.d * p.t * Math.exp((p.t - 1) * Math.log1p(-t))); },
    tex: 'C(u,v)=1-\\left(1-\\exp\\left\\{-\\left[x^{\\delta}+y^{\\delta}\\right]^{1/\\delta}\\right\\}\\right)^{1/\\theta},\\quad x=-\\ln\\left(1-\\bar u^{\\theta}\\right),\\ y=-\\ln\\left(1-\\bar v^{\\theta}\\right),\\ \\bar u=1-u',
    about: 'Joins the Joe and Gumbel\u2013Hougaard copulas: both put their dependence in the upper corner, so this one does too.',
    facts: ['\\(\\delta = 1\\) is the Joe copula; \\(\\theta = 1\\) is the Gumbel\u2013Hougaard copula.', 'Upper tail dependence \\(2 - 2^{1/(\\theta\\delta)}\\); no lower tail dependence.'],
    notice: ['Compare with Joe at the same \\(\\theta\\): raising \\(\\delta\\) sharpens the peak at (1, 1) quickly.'],
    history: 'H. Joe (1997), family BB6.' });

  function bb7g(t, p) { return -Math.expm1(p.t * Math.log1p(-t)); }
  function bb7lg(t, p) { return Math.log1p(-Math.exp(p.t * Math.log1p(-t))); }     // ln of bb7g, accurate when bb7g is near 1
  arch({ id: 'bb7', name: 'BB7 copula (Joe–Clayton)', params: [P('t', 'θ (upper tail)', 1, 4, 0.05, 1.5), P('d', 'δ (lower tail)', 0.1, 4, 0.05, 1)],
    gen: '\\varphi(t) = \\left[1 - (1 - t)^{\\theta}\\right]^{-\\delta} - 1',
    C: function (u, v, p) {
      var A1 = Math.expm1(-p.d * bb7lg(u, p)), B1 = Math.expm1(-p.d * bb7lg(v, p));
      var z = Math.exp(-Math.log1p(A1 + B1) / p.d);
      return -Math.expm1(Math.log1p(-z) / p.t);
    },
    Cb: function (u, v, p) {
      var A1 = Math.expm1(-p.d * bb7lg(u, p)), B1 = Math.expm1(-p.d * bb7lg(v, p));
      return Math.exp(Math.log(-Math.expm1(-Math.log1p(A1 + B1) / p.d)) / p.t);
    },
    l1: function (t, p, tb) {
      var lb = tb === undefined ? Math.log1p(-t) : Math.log(tb), lg = Math.log1p(-Math.exp(p.t * lb));
      return Math.log(p.d * p.t) - (p.d + 1) * lg + (p.t - 1) * lb;
    },
    l2: function (t, p, tb) {
      var lb = tb === undefined ? Math.log1p(-t) : Math.log(tb), a = Math.exp(p.t * lb), g = 1 - a;
      return Math.log(p.d * p.t) - (p.d + 2) * Math.log1p(-a) + (p.t - 2) * lb + Math.log((p.d + 1) * p.t * a + (p.t - 1) * g);
    },
    ratio: function (t, p) { var g = bb7g(t, p); return g * Math.expm1(p.d * Math.log(g)) / (p.d * p.t * Math.exp((p.t - 1) * Math.log1p(-t))); },
    tex: 'C(u,v)=1-\\left(1-\\left[\\left(1-\\bar u^{\\theta}\\right)^{-\\delta}+\\left(1-\\bar v^{\\theta}\\right)^{-\\delta}-1\\right]^{-1/\\delta}\\right)^{1/\\theta},\\quad \\bar u=1-u,\\ \\bar v=1-v',
    about: 'The Joe\u2013Clayton copula: the two tails have their own parameters, which is why it is popular for markets that crash together more than they boom together.',
    facts: ['Lower tail dependence \\(2^{-1/\\delta}\\), set by \\(\\delta\\) alone; upper tail dependence \\(2 - 2^{1/\\theta}\\), set by \\(\\theta\\) alone.',
      '\\(\\theta = 1\\) is the Clayton copula; \\(\\delta \\to 0\\) gives the Joe copula.'],
    notice: ['Hold \\(\\theta\\) and move \\(\\delta\\): only the corner at (0, 0) changes much.'],
    history: 'H. Joe (1997), family BB7; used by Patton (2006) for exchange rates.' });

  function bb8g(t, p) { return -Math.expm1(p.t * Math.log1p(-p.d * t)); }
  /* X = 1 − δC = (D/η)^{1/θ}, D = (a − c) + b(1 − a), a = (1 − δu)^θ, b = (1 − δv)^θ, c = (1 − δ)^θ, η = 1 − c:
     written this way it keeps its precision next to (1, 1) even when δ = 1 */
  function bb8X(u, v, p) {
    var a = Math.exp(p.t * Math.log1p(-p.d * u)), b = Math.exp(p.t * Math.log1p(-p.d * v)), c = Math.exp(p.t * Math.log1p(-p.d));
    return Math.exp(Math.log(((a - c) + b * (1 - a)) / (1 - c)) / p.t);
  }
  function bb8L(t, p, tb) { return tb === undefined ? Math.log1p(-p.d * t) : Math.log(1 - p.d + p.d * tb); }    // ln(1 − δt)
  arch({ id: 'bb8', name: 'BB8 copula (Joe–Frank)', params: [P('t', 'θ', 1, 6, 0.1, 3), P('d', 'δ', 0.05, 1, 0.01, 0.7)],
    gen: '\\varphi(t) = -\\ln\\frac{1 - (1 - \\delta t)^{\\theta}}{1 - (1 - \\delta)^{\\theta}}',
    C: function (u, v, p) { return (1 - bb8X(u, v, p)) / p.d; },
    Cb: function (u, v, p) { return (p.d - 1 + bb8X(u, v, p)) / p.d; },
    l1: function (t, p, tb) { var L = bb8L(t, p, tb); return Math.log(p.t * p.d) + (p.t - 1) * L - Math.log(-Math.expm1(p.t * L)); },
    l2: function (t, p, tb) {
      var L = bb8L(t, p, tb), g = -Math.expm1(p.t * L);
      return Math.log(p.t) + 2 * Math.log(p.d) + (p.t - 2) * L + Math.log(p.t * Math.exp(p.t * L) + (p.t - 1) * g) - 2 * Math.log(g);
    },
    ratio: function (t, p) { var g = bb8g(t, p); return g * Math.log(g / bb8g(1, p)) / (p.t * p.d * Math.exp((p.t - 1) * Math.log1p(-p.d * t))); },
    tex: 'C(u,v)=\\frac{1}{\\delta}\\left(1-\\left\\{1-\\frac{\\left[1-(1-\\delta u)^{\\theta}\\right]\\left[1-(1-\\delta v)^{\\theta}\\right]}{1-(1-\\delta)^{\\theta}}\\right\\}^{1/\\theta}\\right)',
    about: 'A bridge between the Joe copula (\\(\\delta = 1\\)) and the Frank copula (\\(\\theta \\to \\infty\\) with \\(\\theta\\delta\\) fixed).',
    facts: ['\\(\\theta = 1\\) is independence for every \\(\\delta\\).', 'Upper tail dependence \\(2 - 2^{1/\\theta}\\) when \\(\\delta = 1\\); none when \\(\\delta < 1\\).'],
    notice: ['Set \\(\\delta = 1\\): the surface is the Joe copula. Lower \\(\\delta\\) and the peak at (1, 1) rounds off.'],
    history: 'H. Joe (1997), family BB8.' });

  arch({ id: 'bb9', name: 'BB9 copula (Crowder)', params: [P('t', 'θ', 1, 5, 0.05, 2), P('d', 'δ', 0.1, 5, 0.05, 1)],
    gen: '\\varphi(t) = (\\delta^{-1} - \\ln t)^{\\theta} - \\delta^{-\\theta}',
    C: function (u, v, p) {
      var a = 1 / p.d, A1 = Math.pow(a - Math.log(u), p.t), B1 = Math.pow(a - Math.log(v), p.t);
      return Math.exp(a - Math.pow(A1 + B1 - Math.pow(a, p.t), 1 / p.t));
    },
    l1: function (t, p) { var x = -Math.log(t); return Math.log(p.t) + (p.t - 1) * Math.log(1 / p.d + x) + x; },
    l2: function (t, p) { var x = -Math.log(t), g = 1 / p.d + x; return Math.log(p.t) + (p.t - 2) * Math.log(g) + 2 * x + Math.log(p.t - 1 + g); },
    ratio: function (t, p) { var a = 1 / p.d, g = a - Math.log(t); return -t * (g - Math.pow(a, p.t) * Math.pow(g, 1 - p.t)) / p.t; },
    tex: 'C(u,v)=\\exp\\left\\{\\delta^{-1}-\\left[(\\delta^{-1}-\\ln u)^{\\theta}+(\\delta^{-1}-\\ln v)^{\\theta}-\\delta^{-\\theta}\\right]^{1/\\theta}\\right\\}',
    about: 'Crowder\u2019s copula, from a Weibull frailty model. Its dependence is spread out, with no tail dependence in either corner.',
    facts: ['\\(\\theta = 1\\) is independence; as \\(\\delta \\to \\infty\\) it becomes the Gumbel\u2013Hougaard copula.', 'Neither upper nor lower tail dependence for finite \\(\\delta\\).'],
    notice: ['Raise \\(\\delta\\) at fixed \\(\\theta\\): the copula moves towards Gumbel\u2013Hougaard and a peak grows at (1, 1).'],
    history: 'M. Crowder (1989), a model for lifetimes; Joe (1997) lists it as BB9.' });

  function bb10g(t, p) { return 1 + (1 - p.d) * Math.expm1(-p.t * Math.log(t)); }
  arch({ id: 'bb10', name: 'BB10 copula', params: [P('t', 'θ', 0.1, 4, 0.05, 1.5), P('d', 'δ', 0, 0.99, 0.01, 0.7)],
    gen: '\\varphi(t) = \\ln\\left[(1 - \\delta)t^{-\\theta} + \\delta\\right]',
    C: function (u, v, p) { return u * v * Math.pow(1 - p.d * (1 - Math.pow(u, p.t)) * (1 - Math.pow(v, p.t)), -1 / p.t); },
    l1: function (t, p) { return Math.log(p.t * (1 - p.d)) - (p.t + 1) * Math.log(t) - Math.log(bb10g(t, p)); },
    l2: function (t, p) {
      var lt = Math.log(t), g = bb10g(t, p);
      return Math.log(p.t * (1 - p.d)) - (p.t + 2) * lt + Math.log((1 - p.d) * Math.exp(-p.t * lt) + (p.t + 1) * p.d) - 2 * Math.log(g);
    },
    ratio: function (t, p) { var g = bb10g(t, p); return -g * Math.log(g) * Math.pow(t, p.t + 1) / (p.t * (1 - p.d)); },
    tex: 'C(u,v)=uv\\left[1-\\delta(1-u^{\\theta})(1-v^{\\theta})\\right]^{-1/\\theta},\\quad \\theta>0,\\ 0\\le\\delta<1',
    about: 'A two-parameter widening of the Ali\u2013Mikhail\u2013Haq copula, which is its case \\(\\theta = 1\\).',
    facts: ['\\(\\theta = 1\\) is the AMH copula with parameter \\(\\delta\\); \\(\\delta = 0\\) is independence.', 'No tail dependence in either corner.',
      'Formally putting \\(\\delta = -1\\), \\(0 < \\theta \\le 1\\) gives family 4.2.10 of Nelsen\u2019s table.'],
    notice: ['Compare with the AMH copula at \\(\\theta = 1\\); larger \\(\\theta\\) moves the dependence towards (1, 1).'],
    history: 'H. Joe (1997), family BB10.' });

  arch({ id: 'nelsen16', name: 'Nelsen family 4.2.16', params: [P('t', 'θ', 0.1, 20, 0.1, 1)],
    gen: '\\varphi(t) = \\left(\\frac{\\theta}{t} + 1\\right)(1 - t)',
    C: function (u, v, p) {
      var S1 = u + v - 1 - p.t * (1 / u + 1 / v - 1), r = Math.sqrt(S1 * S1 + 4 * p.t);
      return S1 >= 0 ? 0.5 * (S1 + r) : 2 * p.t / (r - S1);
    },
    l1: function (t, p) { return Math.log1p(p.t / (t * t)); },
    l2: function (t, p) { return Math.log(2 * p.t) - 3 * Math.log(t); },
    ratio: function (t, p) { return -(p.t + t) * (1 - t) * t / (t * t + p.t); },
    tex: 'C(u,v)=\\tfrac12\\left(S+\\sqrt{S^2+4\\theta}\\right),\\quad S=u+v-1-\\theta\\left(\\frac1u+\\frac1v-1\\right)',
    about: 'An Archimedean copula whose generator is a simple rational function, so \\(C\\) is the root of a quadratic.',
    facts: ['Lower tail dependence \\(1/2\\) for every \\(\\theta\\); no upper tail dependence.', 'As \\(\\theta \\to \\infty\\) it approaches \\(uv/(u + v - uv)\\), the Clayton copula with \\(\\theta = 1\\); as \\(\\theta \\to 0\\) it approaches the lower Fr\u00e9chet bound \\(\\max(u + v - 1, 0)\\).'],
    notice: ['Small \\(\\theta\\): the probability crowds along the anti-diagonal, except for the spike at (0, 0) that never goes away.'],
    history: 'Number 16 in the table of one-parameter Archimedean families in R. B. Nelsen, An Introduction to Copulas (2006).' });

  arch({ id: 'nelsen19', name: 'Nelsen family 4.2.19', params: [P('t', 'θ', 0.1, 8, 0.1, 1.5)],
    gen: '\\varphi(t) = e^{\\theta/t} - e^{\\theta}',
    C: function (u, v, p) {
      var a = p.t / u, b = p.t / v, m = Math.max(a, b);
      return p.t / (m + Math.log(Math.exp(a - m) + Math.exp(b - m) - Math.exp(p.t - m)));
    },
    l1: function (t, p) { return Math.log(p.t) - 2 * Math.log(t) + p.t / t; },
    l2: function (t, p) { return p.t / t + Math.log(p.t) - 4 * Math.log(t) + Math.log(2 * t + p.t); },
    ratio: function (t, p) { return t * t * Math.expm1(p.t - p.t / t) / p.t; },
    ybreaks: function (x, p) {        // the probability hugs the diagonal near (0, 0), in a band about x²/θ wide
      var w = x * x / p.t, out = [];
      [0.1, 0.3, 1, 3, 10].forEach(function (k) { out.push(x - k * w, x + k * w); });
      return out;
    },
    tex: 'C(u,v)=\\frac{\\theta}{\\ln\\left(e^{\\theta/u}+e^{\\theta/v}-e^{\\theta}\\right)},\\quad \\theta>0',
    about: 'A copula with complete lower tail dependence: small values come together however weak the rest of the dependence is.',
    facts: ['Lower tail dependence 1 for every \\(\\theta\\); no upper tail dependence.', 'As \\(\\theta \\to \\infty\\), \\(C(u, v) \\to \\min(u, v)\\), the upper Fr\u00e9chet bound; as \\(\\theta \\to 0\\) it approaches \\(uv/(u + v - uv)\\).'],
    notice: ['Lower \\(\\theta\\): the middle of the square flattens, but the spike at (0, 0) stays tall.'],
    history: 'Number 19 in Nelsen\u2019s table (2006).' });

  /* ---------------- Asymmetric extreme-value copulas ----------------
     C(u, v) = exp{−ℓ(x, y)}, x = −ln u, y = −ln v, with the stable tail function ℓ; then
     c = C (ℓx ℓy − ℓxy) / (uv), ∂C/∂u = C ℓx / u, and Spearman's ρ from the Pickands function A(t) = ℓ(1 − t, t). */
  function evcop(o) {
    var L = o.ell;
    o.cdf = function (u, v, p) { return Math.exp(-L(-Math.log(u), -Math.log(v), p)[0]); };
    o.pdf = function (u, v, p) {
      if (out01(u, v)) return 0;
      var q = L(-Math.log(u), -Math.log(v), p);
      return Math.exp(-q[0]) * (q[1] * q[2] - q[3]) / (u * v);
    };
    var h = function (u, v, p) { if (v <= 0) return 0; if (v >= 1) return 1; var q = L(-Math.log(u), -Math.log(v), p); return Math.exp(-q[0]) * q[1] / u; };
    o.sample = hsampler(h); o.sampler = HSAMP;
    var Afn = function (t, p) { return L(1 - t, t, p)[0]; };
    o.rhoS = function (p) { return evRho(Afn, p); };
    o.mom = evMom(o.rhoS);
    o.facts = ['An extreme-value copula: \\(C(u^k, v^k) = C(u, v)^k\\) for every \\(k > 0\\), so it is the copula of a limit of maxima.'].concat(o.facts);
    copula(o);
  }
  evcop({ id: 'tawn', name: 'Tawn asymmetric logistic copula', params: [P('t', 'r (strength)', 1, 6, 0.05, 2.5), P('p1', 'ψ₁ (share of X in the joint part)', 0.05, 1, 0.01, 0.4), P('p2', 'ψ₂ (share of Y in the joint part)', 0.05, 1, 0.01, 0.9)],
    ell: function (x, y, p) {
      var a = p.p1 * x, b = p.p2 * y, s = Math.exp(lse(p.t * Math.log(a), p.t * Math.log(b)) / p.t);
      var ra = Math.pow(a / s, p.t - 1), rb = Math.pow(b / s, p.t - 1);
      return [(1 - p.p1) * x + (1 - p.p2) * y + s, 1 - p.p1 + p.p1 * ra, 1 - p.p2 + p.p2 * rb, (1 - p.t) * p.p1 * p.p2 * ra * rb / s];
    },
    tex: 'C(u,v)=\\exp\\left\\{-(1-\\psi_1)x-(1-\\psi_2)y-\\left[(\\psi_1x)^r+(\\psi_2y)^r\\right]^{1/r}\\right\\},\\quad x=-\\ln u,\\ y=-\\ln v',
    about: 'The Gumbel\u2013Hougaard copula made asymmetric: only the shares \\(\\psi_1\\) and \\(\\psi_2\\) of the two variables take part in the dependence.',
    facts: ['\\(\\psi_1 = \\psi_2 = 1\\) is the Gumbel\u2013Hougaard copula with \\(\\theta = r\\); \\(r = 1\\) is independence.', 'Upper tail dependence \\(\\psi_1 + \\psi_2 - (\\psi_1^r + \\psi_2^r)^{1/r}\\).',
      'With \\(\\psi_1 \\ne \\psi_2\\) the copula is not symmetric: \\(C(u, v) \\ne C(v, u)\\).'],
    notice: ['Make \\(\\psi_1\\) small and \\(\\psi_2 = 1\\): the ridge bends away from the diagonal.'],
    history: 'J. A. Tawn (1988), Bivariate extreme value theory: models and estimation.' });

  evcop({ id: 'asym-mixed', name: 'Tawn asymmetric mixed copula', params: [P('t', 'θ', 0, 1.5, 0.01, 0.6), P('f', 'φ (asymmetry)', -0.5, 0.5, 0.01, -0.1)],
    check: function (p) {
      return (p.t + 3 * p.f < -1e-12 || p.t + p.f > 1 + 1e-12 || p.t + 2 * p.f > 1 + 1e-12) ? 'The parameters must satisfy θ + 3φ ≥ 0, θ + φ ≤ 1 and θ + 2φ ≤ 1.' : null;
    },
    ell: function (x, y, p) {
      var s = x + y, t = p.t, f = p.f;
      return [s - (t + f) * y + t * y * y / s + f * y * y * y / (s * s), 1 - t * y * y / (s * s) - 2 * f * y * y * y / (s * s * s),
        1 - t - f + 2 * t * y / s - t * y * y / (s * s) + 3 * f * y * y / (s * s) - 2 * f * y * y * y / (s * s * s),
        -2 * t * x * y / (s * s * s) - 6 * f * x * y * y / (s * s * s * s)];
    },
    tex: 'C(u,v)=\\exp\\left\\{-(x+y)A\\!\\left(\\tfrac{y}{x+y}\\right)\\right\\},\\quad A(t)=1-(\\theta+\\varphi)t+\\theta t^2+\\varphi t^3,\\quad x=-\\ln u,\\ y=-\\ln v',
    about: 'An extreme-value copula whose Pickands dependence function is a cubic: the simplest asymmetric model.',
    facts: ['\\(\\varphi = 0\\) is the symmetric mixed model (the copula of the bivariate extreme-value mixed law).', '\\(\\theta = \\varphi = 0\\) is independence.',
      'Upper tail dependence \\(2[1 - A(1/2)] = \\theta/2 + 3\\varphi/4\\).'],
    notice: ['Move \\(\\varphi\\) away from 0: the surface tips to one side of the diagonal.'],
    history: 'J. A. Tawn (1988).' });

  evcop({ id: 'asym-neg-logistic', name: 'Asymmetric negative logistic copula (Joe)', params: [P('t', 'r', 0.2, 5, 0.05, 1.5), P('p1', 'ψ₁', 0.05, 1, 0.01, 0.5), P('p2', 'ψ₂', 0.05, 1, 0.01, 1)],
    ell: function (x, y, p) {
      var a = p.p1 * x, b = p.p2 * y, s = Math.exp(-lse(-p.t * Math.log(a), -p.t * Math.log(b)) / p.t);
      var ra = Math.pow(s / a, p.t + 1), rb = Math.pow(s / b, p.t + 1);
      return [x + y - s, 1 - p.p1 * ra, 1 - p.p2 * rb, -(p.t + 1) * p.p1 * p.p2 * ra * rb / s];
    },
    tex: 'C(u,v)=uv\\exp\\left\\{\\left[(\\psi_1x)^{-r}+(\\psi_2y)^{-r}\\right]^{-1/r}\\right\\},\\quad x=-\\ln u,\\ y=-\\ln v',
    about: 'The Galambos copula made asymmetric in the same way as Tawn\u2019s logistic model.',
    facts: ['\\(\\psi_1 = \\psi_2 = 1\\) is the Galambos copula with \\(\\theta = r\\).', 'Upper tail dependence \\((\\psi_1^{-r} + \\psi_2^{-r})^{-1/r}\\).'],
    notice: ['Set \\(\\psi_1 = \\psi_2 = 1\\) and compare with the Galambos copula: the surfaces agree.'],
    history: 'H. Joe (1990), Families of min-stable multivariate exponential and multivariate extreme value distributions.' });

  /* ---------------- Other copulas ---------------- */
  var cubA = function (u) { return u * (1 - u) * (1 - 2 * u); }, cubB = function (u) { return 6 * u * u - 6 * u + 1; };
  copula({ id: 'cubic', name: 'Copula with cubic sections (uncorrelated but dependent)', params: [P('t', 'θ', -1, 2, 0.05, 1.5)],
    pdf: function (u, v, p) { return out01(u, v) ? 0 : 1 + p.t * cubB(u) * cubB(v); },
    cdf: function (u, v, p) { return u * v + p.t * cubA(u) * cubA(v); },
    tau: function () { return 0; }, rhoS: function () { return 0; },
    mom: function () { return { mx: 0.5, my: 0.5, vx: 1 / 12, vy: 1 / 12, cov: 0 }; },
    regYX: function () { return 0.5; },
    sample: hsampler(function (u, v, p) { return v + p.t * cubB(u) * cubA(v); }),
    sampler: HSAMP,
    tex: 'C(u,v)=uv+\\theta\\,u(1-u)(1-2u)\\,v(1-v)(1-2v),\\qquad c(u,v)=1+\\theta(6u^2-6u+1)(6v^2-6v+1)',
    about: 'A copula that is dependent although its correlation, Spearman\u2019s \\(\\rho\\) and Kendall\u2019s \\(\\tau\\) are all zero. Each of them misses this kind of dependence.',
    facts: ['\\(\\int_0^1 u(6u^2 - 6u + 1)\\,du = 0\\), so \\(\\text{Cov}(U, V) = 0\\); likewise \\(\\rho_S = \\tau = 0\\).', 'The density is non-negative exactly when \\(-1 \\le \\theta \\le 2\\).',
      '\\(E(V \\mid U = u) = 1/2\\) for every \\(u\\), yet the spread of \\(V\\) depends on \\(u\\).'],
    notice: ['The surface has peaks at the four corners and at the centre, and the summary still shows zero correlation.'],
    history: 'Copulas with cubic sections are treated in Nelsen (2006), Section 3.2.6, after Nelsen, Quesada-Molina and Rodr\u00edguez-Lallena (1997).' });

  copula({ id: 'clayton-90', name: 'Clayton copula turned (negative dependence)', params: [P('t', 'θ', 0.1, 8, 0.1, 2)],
    pdf: function (u, v, p) { return A.byId('clayton').pdf(u, 1 - v, p); },
    cdf: function (u, v, p) { return u - A.byId('clayton').cdf(u, 1 - v, p); },
    tau: function (p) { return -p.t / (p.t + 2); },
    sample: function (p, R) { var q = A.byId('clayton').sample(p, R); return [q[0], 1 - q[1]]; },
    sampler: 'A Clayton pair \\((U, V)\\), with the second value turned round: \\((U, 1 - V)\\).',
    tex: 'C(u,v)=u-\\left[u^{-\\theta}+(1-v)^{-\\theta}-1\\right]^{-1/\\theta}',
    about: 'The copula of \\((U, 1 - V)\\) when \\((U, V)\\) has the Clayton copula: the dependence is negative, and small \\(U\\) goes with large \\(V\\).',
    facts: ['Kendall\u2019s \\(\\tau = -\\theta/(\\theta + 2)\\).', 'The spike moves to the corner (0, 1).', 'Turning one variable round reverses the sign of every measure of concordance.'],
    notice: ['Compare with the Clayton copula: the surface is its mirror image in the line \\(v = 1/2\\).'],
    history: 'See Nelsen (2006) on the copulas of \\((U, 1 - V)\\) and \\((1 - U, V)\\).' });

  copula({ id: 'gumbel-90', name: 'Gumbel–Hougaard copula turned (negative dependence)', params: [P('t', 'θ', 1, 6, 0.1, 2)],
    pdf: function (u, v, p) { return A.byId('gumbel-copula').pdf(u, 1 - v, p); },
    cdf: function (u, v, p) { return u - A.byId('gumbel-copula').cdf(u, 1 - v, p); },
    tau: function (p) { return 1 / p.t - 1; },
    sample: function (p, R) { var q = A.byId('gumbel-copula').sample(p, R); return [q[0], 1 - q[1]]; },
    sampler: 'A Gumbel\u2013Hougaard pair \\((U, V)\\), with the second value turned round: \\((U, 1 - V)\\).',
    tex: 'C(u,v)=u-\\exp\\left\\{-\\left[(-\\ln u)^{\\theta}+(-\\ln(1-v))^{\\theta}\\right]^{1/\\theta}\\right\\}',
    about: 'The Gumbel\u2013Hougaard copula with one variable turned round, for a large value of one variable that goes with a small value of the other.',
    facts: ['Kendall\u2019s \\(\\tau = 1/\\theta - 1\\), which is negative.', 'The peak sits at the corner (1, 0).'],
    notice: ['At \\(\\theta = 1\\) the surface is flat (independence) whichever way it is turned.'],
    history: 'See Nelsen (2006).' });

  copula({ id: 'joe-survival', name: 'Survival Joe copula', params: [P('t', 'θ', 1, 8, 0.1, 2.5)],
    pdf: function (u, v, p) { return A.byId('joe').pdf(1 - u, 1 - v, p); },
    cdf: function (u, v, p) { return u + v - 1 + A.byId('joe').cdf(1 - u, 1 - v, p); },
    tau: function (p) { return A.byId('joe').tau(p); },
    sample: function (p, R) { var q = A.byId('joe').sample(p, R); return [1 - q[0], 1 - q[1]]; },
    sampler: 'A Joe pair \\((U, V)\\), turned round: \\((1 - U, 1 - V)\\).',
    tex: '\\hat C(u,v)=u+v-\\left[u^{\\theta}+v^{\\theta}-u^{\\theta}v^{\\theta}\\right]^{1/\\theta}',
    about: 'The Joe copula rotated by 180 degrees, so its strong dependence is in the lower-left corner.',
    facts: ['Kendall\u2019s \\(\\tau\\) is that of the Joe copula.', 'Lower tail dependence \\(2 - 2^{1/\\theta}\\); none in the upper tail.'],
    notice: ['Compare with the Clayton copula at the same \\(\\tau\\): both have a spike at (0, 0), but its shape differs.'],
    history: 'See Nelsen (2006) on rotated copulas.' });

  /* ---------------- Phase 3 helpers for continuous laws ---------------- */
  /* K_ν(x), the modified Bessel function of the second kind, by the trapezoidal rule on
     K_ν(x) = ∫ exp(−x cosh t) cosh(νt) dt (0 to ∞); the rule converges geometrically for this integrand. */
  function besselK(nu, x) {
    if (x <= 0) return Infinity;
    var h = 0.1, sum = 0.5 * Math.exp(-x), peak = 0;
    for (var i = 1; i < 4000; i++) {
      var t = i * h, e = -x * Math.cosh(t), term = 0.5 * (Math.exp(e + nu * t) + Math.exp(e - nu * t));
      sum += term; if (term > peak) peak = term;
      if (term < 1e-18 * sum && term < peak) break;
    }
    return sum * h;
  }
  A.besselK = besselK;
  /* A table of the distribution function of a one-dimensional density on the points pts, for drawing
     values by inversion (within each short piece the value is spread uniformly). */
  function invTable(key, dens, pts) {
    return remember('inv' + key, function () {
      var F = [0];
      for (var i = 0; i + 1 < pts.length; i++) F.push(F[i] + integrate1(dens, pts[i], pts[i + 1], [], 1));
      var tot = F[F.length - 1];
      return { x: pts, F: F.map(function (v) { return v / tot; }) };
    });
  }
  function fromTable(T, u) {
    var lo = 0, hi = T.F.length - 1;
    while (hi - lo > 1) { var m = (lo + hi) >> 1; if (T.F[m] <= u) lo = m; else hi = m; }
    var a = T.F[lo], b = T.F[hi];
    return T.x[lo] + (b > a ? (u - a) / (b - a) : 0.5) * (T.x[hi] - T.x[lo]);
  }
  function tablePts(top, n) {           // geometric near 0, then evenly spaced up to top
    var out = [0], k;
    for (k = -40; k < 0; k++) out.push(Math.pow(10, k / 5) * 0.1);
    for (k = 1; k <= n; k++) out.push(0.1 + (top - 0.1) * k / n);
    return out;
  }
  /* The gamma quantile: solve P(k, x) = Φ(z) (through the upper tail when z > 0), by safeguarded Newton steps. */
  function gammaZ(k, z) {
    var lower = z <= 0, target = S.normCdf(lower ? z : -z);
    var x = k * Math.pow(1 - 1 / (9 * k) + z / (3 * Math.sqrt(k)), 3);
    if (!(x > 0)) x = Math.exp((Math.log(target) + lgamma(k + 1)) / k);
    var lo = 0, hi = Infinity;
    for (var i = 0; i < 100; i++) {
      var F = lower ? S.gammaP(k, x) : S.gammaQ(k, x), e = lower ? F - target : target - F;
      if (e > 0) hi = x; else lo = x;
      var dens = Math.exp((k - 1) * Math.log(x) - x - lgamma(k)), nx = x - e / dens;
      if (!(nx > lo && nx < hi)) nx = hi === Infinity ? 2 * x + 1 : 0.5 * (lo + hi);
      if (Math.abs(nx - x) <= 1e-15 * x) { x = nx; break; }
      x = nx;
    }
    return x;
  }
  function normPair(p, R) { var z1 = R.norm(), z2 = R.norm(); return [p.s1 * z1, p.s2 * (p.r * z1 + Math.sqrt(1 - p.r * p.r) * z2)]; }
  function ellDet(p) { return p.s1 * p.s2 * Math.sqrt(1 - p.r * p.r); }
  var LINREG = {
    regYX: function (x, p) { return p.r * p.s2 / p.s1 * x; }, regXY: function (y, p) { return p.r * p.s1 / p.s2 * y; },
    xbreaks: function () { return [0]; }, ybreaks: function (x, p) { return [0, p.r * p.s2 / p.s1 * x]; }
  };
  function ell(o) { for (var k in LINREG) if (!o[k]) o[k] = LINREG[k]; o.group = 'elliptical'; o.kind = 'c'; o.params = SCALE3().concat(o.params); add(o); }
  var QTEX = 'Q=\\frac{1}{1-\\rho^2}\\left[\\frac{x^2}{\\sigma_1^2}-\\frac{2\\rho xy}{\\sigma_1\\sigma_2}+\\frac{y^2}{\\sigma_2^2}\\right]';

  /* ---------------- More elliptical laws ---------------- */
  ell({ id: 'kotz', name: 'Kotz-type elliptical law', params: [P('n', 'N (shape; 1 gives the normal)', 1, 6, 0.1, 2)],
    range: function (p) { var k = 3.5 * Math.sqrt(p.n) + 1; return { x: [-k * p.s1, k * p.s1], y: [-k * p.s2, k * p.s2] }; },
    pdf: function (x, y, p) {
      var q = ellQ(x, y, p);
      return Math.exp((p.n - 1) * Math.log(q) - q / 2 - lgamma(p.n) - p.n * Math.LN2) / (PI * ellDet(p));
    },
    mom: function (p) { return { mx: 0, my: 0, vx: p.n * p.s1 * p.s1, vy: p.n * p.s2 * p.s2, cov: p.n * p.r * p.s1 * p.s2 }; },
    sample: function (p, R) { return ellPair(p, R, Math.sqrt(2 * R.gamma(p.n))); },
    sampler: 'A direction chosen uniformly and \\(Q = 2G\\) with \\(G \\sim \\text{Gamma}(N, 1)\\); the point at radius \\(\\sqrt Q\\) is stretched and sheared to the ellipse.',
    tex: 'f(x,y)=\\frac{Q^{N-1}e^{-Q/2}}{2^N\\Gamma(N)\\,\\pi\\sigma_1\\sigma_2\\sqrt{1-\\rho^2}},\\quad ' + QTEX,
    support: 'the whole plane',
    about: 'An elliptical law whose density is zero at the centre when \\(N > 1\\): the probability sits on a ring, like a volcano with a crater.',
    facts: ['\\(N = 1\\) is the bivariate normal.', '\\(Q\\) has the gamma law with shape \\(N\\) and scale 2, so \\(V(\\mathbf X) = N\\Sigma\\).',
      'The highest density is on the ellipse \\(Q = 2(N - 1)\\), not at the centre.'],
    notice: ['Raise \\(N\\) from 1: the peak at the centre sinks into a crater and the ring widens.'],
    history: 'S. Kotz (1975), Multivariate distributions at a cross-road; see Fang, Kotz and Ng, Symmetric Multivariate and Related Distributions (1990).',
    learn: ['joint', 'bvn', 'gammad'] });

  ell({ id: 'power-exp', name: 'Multivariate power exponential law', params: [P('b', 'β (1 gives the normal)', 0.4, 5, 0.05, 2)],
    range: function (p) { var k = Math.sqrt(Math.pow(18, 1 / p.b)); return { x: [-k * p.s1, k * p.s1], y: [-k * p.s2, k * p.s2] }; },
    pdf: function (x, y, p) { return Math.exp(-Math.pow(ellQ(x, y, p), p.b) / 2 - lgamma(1 + 1 / p.b) - Math.LN2 / p.b) / (PI * ellDet(p)); },
    mom: function (p) {
      var k = Math.exp(Math.LN2 / p.b + lgamma(2 / p.b) - lgamma(1 / p.b)) / 2;
      return { mx: 0, my: 0, vx: k * p.s1 * p.s1, vy: k * p.s2 * p.s2, cov: k * p.r * p.s1 * p.s2 };
    },
    sample: function (p, R) { return ellPair(p, R, Math.sqrt(Math.pow(2 * R.gamma(1 / p.b), 1 / p.b))); },
    sampler: 'A uniform direction and \\(Q = (2G)^{1/\\beta}\\) with \\(G \\sim \\text{Gamma}(1/\\beta, 1)\\), because \\(Q^\\beta/2\\) has that gamma law.',
    tex: 'f(x,y)=\\frac{\\exp\\left(-Q^{\\beta}/2\\right)}{\\Gamma(1+1/\\beta)\\,2^{1/\\beta}\\,\\pi\\sigma_1\\sigma_2\\sqrt{1-\\rho^2}},\\quad ' + QTEX,
    support: 'the whole plane',
    about: 'One parameter moves the shape from a sharp peak with long tails (\\(\\beta < 1\\)) through the normal (\\(\\beta = 1\\)) to a flat-topped plateau (large \\(\\beta\\)).',
    facts: ['\\(\\beta = 1\\) is the bivariate normal; \\(\\beta = 1/2\\) is a bivariate Laplace-type law.', '\\(V(\\mathbf X) = \\frac{2^{1/\\beta}\\Gamma(2/\\beta)}{2\\Gamma(1/\\beta)}\\Sigma\\).',
      'As \\(\\beta \\to \\infty\\) it tends to the uniform law on the ellipse \\(Q \\le 1\\).'],
    notice: ['Push \\(\\beta\\) up to 5: the bell turns into a table with steep sides.'],
    history: 'Gomez, Gomez-Villegas and Mar\u00edn (1998), from the univariate law of Subbotin (1923) and Box and Tiao.',
    learn: ['joint', 'bvn'] });

  /* (2/Q)^a γ(a, Q/2), from the series for the lower incomplete gamma function */
  function slashH(q, a) {
    var x = q / 2;
    if (x > 30) return Math.exp(lgamma(a) + Math.log(S.gammaP(a, x)) - a * Math.log(x));
    var t = 1 / a, s = t;
    for (var k = 1; k < 500; k++) { t *= x / (a + k); s += t; if (t < 1e-17 * s) break; }
    return Math.exp(-x) * s;
  }
  ell({ id: 'slash', heavy: true, name: 'Bivariate slash law', params: [P('q', 'q (tail index; tails thicken as q falls)', 2.5, 20, 0.1, 5)],
    range: function (p) { var k = 4 + 30 / p.q; return { x: [-k * p.s1, k * p.s1], y: [-k * p.s2, k * p.s2] }; },
    pdf: function (x, y, p) { return p.q / (4 * PI * ellDet(p)) * slashH(ellQ(x, y, p), p.q / 2 + 1); },
    mom: function (p) { var k = p.q / (p.q - 2); return { mx: 0, my: 0, vx: k * p.s1 * p.s1, vy: k * p.s2 * p.s2, cov: k * p.r * p.s1 * p.s2 }; },
    sample: function (p, R) { var z = normPair(p, R), w = Math.pow(R.u(), -1 / p.q); return [w * z[0], w * z[1]]; },
    sampler: 'A normal pair \\(\\mathbf Z\\) with dispersion \\(\\Sigma\\), divided by \\(U^{1/q}\\) with \\(U\\) uniform on (0, 1).',
    tex: 'f(x,y)=\\frac{q}{4\\pi\\sigma_1\\sigma_2\\sqrt{1-\\rho^2}}\\left(\\frac{2}{Q}\\right)^{a}\\gamma\\!\\left(a,\\tfrac{Q}{2}\\right),\\quad a=\\tfrac q2+1,\\quad ' + QTEX,
    support: 'the whole plane',
    about: 'A normal pair divided by a power of a uniform number: near the centre it looks normal, far out its tails fall only like a power of the distance.',
    facts: ['\\(\\gamma(a, t)\\) is the lower incomplete gamma function.', '\\(V(\\mathbf X) = \\frac{q}{q - 2}\\Sigma\\) for \\(q > 2\\).',
      'As \\(q \\to \\infty\\) the divisor tends to 1 and the law tends to the normal.'],
    notice: ['Compare \\(q = 3\\) with the normal: the centres are much alike, the tails are not.'],
    history: 'The slash law is due to Rogers and Tukey (1972), for testing robust estimators; its multivariate form is in Wang and Genton (2006).',
    learn: ['joint', 'bvn', 'mixture'] });

  /* an inverse Gaussian value with mean mu and shape lam (Michael, Schucany and Haas, 1976) */
  function invGauss(mu, lam, R) {
    var n = R.norm(), y = n * n, x = mu + mu * mu * y / (2 * lam) - mu / (2 * lam) * Math.sqrt(4 * mu * lam * y + mu * mu * y * y);
    return R.u() <= mu / (mu + x) ? x : mu * mu / x;
  }
  ell({ id: 'nig2', name: 'Bivariate normal inverse Gaussian (symmetric)', params: [P('al', 'α (tail heaviness)', 0.3, 5, 0.05, 1), P('dl', 'δ (scale of the mixing law)', 0.2, 5, 0.05, 1)],
    range: function (p) { var k = 3 * Math.sqrt(p.dl / p.al) + 5 / p.al; return { x: [-k * p.s1, k * p.s1], y: [-k * p.s2, k * p.s2] }; },
    pdf: function (x, y, p) {
      var b = p.dl * p.dl + ellQ(x, y, p), z = p.al * Math.sqrt(b);
      return p.dl * p.al * Math.exp(p.dl * p.al - z) * (1 + 1 / z) / (2 * PI * ellDet(p) * b);
    },
    mom: function (p) { var k = p.dl / p.al; return { mx: 0, my: 0, vx: k * p.s1 * p.s1, vy: k * p.s2 * p.s2, cov: k * p.r * p.s1 * p.s2 }; },
    sample: function (p, R) { var w = Math.sqrt(invGauss(p.dl / p.al, p.dl * p.dl, R)), z = normPair(p, R); return [w * z[0], w * z[1]]; },
    sampler: 'A normal pair with dispersion \\(W\\Sigma\\), where \\(W\\) is inverse Gaussian with mean \\(\\delta/\\alpha\\) and shape \\(\\delta^2\\) (drawn by the method of Michael, Schucany and Haas).',
    tex: 'f(x,y)=\\frac{\\alpha\\delta\\,e^{\\alpha\\delta-\\alpha\\sqrt{\\delta^2+Q}}}{2\\pi\\sigma_1\\sigma_2\\sqrt{1-\\rho^2}\\,(\\delta^2+Q)}\\left(1+\\frac{1}{\\alpha\\sqrt{\\delta^2+Q}}\\right),\\quad ' + QTEX,
    support: 'the whole plane',
    about: 'A normal law with an inverse Gaussian variance: semi-heavy tails (exponential in the distance) and a rounded peak. It is much used for returns on shares.',
    facts: ['\\(V(\\mathbf X) = \\frac{\\delta}{\\alpha}\\Sigma\\).', 'In two dimensions the Bessel function in the general formula, \\(K_{3/2}\\), is elementary, which gives the closed form shown.',
      'Large \\(\\alpha\\) and \\(\\delta\\) with \\(\\delta/\\alpha\\) fixed give the normal.'],
    notice: ['Lower \\(\\alpha\\) with \\(\\delta/\\alpha\\) fixed: the variance is unchanged but the peak sharpens and the tails lengthen.'],
    history: 'O. E. Barndorff-Nielsen (1977, 1997) introduced the normal inverse Gaussian law, first for the sizes of sand grains.',
    learn: ['joint', 'mixture', 'bvn'] });

  ell({ id: 'vg2', name: 'Bivariate variance-gamma (symmetric)', params: [P('lam', 'λ (shape of the gamma variance)', 1.2, 10, 0.1, 2)],
    range: function (p) { var k = 4 + 3 / Math.sqrt(p.lam); return { x: [-k * p.s1, k * p.s1], y: [-k * p.s2, k * p.s2] }; },
    pdf: function (x, y, p) {
      var q = ellQ(x, y, p), l = p.lam, nu = l - 1, c = l * Math.log(l) - lgamma(l) - Math.log(PI * ellDet(p));
      if (q <= 0) return l / (2 * PI * (l - 1) * ellDet(p));
      return Math.exp(c + (nu / 2) * Math.log(q / (2 * l))) * besselK(nu, Math.sqrt(2 * l * q));
    },
    mom: function (p) { return { mx: 0, my: 0, vx: p.s1 * p.s1, vy: p.s2 * p.s2, cov: p.r * p.s1 * p.s2 }; },
    sample: function (p, R) { var w = Math.sqrt(R.gamma(p.lam) / p.lam), z = normPair(p, R); return [w * z[0], w * z[1]]; },
    sampler: 'A normal pair with dispersion \\(W\\Sigma\\), where \\(W \\sim \\text{Gamma}(\\lambda)/\\lambda\\) has mean 1.',
    tex: 'f(x,y)=\\frac{\\lambda^{\\lambda}}{\\Gamma(\\lambda)\\,\\pi\\sigma_1\\sigma_2\\sqrt{1-\\rho^2}}\\left(\\frac{Q}{2\\lambda}\\right)^{(\\lambda-1)/2}K_{\\lambda-1}\\!\\left(\\sqrt{2\\lambda Q}\\right),\\quad ' + QTEX,
    support: 'the whole plane',
    about: 'A normal law whose variance is a gamma variable with mean 1. \\(K\\) is the modified Bessel function of the second kind.',
    facts: ['\\(\\lambda = 1\\) is the symmetric bivariate Laplace law (open it in the atlas); \\(\\lambda \\to \\infty\\) gives the normal.', '\\(V(\\mathbf X) = \\Sigma\\) for every \\(\\lambda\\); only the shape changes.',
      'The density at the centre is \\(\\frac{\\lambda}{2\\pi(\\lambda - 1)\\sigma_1\\sigma_2\\sqrt{1-\\rho^2}}\\), which grows without bound as \\(\\lambda \\to 1\\).'],
    notice: ['Lower \\(\\lambda\\) towards 1.2: the variance stays the same while the peak grows into a spike.'],
    history: 'Madan and Seneta (1990) used the variance-gamma law for share prices.',
    learn: ['joint', 'mixture', 'laplace', 'gammad'] });

  /* ---------------- More skewed and transformed laws ---------------- */
  var SCALE0 = function () { return [P('s1', 'σ₁ (scale of X)', 0.2, 4, 0.1, 1), P('s2', 'σ₂ (scale of Y)', 0.2, 4, 0.1, 1), P('r', 'ρ (correlation of the normal pair)', -0.95, 0.95, 0.05, 0.5)]; };
  add({ id: 'half-normal2', group: 'skewed', name: 'Bivariate half-normal (sizes of a normal pair)', kind: 'c', params: SCALE0(),
    range: function (p) { return { x: [0, 3.5 * p.s1], y: [0, 3.5 * p.s2] }; },
    pdf: function (x, y, p) { return (x < 0 || y < 0) ? 0 : 2 * (phi2(x, y, 0, 0, p.s1, p.s2, p.r) + phi2(x, -y, 0, 0, p.s1, p.s2, p.r)); },
    mom: function (p) {
      var c = Math.sqrt(2 / PI), e = (2 / PI) * (Math.sqrt(1 - p.r * p.r) + p.r * Math.asin(p.r));
      return { mx: c * p.s1, my: c * p.s2, vx: (1 - 2 / PI) * p.s1 * p.s1, vy: (1 - 2 / PI) * p.s2 * p.s2, cov: p.s1 * p.s2 * (e - 2 / PI) };
    },
    regYX: function (x, p) {
      var m = p.r * x / p.s1, s = Math.sqrt(1 - p.r * p.r);
      return p.s2 * (s * Math.sqrt(2 / PI) * Math.exp(-m * m / (2 * s * s)) + m * (1 - 2 * S.normCdf(-m / s)));
    },
    sample: function (p, R) { var z = normPair(p, R); return [Math.abs(z[0]), Math.abs(z[1])]; },
    sampler: 'A bivariate normal pair \\((Z_1, Z_2)\\); then \\(X = |Z_1|\\), \\(Y = |Z_2|\\).',
    tex: 'f(x,y)=2\\left[\\phi_2(x,y)+\\phi_2(x,-y)\\right],\\quad x,y\\ge0',
    support: '\\(x \\ge 0,\\ y \\ge 0\\)',
    about: 'The sizes, without signs, of a correlated normal pair. \\(\\phi_2\\) is the bivariate normal density with means 0, SDs \\(\\sigma_1, \\sigma_2\\) and correlation \\(\\rho\\).',
    facts: ['Each marginal is half-normal: \\(E(X) = \\sigma_1\\sqrt{2/\\pi}\\), \\(V(X) = \\sigma_1^2(1 - 2/\\pi)\\).',
      '\\(E(XY) = \\frac{2\\sigma_1\\sigma_2}{\\pi}\\left(\\sqrt{1-\\rho^2} + \\rho\\arcsin\\rho\\right)\\), so the correlation is always \\(\\ge 0\\), even when \\(\\rho < 0\\).',
      'The law depends only on \\(|\\rho|\\): \\(\\phi_2(x, y) + \\phi_2(x, -y)\\) is the same for \\(\\rho\\) and \\(-\\rho\\), so the sign of \\(\\rho\\) is lost.'],
    notice: ['Set \\(\\rho = -0.8\\) and then \\(0.8\\): the surfaces are identical.'],
    history: 'Folded normal laws go back to Leone, Nelson and Nottingham (1961); the bivariate case to Psarakis and Panaretos (2001).',
    learn: ['joint', 'transform', 'bvn'] });

  function truncP(r) { return 0.25 + Math.asin(r) / (2 * PI); }
  function millsInv(a) { return a < -30 ? -a / (1 - 1 / (a * a) + 3 / Math.pow(a, 4)) : S.normPdf(a) / S.normCdf(a); }   // φ(a)/Φ(a)
  add({ id: 'trunc-normal2', group: 'skewed', name: 'Bivariate normal truncated to the positive quadrant', kind: 'c', params: SCALE0(),
    range: function (p) { return { x: [0, 3.5 * p.s1], y: [0, 3.5 * p.s2] }; },
    pdf: function (x, y, p) { return (x < 0 || y < 0) ? 0 : phi2(x, y, 0, 0, p.s1, p.s2, p.r) / truncP(p.r); },
    mom: function (p) {
      var P0 = truncP(p.r), w = Math.sqrt(1 - p.r * p.r) / (2 * PI), m = (1 + p.r) / (2 * Math.sqrt(2 * PI) * P0);
      var e11 = (P0 + p.r * w) / P0, e12 = (p.r * P0 + w) / P0;
      return { mx: m * p.s1, my: m * p.s2, vx: (e11 - m * m) * p.s1 * p.s1, vy: (e11 - m * m) * p.s2 * p.s2, cov: (e12 - m * m) * p.s1 * p.s2 };
    },
    regYX: function (x, p) { var s = Math.sqrt(1 - p.r * p.r), a = p.r * x / p.s1 / s; return p.s2 * (p.r * x / p.s1 + s * millsInv(a)); },
    regXY: function (y, p) { var s = Math.sqrt(1 - p.r * p.r), a = p.r * y / p.s2 / s; return p.s1 * (p.r * y / p.s2 + s * millsInv(a)); },
    sample: function (p, R) { for (;;) { var z = normPair(p, R); if (z[0] > 0 && z[1] > 0) return z; } },
    sampler: 'Normal pairs are drawn until one falls in the positive quadrant (rejection).',
    tex: 'f(x,y)=\\frac{\\phi_2(x,y)}{P},\\quad P=\\frac14+\\frac{\\arcsin\\rho}{2\\pi},\\quad x,y>0',
    support: '\\(x > 0,\\ y > 0\\)',
    about: 'A bivariate normal law with means 0 kept only where both values are positive: what is seen when only positive readings are recorded.',
    facts: ['\\(P = \\frac14 + \\frac{\\arcsin\\rho}{2\\pi}\\) is the chance that both normal values are positive (Sheppard\u2019s formula).',
      '\\(E(X) = \\sigma_1\\frac{1+\\rho}{2\\sqrt{2\\pi}\\,P}\\).', 'The regression of \\(Y\\) on \\(X\\) is no longer a straight line: \\(E(Y \\mid x)\\) adds an inverse Mills ratio term.'],
    notice: ['Make \\(\\rho\\) negative: the probability left in the quadrant hugs the two axes.'],
    history: 'Truncated bivariate normal moments were found by Rosenbaum (1961).',
    learn: ['joint', 'truncated', 'bvn'] });

  var BSZ = [-8, -6, -5, -4, -3, -2, -1.5, -1, -0.5, 0, 0.5, 1, 1.5, 2, 3, 4, 5, 6, 8];
  function bsZ(x, a, b) { return (Math.sqrt(x / b) - Math.sqrt(b / x)) / a; }
  function bsT(z, a, b) { var h = a * z / 2; return b * Math.pow(h + Math.sqrt(h * h + 1), 2); }
  function bsEB(p) {          // E[Z1 R1 Z2 R2] with R = sqrt(1 + a²Z²/4), by integrating over the normal pair
    return remember('bs' + p.a1 + ',' + p.a2 + ',' + p.r, function () {
      var s = Math.sqrt(1 - p.r * p.r), g = function (z, a) { return z * Math.sqrt(1 + a * a * z * z / 4); };
      return integrate1(function (z) {
        return S.normPdf(z) * g(z, p.a1) * integrate1(function (w) { return S.normPdf(w) * g(p.r * z + s * w, p.a2); }, -10, 10, [-4, -2, 0, 2, 4], 6);
      }, -10, 10, [-4, -2, 0, 2, 4], 6);
    });
  }
  add({ id: 'birnbaum-saunders2', group: 'skewed', name: 'Bivariate Birnbaum–Saunders (fatigue-life) law', kind: 'c',
    params: [P('a1', 'α₁ (shape of X)', 0.1, 2, 0.05, 0.5), P('a2', 'α₂ (shape of Y)', 0.1, 2, 0.05, 0.8), P('b1', 'β₁ (median of X)', 0.2, 4, 0.1, 1), P('b2', 'β₂ (median of Y)', 0.2, 4, 0.1, 1),
      P('r', 'ρ (correlation of the normal pair)', -0.95, 0.95, 0.05, 0.5)],
    range: function (p) { return { x: [bsT(-4, p.a1, p.b1), bsT(4, p.a1, p.b1)], y: [bsT(-4, p.a2, p.b2), bsT(4, p.a2, p.b2)] }; },
    xbreaks: function (p) { return BSZ.map(function (z) { return bsT(z, p.a1, p.b1); }); },
    ybreaks: function (x, p) { return BSZ.map(function (z) { return bsT(z, p.a2, p.b2); }); },
    pdf: function (x, y, p) {
      if (x <= 0 || y <= 0) return 0;
      var j1 = (Math.sqrt(x / p.b1) + Math.sqrt(p.b1 / x)) / (2 * p.a1 * x), j2 = (Math.sqrt(y / p.b2) + Math.sqrt(p.b2 / y)) / (2 * p.a2 * y);
      return phi2(bsZ(x, p.a1, p.b1), bsZ(y, p.a2, p.b2), 0, 0, 1, 1, p.r) * j1 * j2;
    },
    mom: function (p) {
      var c = p.b1 * p.b2 * (p.a1 * p.a2 * bsEB(p) + p.a1 * p.a1 * p.a2 * p.a2 * p.r * p.r / 2);
      return { mx: p.b1 * (1 + p.a1 * p.a1 / 2), my: p.b2 * (1 + p.a2 * p.a2 / 2), vx: Math.pow(p.a1 * p.b1, 2) * (1 + 1.25 * p.a1 * p.a1),
        vy: Math.pow(p.a2 * p.b2, 2) * (1 + 1.25 * p.a2 * p.a2), cov: c };
    },
    sample: function (p, R) { var z1 = R.norm(), z2 = p.r * z1 + Math.sqrt(1 - p.r * p.r) * R.norm(); return [bsT(z1, p.a1, p.b1), bsT(z2, p.a2, p.b2)]; },
    sampler: 'A standard normal pair \\((Z_1, Z_2)\\) with correlation \\(\\rho\\); then \\(X = \\beta_1\\left[\\frac{\\alpha_1Z_1}{2} + \\sqrt{\\left(\\frac{\\alpha_1Z_1}{2}\\right)^2 + 1}\\right]^2\\), and likewise \\(Y\\).',
    tex: 'f(x,y)=\\phi_2\\!\\left(z_1(x),z_2(y);\\rho\\right)\\,z_1\'(x)\\,z_2\'(y),\\quad z_i(t)=\\frac{1}{\\alpha_i}\\left(\\sqrt{\\frac{t}{\\beta_i}}-\\sqrt{\\frac{\\beta_i}{t}}\\right)',
    support: '\\(x > 0,\\ y > 0\\)',
    about: 'A model for the times to failure of two parts that wear under the same repeated stress. Each time is a fixed function of a normal variable, and the two normal variables are correlated.',
    facts: ['Each marginal is Birnbaum\u2013Saunders: \\(E(X) = \\beta_1(1 + \\alpha_1^2/2)\\), \\(V(X) = (\\alpha_1\\beta_1)^2(1 + 5\\alpha_1^2/4)\\), median \\(\\beta_1\\).',
      'The covariance has no closed form; the atlas finds it by integrating over the normal pair.', '\\(1/X\\) has the same kind of law, with median \\(1/\\beta_1\\).'],
    notice: ['Raise \\(\\alpha_1\\): the marginal of \\(X\\) grows a long right tail.'],
    history: 'Birnbaum and Saunders (1969) derived the law from a model of crack growth; the bivariate form is due to Kundu, Balakrishnan and Jamalizadeh (2010).',
    learn: ['joint', 'transform', 'bvn'] });

  function nakEXY(p) {
    var sc = p.om / p.m, s = 0;
    if (p.rho === 0) return Math.pow(Math.exp(lgamma(p.m + 0.5) - lgamma(p.m)), 2) * sc;
    for (var k = 0; k < 20000; k++) {
      var lw = lgamma(p.m + k) - lgamma(p.m) - lgamma(k + 1) + p.m * Math.log(1 - p.rho) + k * Math.log(p.rho);
      var t = Math.exp(lw + 2 * (lgamma(p.m + k + 0.5) - lgamma(p.m + k)));
      s += t; if (k > 10 && t < 1e-17 * s) break;
    }
    return sc * (1 - p.rho) * s;
  }
  add({ id: 'nakagami2', group: 'skewed', name: 'Bivariate Nakagami-m law', kind: 'c',
    params: [P('m', 'm (shape, common)', 1, 5, 0.1, 1.5), P('om', 'Ω (mean square, common)', 0.5, 4, 0.1, 1), P('rho', 'ρ (correlation of X² and Y²)', 0, 0.9, 0.05, 0.5)],
    range: function (p) { var t = Math.sqrt(p.om) * (1 + 3 / Math.sqrt(p.m)); return { x: [0, t], y: [0, t] }; },
    pdf: function (x, y, p) {
      if (x <= 0 || y <= 0) return 0;
      var sc = p.om / p.m, u = x * x / sc, v = y * y / sc, rho = p.rho;
      if (rho === 0 || 2 * Math.sqrt(rho * u * v) / (1 - rho) < 700) return 4 * x * y * kibbleDens(x * x, y * y, p.m, rho, sc);
      var z = 2 * Math.sqrt(rho * u * v) / (1 - rho), lb = z - 0.5 * Math.log(2 * PI * z);     // far out: the large-z form of ln I
      return 4 * x * y * Math.exp(((p.m - 1) / 2) * Math.log(u * v / rho) - (u + v) / (1 - rho) - lgamma(p.m) - Math.log(1 - rho) + lb) / (sc * sc);
    },
    mom: function (p) {
      var mx = Math.exp(lgamma(p.m + 0.5) - lgamma(p.m)) * Math.sqrt(p.om / p.m);
      return { mx: mx, my: mx, vx: p.om - mx * mx, vy: p.om - mx * mx, cov: nakEXY(p) - mx * mx };
    },
    sample: function (p, R) {
      var N = p.rho > 0 ? R.poisson(R.gamma(p.m) * p.rho / (1 - p.rho)) : 0, c = (1 - p.rho) * p.om / p.m;
      return [Math.sqrt(R.gamma(p.m + N) * c), Math.sqrt(R.gamma(p.m + N) * c)];
    },
    sampler: 'A Kibble gamma pair \\((U, V)\\) (shape \\(m\\), scale \\(\\Omega/m\\), correlation \\(\\rho\\)) drawn as a negative binomial mixture; then \\(X = \\sqrt U\\), \\(Y = \\sqrt V\\).',
    tex: 'f(x,y)=4xy\\,g(x^2,y^2),\\quad g = \\text{the Kibble bivariate gamma density with shape } m,\\ \\text{scale } \\Omega/m,\\ \\text{correlation } \\rho',
    support: '\\(x > 0,\\ y > 0\\)',
    about: 'The strengths (amplitudes) of a radio signal received on two nearby aerials. Their squares, the powers, follow the Kibble bivariate gamma law.',
    facts: ['Each marginal is Nakagami: \\(E(X) = \\frac{\\Gamma(m + 1/2)}{\\Gamma(m)}\\sqrt{\\Omega/m}\\), \\(E(X^2) = \\Omega\\).', '\\(m = 1\\) is the bivariate Rayleigh law.',
      '\\(E(XY)\\) is a series: given a negative binomial count \\(N\\), \\(X^2\\) and \\(Y^2\\) are independent gamma variables.'],
    notice: ['Raise \\(m\\): the marginals become nearly normal and the surface a tilted bell.'],
    history: 'M. Nakagami (1960) fitted the law to fading radio signals; the bivariate form follows from Kibble\u2019s bivariate gamma (1941).',
    learn: ['joint', 'transform', 'gammad'] });

  /* ---------------- More gamma laws ---------------- */
  function moranZ(x, k) { return S.gammaP(k, x) < 0.5 ? S.normInv(S.gammaP(k, x)) : -S.normInv(S.gammaQ(k, x)); }
  function moranEXY(p) {
    return remember('moran' + p.a1 + ',' + p.a2 + ',' + p.r, function () {
      var q = glNodes(-9, 9, [-6, -4, -2, -1, 0, 1, 2, 4, 6], 8), X = q.t.map(function (z) { return gammaZ(p.a1, z); }), Y = q.t.map(function (z) { return gammaZ(p.a2, z); });
      var s = 0;
      for (var i = 0; i < q.t.length; i++) for (var j = 0; j < q.t.length; j++) s += q.w[i] * q.w[j] * phi2(q.t[i], q.t[j], 0, 0, 1, 1, p.r) * X[i] * Y[j];
      return s;
    });
  }
  add({ id: 'moran', group: 'gamma', name: 'Moran bivariate gamma (normal copula, gamma marginals)', kind: 'c',
    params: [P('a1', 'k₁ (shape of X)', 0.5, 8, 0.1, 2), P('a2', 'k₂ (shape of Y)', 0.5, 8, 0.1, 4), P('r', 'ρ (normal correlation)', -0.9, 0.95, 0.05, 0.6)],
    range: function (p) { return { x: [0, p.a1 + 4.5 * Math.sqrt(p.a1) + 1], y: [0, p.a2 + 4.5 * Math.sqrt(p.a2) + 1] }; },
    xbreaks: function (p) { return GEO.concat([-3, -2, -1, 0, 1, 2, 3].map(function (z) { return gammaZ(p.a1, z); })); },
    ybreaks: function (x, p) { return GEO.concat([-3, -2, -1, 0, 1, 2, 3].map(function (z) { return gammaZ(p.a2, z); })); },
    pdf: function (x, y, p) {
      if (x <= 0 || y <= 0) return 0;
      var z1 = moranZ(x, p.a1), z2 = moranZ(y, p.a2), r = p.r;
      var lc = -(r * r * (z1 * z1 + z2 * z2) - 2 * r * z1 * z2) / (2 * (1 - r * r)) - 0.5 * Math.log(1 - r * r);
      return Math.exp(lc + (p.a1 - 1) * Math.log(x) - x - lgamma(p.a1) + (p.a2 - 1) * Math.log(y) - y - lgamma(p.a2));
    },
    mom: function (p) { return { mx: p.a1, my: p.a2, vx: p.a1, vy: p.a2, cov: moranEXY(p) - p.a1 * p.a2 }; },
    sample: function (p, R) { var z1 = R.norm(), z2 = p.r * z1 + Math.sqrt(1 - p.r * p.r) * R.norm(); return [gammaZ(p.a1, z1), gammaZ(p.a2, z2)]; },
    sampler: 'A standard normal pair \\((Z_1, Z_2)\\) with correlation \\(\\rho\\); then \\(X = G_1^{-1}(\\Phi(Z_1))\\) and \\(Y = G_2^{-1}(\\Phi(Z_2))\\), with \\(G_i\\) the gamma distribution functions (inverted numerically).',
    tex: 'f(x,y)=c_\\rho\\!\\left(G_1(x),G_2(y)\\right)g_1(x)\\,g_2(y),\\quad c_\\rho=\\text{Gaussian copula density},\\ g_i=\\text{gamma}(k_i)\\text{ densities}',
    support: '\\(x > 0,\\ y > 0\\)',
    about: 'Gamma marginals of any shapes joined by the normal (Gaussian) copula: the dependence can be negative as well as positive, unlike most bivariate gamma laws.',
    facts: ['Each marginal is gamma: \\(E(X) = V(X) = k_1\\).', 'The correlation of \\((X, Y)\\) is a little smaller in size than \\(\\rho\\); the atlas finds it by integrating over the normal pair.',
      'Spearman\u2019s \\(\\rho_S = \\frac{6}{\\pi}\\arcsin\\frac{\\rho}{2}\\), whatever the shapes.'],
    notice: ['Set \\(\\rho\\) negative: compare with the Kibble or McKay laws, which cannot do this.'],
    history: 'P. A. P. Moran (1969), Statistical inference with bivariate gamma distributions.',
    learn: ['joint', 'gammad', 'copula'] });

  function gcJ(p) {
    return remember('gc' + p.a + ',' + p.b + ',' + p.t, function () {
      return integrate1(function (y) { return Math.exp((p.b - 1) * Math.log(y) - y - p.a * Math.log1p(p.t * y)); }, 0, 60 + 3 * p.b, [1e-6, 1e-3, 0.1, 1, 3, 10, 30], 12);
    });
  }
  function gcE(p, g) { return integrate1(function (y) { return g(y) * Math.exp((p.b - 1) * Math.log(y) - y - p.a * Math.log1p(p.t * y)); }, 0, 60 + 3 * p.b, [1e-6, 1e-3, 0.1, 1, 3, 10, 30], 12) / gcJ(p); }
  add({ id: 'gamma-conditionals', group: 'gamma', name: 'Gamma conditionals law', kind: 'c',
    params: [P('a', 'a (shape of X given Y)', 0.5, 5, 0.1, 2), P('b', 'b (shape of Y given X)', 0.5, 5, 0.1, 3), P('t', 'θ (interaction, 0 = independent)', 0, 4, 0.05, 1)],
    range: function (p) { return { x: [0, p.a + 4.5 * Math.sqrt(p.a) + 1], y: [0, p.b + 4.5 * Math.sqrt(p.b) + 1] }; },
    xbreaks: function () { return GEO; }, ybreaks: function () { return GEO; },
    pdf: function (x, y, p) {
      if (x <= 0 || y <= 0) return 0;
      return Math.exp((p.a - 1) * Math.log(x) + (p.b - 1) * Math.log(y) - x - y - p.t * x * y - lgamma(p.a)) / gcJ(p);
    },
    mom: function (p) {
      var a = p.a, t = p.t, mx = gcE(p, function (y) { return a / (1 + t * y); }), my = gcE(p, function (y) { return y; });
      return { mx: mx, my: my, vx: gcE(p, function (y) { return a * (a + 1) / Math.pow(1 + t * y, 2); }) - mx * mx,
        vy: gcE(p, function (y) { return y * y; }) - my * my, cov: gcE(p, function (y) { return a * y / (1 + t * y); }) - mx * my };
    },
    regYX: function (x, p) { return p.b / (1 + p.t * x); }, regXY: function (y, p) { return p.a / (1 + p.t * y); },
    sample: function (p, R) {
      var T = invTable('gc' + p.a + ',' + p.b + ',' + p.t, function (y) { return y <= 0 ? 0 : Math.exp((p.b - 1) * Math.log(y) - y - p.a * Math.log1p(p.t * y)); }, tablePts(60 + 3 * p.b, 4000));
      var y = fromTable(T, R.u());
      return [R.gamma(p.a) / (1 + p.t * y), y];
    },
    sampler: '\\(Y\\) from its marginal \\(\\propto y^{b-1}e^{-y}(1+\\theta y)^{-a}\\) by inverting a table of its distribution function; then \\(X \\mid Y = y\\) is gamma with shape \\(a\\) and rate \\(1 + \\theta y\\).',
    tex: 'f(x,y)=k\\,x^{a-1}y^{b-1}e^{-x-y-\\theta xy},\\quad x,y>0',
    support: '\\(x > 0,\\ y > 0\\)',
    about: 'Every conditional law is gamma: \\(X \\mid Y = y\\) has shape \\(a\\) and rate \\(1 + \\theta y\\), and \\(Y \\mid X = x\\) has shape \\(b\\) and rate \\(1 + \\theta x\\). The joint law is fixed by that alone.',
    facts: ['\\(\\theta = 0\\) is independence; \\(\\theta > 0\\) gives negative correlation, never positive.', '\\(E(Y \\mid x) = \\frac{b}{1 + \\theta x}\\): a regression curve that is a hyperbola.',
      '\\(a = b = 1\\) is the exponential conditionals law of Arnold and Strauss.', 'The constant \\(k\\) needs a one-dimensional integral (a confluent hypergeometric function).'],
    notice: ['Raise \\(\\theta\\): the probability is squeezed into an L shape along the two axes.'],
    history: 'Arnold, Castillo and Sarabia, Conditional Specification of Statistical Models (1999).',
    learn: ['joint', 'conditional', 'gammad'] });

  /* ---------------- Built from conditionals (phase 3) ---------------- */
  function pcM(s, p) { return Math.exp((1 - p.a) * s) / (1 + p.t * Math.expm1(s)); }      // the marginal of Y in s = ln(1 + y), up to a constant
  function pcE(p, g) {
    var I = function (h) { return integrate1(function (s) { return h(Math.expm1(s)) * pcM(s, p); }, 0, 90, [0.5, 1, 2, 4, 8, 16, 32], 12); };
    return remember('pc' + p.a + ',' + p.t + ',' + g.name, function () { return I(g) / I(function () { return 1; }); });
  }
  add({ id: 'pareto-conditionals', group: 'built', heavy: true, name: 'Pareto conditionals law', kind: 'c',
    params: [P('a', 'α (tail index)', 3, 10, 0.1, 5), P('t', 'θ (1 = independent)', 0.05, 4, 0.05, 0.5)],
    range: function (p) { var top = 3 * (Math.pow(200, 1 / p.a) - 1) + 0.5; return { x: [0, top], y: [0, top] }; },
    pdf: function (x, y, p) {
      if (x < 0 || y < 0) return 0;
      var J = remember('pcJ' + p.a + ',' + p.t, function () { return integrate1(function (s) { return pcM(s, p); }, 0, 90, [0.5, 1, 2, 4, 8, 16, 32], 12); });
      return p.a / J * Math.pow(1 + x + y + p.t * x * y, -(p.a + 1));
    },
    mom: function (p) {
      var a = p.a, t = p.t;
      var m = pcE(p, function ey(y) { return y; }), m2 = pcE(p, function ey2(y) { return y * y; });
      var xy = pcE(p, function exy(y) { return y * (1 + y) / ((a - 1) * (1 + t * y)); });
      return { mx: m, my: m, vx: m2 - m * m, vy: m2 - m * m, cov: xy - m * m };
    },
    regYX: function (x, p) { return (1 + x) / ((p.a - 1) * (1 + p.t * x)); },
    regXY: function (y, p) { return (1 + y) / ((p.a - 1) * (1 + p.t * y)); },
    sample: function (p, R) {
      var pts = []; for (var i = 0; i <= 4000; i++) pts.push(60 * i / 4000);
      var T = invTable('pc' + p.a + ',' + p.t, function (s) { return pcM(s, p); }, pts);
      var y = Math.expm1(fromTable(T, R.u())), sc = (1 + y) / (1 + p.t * y);
      return [sc * (Math.pow(R.u(), -1 / p.a) - 1), y];
    },
    sampler: '\\(Y\\) from its marginal \\(\\propto \\frac{(1+y)^{-\\alpha}}{1+\\theta y}\\) by inverting a table of its distribution function; then \\(X \\mid Y = y\\) is Lomax (Pareto II) with shape \\(\\alpha\\) and scale \\(\\frac{1+y}{1+\\theta y}\\).',
    tex: 'f(x,y)=k\\,(1+x+y+\\theta xy)^{-(\\alpha+1)},\\quad x,y>0',
    support: '\\(x > 0,\\ y > 0\\)',
    about: 'Every conditional law is a Pareto (Lomax) law: given \\(Y = y\\), \\(X\\) is Lomax with shape \\(\\alpha\\) and scale \\(\\frac{1+y}{1+\\theta y}\\).',
    facts: ['\\(\\theta = 1\\) is independence: \\(1 + x + y + xy = (1+x)(1+y)\\).', '\\(E(Y \\mid x) = \\frac{1 + x}{(\\alpha - 1)(1 + \\theta x)}\\), which rises with \\(x\\) when \\(\\theta < 1\\) and falls when \\(\\theta > 1\\).',
      'The marginal density of \\(X\\) is proportional to \\(\\frac{(1+x)^{-\\alpha}}{1+\\theta x}\\); it is not itself a Pareto law unless \\(\\theta = 1\\).'],
    notice: ['Move \\(\\theta\\) through 1: the regression curve on the contour map turns from rising to falling.'],
    history: 'Arnold (1987); Arnold, Castillo and Sarabia (1999).',
    learn: ['joint', 'conditional', 'pareto'] });

  add({ id: 'normal-parabola', group: 'built', name: 'Normal variable and a noisy square (uncorrelated but dependent)', kind: 'c',
    params: [P('s1', 'σ₁ (SD of X)', 0.3, 2, 0.05, 1), P('a', 'a (curvature)', -2, 2, 0.05, 1), P('sg', 'σ (noise SD)', 0.1, 2, 0.05, 0.5)],
    range: function (p) {
      var top = p.a * 9 * p.s1 * p.s1;
      return { x: [-3.5 * p.s1, 3.5 * p.s1], y: [Math.min(0, top) - 3.5 * p.sg, Math.max(0, top) + 3.5 * p.sg] };
    },
    pdf: function (x, y, p) { return S.normPdf(x / p.s1) / p.s1 * S.normPdf((y - p.a * x * x) / p.sg) / p.sg; },
    ybreaks: function (x, p) { var c = p.a * x * x; return [c - 3 * p.sg, c, c + 3 * p.sg]; },
    mom: function (p) { var v = p.s1 * p.s1; return { mx: 0, my: p.a * v, vx: v, vy: 2 * p.a * p.a * v * v + p.sg * p.sg, cov: 0 }; },
    regYX: function (x, p) { return p.a * x * x; }, regXY: function () { return 0; },
    sample: function (p, R) { var x = p.s1 * R.norm(); return [x, p.a * x * x + p.sg * R.norm()]; },
    sampler: '\\(X = \\sigma_1Z_1\\), then \\(Y = aX^2 + \\sigma Z_2\\), with \\(Z_1, Z_2\\) independent standard normal.',
    tex: 'f(x,y)=\\frac{1}{\\sigma_1}\\phi\\!\\left(\\frac{x}{\\sigma_1}\\right)\\frac{1}{\\sigma}\\phi\\!\\left(\\frac{y-ax^2}{\\sigma}\\right)',
    support: 'the whole plane',
    about: '\\(Y\\) is almost a function of \\(X\\), yet their correlation is exactly zero. Correlation measures only straight-line dependence.',
    facts: ['\\(\\text{Cov}(X, Y) = aE(X^3) = 0\\), because the normal law is symmetric.', '\\(E(Y \\mid x) = ax^2\\): the regression curve is a parabola, while \\(E(X \\mid y) = 0\\) for every \\(y\\).',
      '\\(V(Y) = 2a^2\\sigma_1^4 + \\sigma^2\\).'],
    notice: ['Shrink \\(\\sigma\\) to 0.1: the surface becomes a thin parabolic ridge, and the summary still says the correlation is 0.'],
    history: 'A standard warning example in courses on correlation.',
    learn: ['joint', 'condexp', 'pearson'] });

  /* ---------------- More Pareto and bounded laws ---------------- */
  add({ id: 'bivariate-f', group: 'bounded', heavy: true, name: 'Bivariate F law (common denominator)', kind: 'c',
    params: [P('n0', 'ν₀ (degrees of freedom of the shared denominator)', 5, 40, 0.5, 12), P('n1', 'ν₁ (numerator of X)', 1, 30, 0.5, 4), P('n2', 'ν₂ (numerator of Y)', 1, 30, 0.5, 6)],
    range: function (p) {
      var m = p.n0 / (p.n0 - 2), v = function (n) { return 2 * p.n0 * p.n0 * (n + p.n0 - 2) / (n * Math.pow(p.n0 - 2, 2) * Math.max(p.n0 - 4, 0.5)); };
      return { x: [0, m + 4 * Math.sqrt(v(p.n1))], y: [0, m + 4 * Math.sqrt(v(p.n2))] };
    },
    pdf: function (x, y, p) {
      if (x <= 0 || y <= 0) return 0;
      var n = p.n0 + p.n1 + p.n2;
      return Math.exp(lgamma(n / 2) - lgamma(p.n0 / 2) - lgamma(p.n1 / 2) - lgamma(p.n2 / 2) + (p.n0 * Math.log(p.n0) + p.n1 * Math.log(p.n1) + p.n2 * Math.log(p.n2)) / 2 +
        (p.n1 / 2 - 1) * Math.log(x) + (p.n2 / 2 - 1) * Math.log(y) - (n / 2) * Math.log(p.n0 + p.n1 * x + p.n2 * y));
    },
    mom: function (p) {
      var n0 = p.n0, m = n0 / (n0 - 2);
      if (n0 <= 4) return { mx: m, my: m, vx: NaN, vy: NaN, cov: NaN, why: 'The variances exist only for ν₀ > 4.' };
      var v = function (n) { return 2 * n0 * n0 * (n + n0 - 2) / (n * (n0 - 2) * (n0 - 2) * (n0 - 4)); };
      return { mx: m, my: m, vx: v(p.n1), vy: v(p.n2), cov: 2 * n0 * n0 / ((n0 - 2) * (n0 - 2) * (n0 - 4)) };
    },
    regYX: function (x, p) { return (p.n0 + p.n1 * x) / (p.n0 + p.n1 - 2); }, regXY: function (y, p) { return (p.n0 + p.n2 * y) / (p.n0 + p.n2 - 2); },
    sample: function (p, R) { var d = 2 * R.gamma(p.n0 / 2) / p.n0; return [2 * R.gamma(p.n1 / 2) / p.n1 / d, 2 * R.gamma(p.n2 / 2) / p.n2 / d]; },
    sampler: 'Three independent chi-square variables \\(U_0, U_1, U_2\\) (each \\(2\\times\\)Gamma); \\(X = \\frac{U_1/\\nu_1}{U_0/\\nu_0}\\), \\(Y = \\frac{U_2/\\nu_2}{U_0/\\nu_0}\\).',
    tex: 'f(x,y)=\\frac{\\Gamma\\left(\\frac{\\nu}{2}\\right)\\nu_0^{\\nu_0/2}\\nu_1^{\\nu_1/2}\\nu_2^{\\nu_2/2}}{\\Gamma\\left(\\frac{\\nu_0}{2}\\right)\\Gamma\\left(\\frac{\\nu_1}{2}\\right)\\Gamma\\left(\\frac{\\nu_2}{2}\\right)}\\,\\frac{x^{\\nu_1/2-1}y^{\\nu_2/2-1}}{(\\nu_0+\\nu_1x+\\nu_2y)^{\\nu/2}},\\quad \\nu=\\nu_0+\\nu_1+\\nu_2',
    support: '\\(x > 0,\\ y > 0\\)',
    about: 'Two F ratios that share the same denominator, as when two treatment mean squares are each divided by the same error mean square in an analysis of variance.',
    facts: ['Each marginal is an F law: \\(X \\sim F(\\nu_1, \\nu_0)\\), \\(E(X) = \\frac{\\nu_0}{\\nu_0 - 2}\\).', '\\(\\text{Cov}(X, Y) = \\frac{2\\nu_0^2}{(\\nu_0-2)^2(\\nu_0-4)} > 0\\): the shared denominator always gives positive correlation.',
      '\\(E(Y \\mid x) = \\frac{\\nu_0 + \\nu_1x}{\\nu_0 + \\nu_1 - 2}\\), a straight line.', 'It is the inverted Dirichlet law with the variables rescaled.'],
    notice: ['Raise \\(\\nu_0\\): the shared denominator varies less, and the correlation fades.'],
    history: 'The joint law of F ratios with a common denominator appears in Kimball (1951) and in work on simultaneous tests in ANOVA.',
    learn: ['joint', 'fdist', 'beta2'] });

  function burrMom(c, k, r) { return Math.exp(lgamma(k - r / c) + lgamma(1 + r / c) - lgamma(k)); }
  add({ id: 'burr2', group: 'bounded', heavy: true, name: 'Bivariate Burr XII law (Takahasi)', kind: 'c',
    params: [P('c1', 'c₁ (shape of X)', 0.5, 5, 0.1, 2), P('c2', 'c₂ (shape of Y)', 0.5, 5, 0.1, 3), P('k', 'k (tail shape)', 0.5, 8, 0.1, 3)],
    range: function (p) { var q = Math.pow(0.005, -1 / p.k) - 1; return { x: [0, Math.pow(q, 1 / p.c1)], y: [0, Math.pow(q, 1 / p.c2)] }; },
    pdf: function (x, y, p) {
      if (x <= 0 || y <= 0) return 0;
      var a = Math.pow(x, p.c1), b = Math.pow(y, p.c2);
      return p.k * (p.k + 1) * p.c1 * p.c2 * a * b / (x * y) * Math.pow(1 + a + b, -p.k - 2);
    },
    mom: function (p) {
      if (p.k * p.c1 <= 2 || p.k * p.c2 <= 2) return { mx: NaN, my: NaN, vx: NaN, vy: NaN, cov: NaN, why: 'The variances exist only when k·c₁ > 2 and k·c₂ > 2.' };
      var mx = burrMom(p.c1, p.k, 1), my = burrMom(p.c2, p.k, 1);
      var exy = Math.exp(lgamma(1 + 1 / p.c1) + lgamma(1 + 1 / p.c2) + lgamma(p.k - 1 / p.c1 - 1 / p.c2) - lgamma(p.k));
      return { mx: mx, my: my, vx: burrMom(p.c1, p.k, 2) - mx * mx, vy: burrMom(p.c2, p.k, 2) - my * my, cov: exy - mx * my };
    },
    regYX: function (x, p) { return Math.exp(lgamma(1 + 1 / p.c2) + lgamma(p.k + 1 - 1 / p.c2) - lgamma(p.k + 1)) * Math.pow(1 + Math.pow(x, p.c1), 1 / p.c2); },
    regXY: function (y, p) { return Math.exp(lgamma(1 + 1 / p.c1) + lgamma(p.k + 1 - 1 / p.c1) - lgamma(p.k + 1)) * Math.pow(1 + Math.pow(y, p.c2), 1 / p.c1); },
    sample: function (p, R) { var w = R.gamma(p.k); return [Math.pow(R.exp() / w, 1 / p.c1), Math.pow(R.exp() / w, 1 / p.c2)]; },
    sampler: 'A gamma frailty \\(W \\sim \\text{Gamma}(k)\\); given \\(W\\), \\(X = (E_1/W)^{1/c_1}\\) and \\(Y = (E_2/W)^{1/c_2}\\) with \\(E_1, E_2\\) independent exponentials.',
    tex: 'P(X>x,\\,Y>y)=\\left(1+x^{c_1}+y^{c_2}\\right)^{-k},\\quad x,y>0',
    support: '\\(x > 0,\\ y > 0\\)',
    about: 'Two Burr XII variables that share a gamma frailty: one unseen common factor makes both large or both small.',
    facts: ['Each marginal is Burr XII: \\(P(X > x) = (1 + x^{c_1})^{-k}\\).', '\\(c_1 = c_2 = 1\\) is the bivariate Lomax law.',
      '\\(E(XY) = \\frac{\\Gamma(1 + 1/c_1)\\Gamma(1 + 1/c_2)\\Gamma(k - 1/c_1 - 1/c_2)}{\\Gamma(k)}\\).', 'Its survival copula (the copula of the survival function) is the Clayton copula with \\(\\theta = 1/k\\).'],
    notice: ['Lower \\(k\\): the frailty varies more, the dependence grows, and the tails lengthen.'],
    history: 'K. Takahasi (1965), Note on the multivariate Burr\u2019s distribution; I. W. Burr (1942) gave the univariate family.',
    learn: ['joint', 'pareto', 'mixture'] });

  /* ---------------- More Bayesian laws ---------------- */
  add({ id: 'normal-inv-gamma', group: 'bayes', heavy: true, name: 'Normal–inverse-gamma prior (mean and variance)', kind: 'c',
    params: [P('m0', 'm₀ (prior mean of μ)', -3, 3, 0.1, 0), P('ka', 'κ (prior sample size)', 0.2, 5, 0.1, 1), P('a', 'a (shape of σ²)', 3, 10, 0.1, 5), P('b', 'b (scale of σ²)', 0.2, 5, 0.1, 2)],
    range: function (p) {
      var my = p.b / (p.a - 1), vy = my * my / (p.a - 2), sx = Math.sqrt(my / p.ka);
      return { x: [p.m0 - 4.5 * sx, p.m0 + 4.5 * sx], y: [0, my + 5 * Math.sqrt(vy)] };
    },
    pdf: function (x, y, p) {
      if (y <= 0) return 0;
      var d = x - p.m0;
      return Math.exp(0.5 * Math.log(p.ka / (2 * PI * y)) - p.ka * d * d / (2 * y) + p.a * Math.log(p.b) - lgamma(p.a) - (p.a + 1) * Math.log(y) - p.b / y);
    },
    mom: function (p) {
      var my = p.b / (p.a - 1);
      return { mx: p.m0, my: my, vx: my / p.ka, vy: my * my / (p.a - 2), cov: 0 };
    },
    regYX: function (x, p) { var d = x - p.m0; return (p.b + p.ka * d * d / 2) / (p.a - 0.5); }, regXY: function (y, p) { return p.m0; },
    sample: function (p, R) { var y = p.b / R.gamma(p.a); return [p.m0 + Math.sqrt(y / p.ka) * R.norm(), y]; },
    sampler: '\\(\\sigma^2 = b/G\\) with \\(G \\sim \\text{Gamma}(a)\\); then \\(\\mu \\sim N(m_0, \\sigma^2/\\kappa)\\).',
    tex: 'f(\\mu,\\sigma^2)=\\sqrt{\\frac{\\kappa}{2\\pi\\sigma^2}}\\,e^{-\\kappa(\\mu-m_0)^2/(2\\sigma^2)}\\cdot\\frac{b^a}{\\Gamma(a)}(\\sigma^2)^{-a-1}e^{-b/\\sigma^2}',
    support: '\\(-\\infty < \\mu < \\infty,\\ \\sigma^2 > 0\\) (horizontal axis \\(\\mu\\), vertical axis \\(\\sigma^2\\))',
    about: 'The conjugate prior for the mean and the variance of a normal sample: \\(\\sigma^2\\) is inverse gamma and, given \\(\\sigma^2\\), \\(\\mu\\) is normal with variance \\(\\sigma^2/\\kappa\\).',
    facts: ['\\(\\mu\\) and \\(\\sigma^2\\) are uncorrelated but not independent: the spread of \\(\\mu\\) grows with \\(\\sigma^2\\).', 'Marginally, \\(\\mu\\) has a Student \\(t\\) law with \\(2a\\) degrees of freedom.',
      '\\(E(\\sigma^2 \\mid \\mu) = \\frac{b + \\kappa(\\mu - m_0)^2/2}{a - 1/2}\\): a parabola.', 'It is the normal\u2013gamma prior of this atlas with the precision \\(1/\\sigma^2\\) replaced by the variance.'],
    notice: ['The contours are shaped like a funnel: a narrow neck near \\(\\sigma^2 = 0\\) and a wide mouth higher up.'],
    history: 'Conjugate priors for the normal model are set out in Raiffa and Schlaifer (1961) and DeGroot (1970).',
    learn: ['joint', 'bayes', 'gammad'] });

  /* ---------------- More lifetimes ---------------- */
  function mowR(lam, other, s) {     // ∫ other·u^s e^{−other·u} λ^{−s} γ(1+s, λu) du
    return integrate1(function (u) { return other * Math.pow(u, s) * Math.exp(-other * u) * Math.exp(lgamma(1 + s) - s * Math.log(lam)) * S.gammaP(1 + s, lam * u); },
      0, 80 / other, [0.01 / other, 0.1 / other, 1 / other, 3 / other, 10 / other, 30 / other], 12);
  }
  add({ id: 'mo-weibull', group: 'lifetime', name: 'Marshall–Olkin bivariate Weibull', kind: 'c',
    params: [P('l1', 'λ₁ (shock to X only)', 0.2, 3, 0.1, 1), P('l2', 'λ₂ (shock to Y only)', 0.2, 3, 0.1, 1), P('l12', 'λ₁₂ (common shock)', 0, 3, 0.1, 0.5), P('c', 'c (Weibull shape)', 0.5, 4, 0.1, 2)],
    range: function (p) { var m = Math.min(p.l1 + p.l12, p.l2 + p.l12), t = Math.pow(4.6 / m, 1 / p.c); return { x: [0, t], y: [0, t] }; },
    pdf: function (x, y, p) {
      if (x <= 0 || y <= 0) return 0;
      var c = p.c, a = p.l1 + p.l12, b = p.l2 + p.l12, xc = Math.pow(x, c), yc = Math.pow(y, c), k = c * c * Math.pow(x * y, c - 1);
      var hi = a * p.l2 * k * Math.exp(-a * xc - p.l2 * yc), lo = p.l1 * b * k * Math.exp(-p.l1 * xc - b * yc);
      return x > y ? hi : y > x ? lo : 0.5 * (hi + lo);       // on x = y: mean of the two sides
    },
    ybreaks: function (x) { return [x]; },
    singular: function (p) {
      var L = p.l1 + p.l2 + p.l12;
      return { mass: p.l12 / L, line: 'x = y', density: function (t) { return p.l12 * p.c * Math.pow(t, p.c - 1) * Math.exp(-L * Math.pow(t, p.c)); } };
    },
    mom: function (p) {
      var s = 1 / p.c, a = p.l1 + p.l12, b = p.l2 + p.l12, L = p.l1 + p.l2 + p.l12;
      var mx = Math.exp(lgamma(1 + s)) * Math.pow(a, -s), my = Math.exp(lgamma(1 + s)) * Math.pow(b, -s);
      var exy = mowR(p.l2, a, s) + mowR(p.l1, b, s) + p.l12 * Math.exp(lgamma(1 + 2 * s)) * Math.pow(L, -1 - 2 * s);
      return { mx: mx, my: my, vx: Math.exp(lgamma(1 + 2 * s)) * Math.pow(a, -2 * s) - mx * mx, vy: Math.exp(lgamma(1 + 2 * s)) * Math.pow(b, -2 * s) - my * my, cov: exy - mx * my };
    },
    sample: function (p, R) {
      var e1 = R.exp() / p.l1, e2 = R.exp() / p.l2, e3 = p.l12 > 0 ? R.exp() / p.l12 : Infinity;
      return [Math.pow(Math.min(e1, e3), 1 / p.c), Math.pow(Math.min(e2, e3), 1 / p.c)];
    },
    sampler: 'Three independent exponential shocks \\(E_1, E_2, E_{12}\\); \\(X = \\min(E_1, E_{12})^{1/c}\\), \\(Y = \\min(E_2, E_{12})^{1/c}\\).',
    tex: 'P(X>x,\\,Y>y)=\\exp\\left\\{-\\lambda_1x^c-\\lambda_2y^c-\\lambda_{12}\\max(x,y)^c\\right\\}',
    support: '\\(x > 0,\\ y > 0\\), with a line of probability on \\(x = y\\)',
    about: 'The Marshall\u2013Olkin shock model on a Weibull time scale: \\(X^c\\) and \\(Y^c\\) are a Marshall\u2013Olkin exponential pair. The common shock again puts probability \\(\\lambda_{12}/\\lambda\\) on the line \\(x = y\\).',
    facts: ['Marginals are Weibull with shape \\(c\\): \\(P(X > x) = e^{-(\\lambda_1+\\lambda_{12})x^c}\\).', '\\(c = 1\\) is the Marshall\u2013Olkin exponential law.',
      'Probability \\(\\lambda_{12}/\\lambda\\) lies on the diagonal, \\(\\lambda = \\lambda_1 + \\lambda_2 + \\lambda_{12}\\); the surface shows the rest.', '\\(E(XY)\\) needs two one-dimensional integrals with the incomplete gamma function; the atlas works them out.'],
    notice: ['Raise \\(c\\) above 1: failures bunch up around a typical age instead of being most likely at the start.'],
    history: 'Marshall and Olkin (1967) gave the Weibull form beside the exponential one.',
    learn: ['joint', 'weibull', 'expo'] });

  /* ---------------- More logistic laws ---------------- */
  function logisF(x) { return x >= 0 ? 1 / (1 + Math.exp(-x)) : Math.exp(x) / (1 + Math.exp(x)); }
  function logisf(x) { var e = Math.exp(-Math.abs(x)); return e / ((1 + e) * (1 + e)); }
  function dilog(z) {          // Li₂(z) = Σ z^k / k², for −1 ≤ z ≤ 1
    if (z === 1) return PI * PI / 6;
    if (z < 0) { var w = z / (z - 1); return -dilog(w) - 0.5 * Math.pow(Math.log1p(-z), 2); }
    if (z > 0.5) return PI * PI / 6 - Math.log(z) * Math.log1p(-z) - dilog(1 - z);
    var s = 0, t = 1;
    for (var k = 1; k < 200; k++) { t *= z; s += t / (k * k); if (t < 1e-18) break; }
    return s;
  }
  A.dilog = dilog;
  add({ id: 'fgm-logistic', group: 'logistic', name: 'FGM law with logistic marginals', kind: 'c', params: [P('t', 'θ', -1, 1, 0.05, 0.8)],
    range: function () { return { x: [-7, 7], y: [-7, 7] }; },
    pdf: function (x, y, p) { return logisf(x) * logisf(y) * (1 + p.t * (1 - 2 * logisF(x)) * (1 - 2 * logisF(y))); },
    mom: function (p) { var v = PI * PI / 3; return { mx: 0, my: 0, vx: v, vy: v, cov: p.t }; },
    regYX: function (x, p) { return p.t * (2 * logisF(x) - 1); }, regXY: function (y, p) { return p.t * (2 * logisF(y) - 1); },
    sample: function (p, R) { var u = R.u(), v = fgmInv(p.t * (1 - 2 * u), R.u()); return [Math.log(u / (1 - u)), Math.log(v / (1 - v))]; },
    sampler: 'An FGM copula pair \\((U, V)\\) (by inverting the conditional distribution, a quadratic); then \\(X = \\ln\\frac{U}{1-U}\\), \\(Y = \\ln\\frac{V}{1-V}\\).',
    tex: 'f(x,y)=f(x)f(y)\\left[1+\\theta\\left(1-2F(x)\\right)\\left(1-2F(y)\\right)\\right],\\quad F(x)=\\frac{1}{1+e^{-x}},\\ f=F(1-F)',
    support: 'the whole plane',
    about: 'The FGM copula with logistic marginals. The logistic density is \\(F(1 - F)\\), which makes the covariance come out as simply \\(\\theta\\).',
    facts: ['\\(\\text{Cov}(X, Y) = \\theta\\left[\\int F(1 - F)\\,dx\\right]^2 = \\theta\\), so \\(\\text{Corr}(X, Y) = 3\\theta/\\pi^2\\), at most about 0.30.',
      '\\(E(Y \\mid x) = \\theta\\,(2F(x) - 1)\\): an S-shaped regression curve.', 'Each marginal is the standard logistic law, with variance \\(\\pi^2/3\\).'],
    notice: ['The regression curve on the contour map flattens out at \\(\\pm\\theta\\) on both sides.'],
    history: 'Farlie (1960), Gumbel (1960) and Morgenstern (1956).',
    learn: ['joint', 'copula'] });

  /* the AMH copula's conditional distribution ∂C/∂u = v[1 − θ(1 − v)] / [1 − θ(1 − u)(1 − v)]² */
  var amhSample = hsampler(function (u, v, p) { var D = 1 - p.t * (1 - u) * (1 - v); return v * (1 - p.t * (1 - v)) / (D * D); });
  add({ id: 'amh-logistic', group: 'logistic', name: 'Ali–Mikhail–Haq bivariate logistic', kind: 'c', params: [P('t', 'θ (1 gives Gumbel’s logistic)', -1, 0.95, 0.05, 0.6)],
    range: function () { return { x: [-7, 7], y: [-7, 7] }; },
    pdf: function (x, y, p) {
      var a = Math.exp(-x), b = Math.exp(-y), q = 1 - p.t, D = 1 + a + b + q * a * b;
      return a * b * (2 * (1 + q * a) * (1 + q * b) - q * D) / (D * D * D);
    },
    mom: function (p) { var v = PI * PI / 3; return { mx: 0, my: 0, vx: v, vy: v, cov: dilog(p.t) }; },
    sample: function (p, R) { var q = amhSample(p, R); return [Math.log(q[0] / (1 - q[0])), Math.log(q[1] / (1 - q[1]))]; },
    sampler: 'An Ali\u2013Mikhail\u2013Haq copula pair \\((U, V)\\); then \\(X = \\ln\\frac{U}{1-U}\\), \\(Y = \\ln\\frac{V}{1-V}\\).',
    tex: 'F(x,y)=\\frac{1}{1+e^{-x}+e^{-y}+(1-\\theta)e^{-x-y}},\\quad -1\\le\\theta<1',
    support: 'the whole plane',
    about: 'The law from which Ali, Mikhail and Haq built their copula: logistic marginals and a distribution function that is a simple fraction.',
    facts: ['\\(\\theta = 0\\) is independence; \\(\\theta \\to 1\\) gives Gumbel\u2019s bivariate logistic law (in the atlas), with correlation 1/2.',
      '\\(\\text{Cov}(X, Y) = \\sum_{k\\ge1}\\theta^k/k^2 = \\text{Li}_2(\\theta)\\), the dilogarithm; the correlation runs from \\(-1/4\\) at \\(\\theta = -1\\) towards \\(1/2\\).',
      'That sum comes from expanding the AMH copula as \\(uv\\sum_k\\theta^k(1-u)^k(1-v)^k\\) and integrating term by term.'],
    notice: ['At \\(\\theta = -1\\) the tilt is the strongest negative one this family allows.'],
    history: 'M. M. Ali, N. N. Mikhail and M. S. Haq (1978).',
    learn: ['joint', 'copula'] });

  /* ---------------- More extreme values ---------------- */
  add({ id: 'frechet-logistic', group: 'extreme', heavy: true, name: 'Bivariate Fréchet (logistic dependence)', kind: 'c',
    params: [P('al', 'α (tail index of each marginal)', 3, 10, 0.1, 5), P('m', 'm (dependence; 1 = independent)', 1, 5, 0.05, 2)],
    range: function (p) { var t = Math.pow(0.005, -1 / p.al) * 1.2; return { x: [0, t], y: [0, t] }; },
    pdf: function (x, y, p) {
      if (x <= 0 || y <= 0) return 0;
      return A.byId('bev-logistic').pdf(p.al * Math.log(x), p.al * Math.log(y), { m: p.m }) * p.al * p.al / (x * y);
    },
    xbreaks: function (p) { return [1e-12, 1e-6, 1e-3, 0.05, 0.3, 0.7, 0.95].map(function (q) { return Math.pow(-Math.log(q), -1 / p.al); }); },
    ybreaks: function (x, p) { return [1e-12, 1e-6, 1e-3, 0.05, 0.3, 0.7, 0.95].map(function (q) { return Math.pow(-Math.log(q), -1 / p.al); }).concat([x]); },
    mom: function (p) {
      var a = p.al, m = p.m, mx = Math.exp(lgamma(1 - 1 / a)), m2 = Math.exp(lgamma(1 - 2 / a));
      var exy = Math.exp(2 * lgamma(1 - 1 / (m * a)) + lgamma(1 - 2 / a) - lgamma(1 - 2 / (m * a)));
      return { mx: mx, my: mx, vx: m2 - mx * mx, vy: m2 - mx * mx, cov: exy - mx * mx };
    },
    tau: function (p) { return 1 - 1 / p.m; },
    sample: function (p, R) { var q = A.byId('gumbel-copula').sample({ t: p.m }, R); return [Math.pow(-Math.log(q[0]), -1 / p.al), Math.pow(-Math.log(q[1]), -1 / p.al)]; },
    sampler: 'A Gumbel\u2013Hougaard copula pair \\((U, V)\\) with \\(\\theta = m\\); then \\(X = (-\\ln U)^{-1/\\alpha}\\), \\(Y = (-\\ln V)^{-1/\\alpha}\\).',
    tex: 'F(x,y)=\\exp\\left\\{-\\left(x^{-\\alpha m}+y^{-\\alpha m}\\right)^{1/m}\\right\\},\\quad x,y>0',
    support: '\\(x > 0,\\ y > 0\\)',
    about: 'Limits of maxima with heavy (Pareto-like) tails, such as the largest flood or the largest insurance claim of the year at two places.',
    facts: ['Each marginal is Fr\u00e9chet: \\(F(x) = e^{-x^{-\\alpha}}\\), \\(E(X) = \\Gamma(1 - 1/\\alpha)\\).', '\\(\\alpha\\ln X\\) and \\(\\alpha\\ln Y\\) have the bivariate extreme-value logistic law with Gumbel marginals.',
      '\\(E(XY) = \\frac{\\Gamma(1 - 1/(m\\alpha))^2\\,\\Gamma(1 - 2/\\alpha)}{\\Gamma(1 - 2/(m\\alpha))}\\), from a positive stable mixture.', 'Kendall\u2019s \\(\\tau = 1 - 1/m\\), whatever \\(\\alpha\\).'],
    notice: ['Lower \\(\\alpha\\) towards 3: the marginals stretch to the right and the summary\u2019s variances grow quickly.'],
    history: 'M. Fr\u00e9chet (1927) found the heavy-tailed limit law; the logistic dependence is Gumbel\u2019s (1960).',
    learn: ['joint', 'extreme', 'copula'] });

  add({ id: 'bev-neg-logistic', group: 'extreme', name: 'Bivariate extreme-value (negative logistic model)', kind: 'c',
    params: [P('t', 'θ (dependence)', 0.2, 5, 0.05, 1.5)],
    range: function () { return { x: [-2.5, 7], y: [-2.5, 7] }; },
    ybreaks: function (x, p) { var w = 1 / p.t, out = []; [0.1, 0.3, 1, 3].forEach(function (k) { out.push(x - k * w, x + k * w); }); return out; },   // strong dependence: a ridge along x = y
    pdf: function (x, y, p) {
      // F = e^{-V}, V = a + b - W, a = e^{-x}, b = e^{-y}, W = (e^{θx} + e^{θy})^{-1/θ}; f = F (V_x V_y - V_xy)
      var a = Math.exp(-x), b = Math.exp(-y), W = Math.exp(-lse(p.t * x, p.t * y) / p.t), rx = logisF(p.t * (x - y)), ry = 1 - rx;
      var V = a + b - W;
      if (!isFinite(V) || V > 745) return 0;
      return Math.exp(-V) * ((a - rx * W) * (b - ry * W) + (1 + p.t) * rx * ry * W);
    },
    mom: function (p) {
      var v = PI * PI / 6, c = -integrate1(function (t) { return Math.log(galA(t, p)) / (t * (1 - t)); }, 0, 1, [1e-4, 0.01, 0.1, 0.5, 0.9, 0.99, 0.9999], 8);
      return { mx: EULER, my: EULER, vx: v, vy: v, cov: c };
    },
    sample: function (p, R) { var q = A.byId('galambos').sample(p, R); return [-Math.log(-Math.log(q[0])), -Math.log(-Math.log(q[1]))]; },
    sampler: 'A Galambos copula pair \\((U, V)\\); then \\(X = -\\ln(-\\ln U)\\), \\(Y = -\\ln(-\\ln V)\\).',
    tex: 'F(x,y)=\\exp\\left\\{-e^{-x}-e^{-y}+\\left(e^{\\theta x}+e^{\\theta y}\\right)^{-1/\\theta}\\right\\}',
    support: 'the whole plane',
    about: 'The second classical model for pairs of maxima with Gumbel marginals; its copula is the Galambos copula.',
    facts: ['Each marginal is the Gumbel law: mean \\(\\gamma \\approx 0.5772\\), variance \\(\\pi^2/6\\).',
      '\\(\\text{Cov}(X, Y) = -\\int_0^1 \\frac{\\ln A(t)}{t(1-t)}\\,dt\\), with the Pickands function \\(A(t) = 1 - \\left[(1-t)^{-\\theta} + t^{-\\theta}\\right]^{-1/\\theta}\\) (a formula of Tiago de Oliveira).',
      'Upper tail dependence \\(2^{-1/\\theta}\\).'],
    notice: ['Compare with the logistic model at the same correlation: the two surfaces are hard to tell apart.'],
    history: 'J. Galambos (1975), Order statistics of samples from multivariate distributions.',
    learn: ['joint', 'extreme', 'copula'] });

  /* ---------------- Sampling distributions (new group) ---------------- */
  function samp(o) { o.group = 'sampling'; o.kind = 'c'; add(o); }
  samp({ id: 'uniform-order', name: 'Two order statistics of a uniform sample', params: [P('n', 'n (sample size)', 2, 30, 1, 5, 'int'), P('i', 'i (rank of X)', 1, 29, 1, 2, 'int'), P('j', 'j (rank of Y)', 2, 30, 1, 4, 'int')],
    check: function (p) { return (p.i < 1 || p.i >= p.j || p.j > p.n) ? 'The ranks must satisfy 1 ≤ i < j ≤ n.' : null; },
    range: function () { return { x: [0, 1], y: [0, 1] }; },
    pdf: function (x, y, p) {
      if (x <= 0 || y >= 1 || y <= x) return 0;
      var n = p.n, i = p.i, j = p.j;
      return Math.exp(lfact(n) - lfact(i - 1) - lfact(j - i - 1) - lfact(n - j) + (i - 1) * Math.log(x) + (j - i - 1) * Math.log(y - x) + (n - j) * Math.log(1 - y));
    },
    ybreaks: function (x) { return [x]; },
    mom: function (p) {
      var n1 = p.n + 1, d = n1 * n1 * (p.n + 2);
      return { mx: p.i / n1, my: p.j / n1, vx: p.i * (n1 - p.i) / d, vy: p.j * (n1 - p.j) / d, cov: p.i * (n1 - p.j) / d };
    },
    regYX: function (x, p) { return x + (1 - x) * (p.j - p.i) / (p.n - p.i + 1); }, regXY: function (y, p) { return y * p.i / p.j; },
    sample: function (p, R) { var u = []; for (var k = 0; k < p.n; k++) u.push(R.u()); u.sort(function (a, b) { return a - b; }); return [u[p.i - 1], u[p.j - 1]]; },
    sampler: 'Draw \\(n\\) uniform numbers, sort them, and keep the \\(i\\)-th and \\(j\\)-th smallest.',
    tex: 'f(x,y)=\\frac{n!}{(i-1)!\\,(j-i-1)!\\,(n-j)!}\\,x^{i-1}(y-x)^{j-i-1}(1-y)^{n-j},\\quad 0<x<y<1',
    support: '\\(0 < x < y < 1\\)',
    about: 'The \\(i\\)-th and \\(j\\)-th smallest of \\(n\\) values drawn uniformly from (0, 1). The factor \\(x^{i-1}\\) counts the values below \\(x\\), and so on.',
    facts: ['\\(E(U_{(i)}) = \\frac{i}{n+1}\\); \\(\\text{Cov}(U_{(i)}, U_{(j)}) = \\frac{i(n+1-j)}{(n+1)^2(n+2)}\\), always positive.', 'Each order statistic has a beta law: \\(U_{(i)} \\sim \\text{Beta}(i, n + 1 - i)\\).',
      'Given \\(U_{(j)} = y\\), the smaller values are an ordered uniform sample on (0, y), so \\(E(U_{(i)} \\mid y) = \\frac{iy}{j}\\).'],
    notice: ['Take \\(i = 1\\), \\(j = n\\): the sample minimum and maximum, pushed into the corners (0, 1).'],
    history: 'The joint density of two order statistics is a standard result; see David and Nagaraja, Order Statistics (2003).',
    learn: ['joint', 'order', 'betad'] });

  function harm(n, pw) { var s = 0; for (var k = 1; k <= n; k++) s += 1 / Math.pow(k, pw); return s; }
  samp({ id: 'exp-minmax', name: 'Minimum and maximum of an exponential sample', params: [P('n', 'n (sample size)', 2, 20, 1, 4, 'int'), P('l', 'λ (rate)', 0.2, 5, 0.1, 1)],
    // the minimum has mean 1/(nλ); its range is kept inside that of the maximum so that the window can see its tail
    range: function (p) { return { x: [0, 7 / (p.n * p.l)], y: [0, (harm(p.n, 1) + 4 * Math.sqrt(harm(p.n, 2))) / p.l] }; },
    pdf: function (x, y, p) {
      if (x <= 0 || y <= x) return 0;
      var l = p.l, n = p.n, d = Math.exp(-l * x) - Math.exp(-l * y);
      return n * (n - 1) * l * l * Math.exp(-l * x - l * y) * (n === 2 ? 1 : Math.pow(d, n - 2));
    },
    xbreaks: function (p) { return [0.5, 1, 2, 4, 8, 16].map(function (k) { return k / (p.n * p.l); }); },
    ybreaks: function (x, p) { return [0, 0.5, 1, 2, 4, 8, 16, 32].map(function (k) { return x + k / p.l; }); },
    mom: function (p) {
      var l2 = p.l * p.l;
      return { mx: 1 / (p.n * p.l), my: harm(p.n, 1) / p.l, vx: 1 / (p.n * p.n * l2), vy: harm(p.n, 2) / l2, cov: 1 / (p.n * p.n * l2) };
    },
    regYX: function (x, p) { return x + harm(p.n - 1, 1) / p.l; },
    sample: function (p, R) { var lo = Infinity, hi = 0; for (var k = 0; k < p.n; k++) { var e = R.exp() / p.l; if (e < lo) lo = e; if (e > hi) hi = e; } return [lo, hi]; },
    sampler: 'Draw \\(n\\) exponential values and keep the smallest and the largest.',
    tex: 'f(x,y)=n(n-1)\\lambda^2e^{-\\lambda x}e^{-\\lambda y}\\left(e^{-\\lambda x}-e^{-\\lambda y}\\right)^{n-2},\\quad 0<x<y',
    support: '\\(0 < x < y\\)',
    about: 'The first and last of \\(n\\) failures when \\(n\\) identical parts with exponential lifetimes are started together.',
    facts: ['The minimum is exponential with rate \\(n\\lambda\\).', 'By the lack of memory, the maximum is the minimum plus an independent part, so \\(\\text{Cov} = V(\\text{min}) = \\frac{1}{n^2\\lambda^2}\\).',
      '\\(E(\\text{max}) = \\frac{1}{\\lambda}\\left(1 + \\frac12 + \\dots + \\frac1n\\right)\\), and \\(E(\\text{max} \\mid \\text{min} = x) = x + \\frac{1}{\\lambda}\\left(1 + \\dots + \\frac{1}{n-1}\\right)\\).'],
    notice: ['Raise \\(n\\): the minimum hugs 0 while the maximum drifts slowly out, like \\(\\ln n\\).'],
    history: 'R\u00e9nyi (1953) used the exponential spacings to study order statistics.',
    learn: ['joint', 'order', 'expo'] });

  samp({ id: 'uniform-sum', name: 'A uniform value and its sum with a second uniform', params: [P('w', 'w (width of the second uniform)', 0.1, 3, 0.05, 1)],
    range: function (p) { return { x: [0, 1], y: [0, 1 + p.w] }; },
    pdf: function (x, y, p) { return (x <= 0 || x >= 1 || y <= x || y >= x + p.w) ? 0 : 1 / p.w; },
    xbreaks: function (p) { return [p.w, 1 - p.w].filter(function (t) { return t > 0 && t < 1; }); },
    ybreaks: function (x, p) { return [x, x + p.w]; },
    mom: function (p) { return { mx: 0.5, my: 0.5 + p.w / 2, vx: 1 / 12, vy: (1 + p.w * p.w) / 12, cov: 1 / 12 }; },
    regYX: function (x, p) { return x + p.w / 2; }, regXY: function (y, p) { return 0.5 * (Math.max(0, y - p.w) + Math.min(1, y)); },
    sample: function (p, R) { var x = R.u(); return [x, x + p.w * R.u()]; },
    sampler: '\\(X\\) uniform on (0, 1) and \\(V\\) uniform on (0, w), independent; \\(Y = X + V\\).',
    tex: 'f(x,y)=\\frac1w,\\quad 0<x<1,\\ x<y<x+w',
    support: 'the parallelogram \\(0 < x < 1,\\ x < y < x + w\\)',
    about: 'A flat density on a slanted strip: the simplest example of finding a joint law by a change of variables.',
    facts: ['\\(\\text{Cov}(X, Y) = V(X) = 1/12\\), so \\(\\text{Corr}(X, Y) = \\frac{1}{\\sqrt{1 + w^2}}\\).', 'The marginal of \\(Y\\) is a trapezium (a triangle when \\(w = 1\\)).',
      'The Jacobian of \\((x, v) \\mapsto (x, x + v)\\) is 1, so the density stays flat.'],
    notice: ['Make \\(w\\) small: the strip narrows towards the line \\(y = x\\) and the correlation tends to 1.'],
    history: 'A textbook example of transforming two variables.',
    learn: ['joint', 'transform', 'marginal'] });

  samp({ id: 'stick-break', name: 'Breaking a stick twice (a point and a point below it)', params: [P('a', 'a (X has density a xᵃ⁻¹)', 0.5, 5, 0.05, 1)],
    range: function () { return { x: [0, 1], y: [0, 1] }; },
    pdf: function (x, y, p) { return (y <= 0 || x >= 1 || y >= x) ? 0 : p.a * Math.pow(x, p.a - 2); },
    xbreaks: function () { return GEO; },
    ybreaks: function (x) { return [x]; },
    mom: function (p) {
      var a = p.a, m = a / (a + 1), m2 = a / (a + 2);
      return { mx: m, my: m / 2, vx: m2 - m * m, vy: m2 / 3 - m * m / 4, cov: m2 / 2 - m * m / 2 };
    },
    regYX: function (x) { return x / 2; },
    regXY: function (y, p) { var a = p.a; return Math.abs(a - 1) < 1e-12 ? (1 - y) / -Math.log(y) : ((1 - Math.pow(y, a)) / a) / ((1 - Math.pow(y, a - 1)) / (a - 1)); },
    sample: function (p, R) { var x = Math.pow(R.u(), 1 / p.a); return [x, x * R.u()]; },
    sampler: '\\(X = U_1^{1/a}\\) (so \\(P(X \\le x) = x^a\\)), then \\(Y = XU_2\\).',
    tex: 'f(x,y)=a\\,x^{a-2},\\quad 0<y<x<1',
    support: '\\(0 < y < x < 1\\)',
    about: 'Break a stick of length 1 at \\(X\\), then break the left piece at a uniform point \\(Y\\). With \\(a = 1\\) the first break is uniform too.',
    facts: ['Given \\(X = x\\), \\(Y\\) is uniform on (0, x), so \\(E(Y \\mid x) = x/2\\).', 'With \\(a = 1\\): \\(\\text{Cov}(X, Y) = 1/24\\), and \\(Y\\) has the density \\(-\\ln y\\) on (0, 1).',
      'The joint density \\(1/x\\) (for \\(a = 1\\)) grows without bound near the corner (0, 0), yet it integrates to 1.'],
    notice: ['The regression of \\(X\\) on \\(Y\\) is a curve, while that of \\(Y\\) on \\(X\\) is a straight line.'],
    history: 'A classical exercise on conditional densities; repeated breaking leads to the stick-breaking construction of the Dirichlet process (Sethuraman, 1994).',
    learn: ['joint', 'conditional', 'marginal'] });

  samp({ id: 'mean-variance', name: 'Sample mean and sample variance of a normal sample', params: [P('mu', 'μ (population mean)', -3, 3, 0.1, 0), P('sg', 'σ (population SD)', 0.3, 3, 0.05, 1), P('n', 'n (sample size)', 2, 40, 1, 8, 'int')],
    range: function (p) { var s = p.sg / Math.sqrt(p.n), v = p.sg * p.sg; return { x: [p.mu - 4 * s, p.mu + 4 * s], y: [0, v * (1 + 5 * Math.sqrt(2 / (p.n - 1)))] }; },
    pdf: function (x, y, p) {
      if (y <= 0) return 0;
      var s = p.sg / Math.sqrt(p.n), k = (p.n - 1) / 2, sc = p.sg * p.sg / (p.n - 1);   // S² = σ²W/(n−1), W ~ χ²(n−1) = Gamma(k, 2)
      return S.normPdf((x - p.mu) / s) / s * Math.exp((k - 1) * Math.log(y / (2 * sc)) - y / (2 * sc) - lgamma(k)) / (2 * sc);
    },
    mom: function (p) { var v = p.sg * p.sg; return { mx: p.mu, my: v, vx: v / p.n, vy: 2 * v * v / (p.n - 1), cov: 0 }; },
    regYX: function (x, p) { return p.sg * p.sg; }, regXY: function (y, p) { return p.mu; },
    sample: function (p, R) {
      var s = 0, q = 0, z = [];
      for (var k = 0; k < p.n; k++) { var v = p.mu + p.sg * R.norm(); z.push(v); s += v; }
      var m = s / p.n; for (k = 0; k < p.n; k++) q += (z[k] - m) * (z[k] - m);
      return [m, q / (p.n - 1)];
    },
    sampler: 'Each point is a real sample: \\(n\\) normal values are drawn and their mean \\(\\bar x\\) and variance \\(s^2 = \\frac{1}{n-1}\\sum(x_i - \\bar x)^2\\) are recorded.',
    tex: 'f(\\bar x,s^2)=\\frac{\\sqrt n}{\\sigma}\\phi\\!\\left(\\frac{\\sqrt n(\\bar x-\\mu)}{\\sigma}\\right)\\cdot\\frac{n-1}{\\sigma^2}\\,g_{n-1}\\!\\left(\\frac{(n-1)s^2}{\\sigma^2}\\right),\\quad g_{n-1}=\\chi^2_{n-1}\\text{ density}',
    support: '\\(-\\infty < \\bar x < \\infty,\\ s^2 > 0\\) (horizontal axis \\(\\bar x\\), vertical axis \\(s^2\\))',
    about: 'For a sample from a normal population, the sample mean and the sample variance are independent: the joint density is the product of a normal and a scaled chi-square.',
    facts: ['\\(\\bar X \\sim N(\\mu, \\sigma^2/n)\\) and \\((n-1)S^2/\\sigma^2 \\sim \\chi^2_{n-1}\\), independently.', 'Independence of \\(\\bar X\\) and \\(S^2\\) holds only for normal samples (a theorem of Geary, 1936).',
      '\\(V(S^2) = \\frac{2\\sigma^4}{n-1}\\).', 'This independence is what makes Student\u2019s \\(t = \\frac{\\sqrt n(\\bar X - \\mu)}{S}\\) have a \\(t\\) law.'],
    notice: ['Simulate a sample: the cloud of (mean, variance) points shows no tilt at all.'],
    history: 'R. A. Fisher (1925) gave the joint distribution; the independence was first noted by Helmert (1876).',
    learn: ['joint', 'meanvar', 'chisq', 'indep'] });

  function nmmProb(p) {        // the moments of the smallest and largest of n standard normal values
    return remember('nmm' + p.n, function () {
      var n = p.n, br = [-6, -4, -2, -1, 0, 1, 2, 4, 6];
      var fmax = function (y) { return n * S.normPdf(y) * Math.pow(S.normCdf(y), n - 1); };
      var m = integrate1(function (y) { return y * fmax(y); }, -12, 12, br, 8), m2 = integrate1(function (y) { return y * y * fmax(y); }, -12, 12, br, 8);
      var exy = integrate1(function (y) {
        var Fy = S.normCdf(y);
        return y * n * S.normPdf(y) * integrate1(function (x) { return x * (n - 1) * S.normPdf(x) * (n === 2 ? 1 : Math.pow(Fy - S.normCdf(x), n - 2)); }, -12, y, br, 6);
      }, -12, 12, br, 6);
      return { m: m, v: m2 - m * m, cov: exy + m * m };
    });
  }
  samp({ id: 'normal-minmax', name: 'Minimum and maximum of a normal sample', params: [P('n', 'n (sample size)', 2, 12, 1, 3, 'int')],
    range: function () { return { x: [-4, 3], y: [-3, 4] }; },
    pdf: function (x, y, p) {
      if (y <= x) return 0;
      var n = p.n;
      return n * (n - 1) * S.normPdf(x) * S.normPdf(y) * (n === 2 ? 1 : Math.pow(S.normCdf(y) - S.normCdf(x), n - 2));
    },
    ybreaks: function (x) { return [x]; },
    mom: function (p) { var q = nmmProb(p); return { mx: -q.m, my: q.m, vx: q.v, vy: q.v, cov: q.cov }; },
    sample: function (p, R) { var lo = Infinity, hi = -Infinity; for (var k = 0; k < p.n; k++) { var z = R.norm(); if (z < lo) lo = z; if (z > hi) hi = z; } return [lo, hi]; },
    sampler: 'Draw \\(n\\) standard normal values and keep the smallest and the largest.',
    tex: 'f(x,y)=n(n-1)\\,\\phi(x)\\,\\phi(y)\\left[\\Phi(y)-\\Phi(x)\\right]^{n-2},\\quad x<y',
    support: '\\(x < y\\)',
    about: 'The smallest and largest of \\(n\\) standard normal values. Their difference is the sample range, which quality-control charts use to estimate \\(\\sigma\\).',
    facts: ['For \\(n = 2\\): \\(E(\\text{max}) = 1/\\sqrt\\pi\\), \\(V(\\text{max}) = 1 - 1/\\pi\\) and \\(\\text{Cov}(\\text{min}, \\text{max}) = 1/\\pi\\).', 'By symmetry \\(E(\\text{min}) = -E(\\text{max})\\) and the two have the same variance.',
      'For larger \\(n\\) the moments need integrals; the atlas works them out numerically.'],
    notice: ['Raise \\(n\\): the probability moves away from the diagonal and the correlation of the extremes falls.'],
    history: 'Tippett (1925) tabulated the normal range; its use in control charts is due to Shewhart.',
    learn: ['joint', 'order'] });

  /* ---------------- Circular laws (new group): two angles ---------------- */
  /* If Y given X = x is von Mises with mean direction ψ and concentration κ, then on (−π, π]
     E(Y | x) = 2 Σ (−1)^(k+1) (I_k(κ)/I_0(κ)) sin(kψ)/k and E(Y² | x) = π²/3 + 4 Σ (−1)^k (I_k(κ)/I_0(κ)) cos(kψ)/k². */
  function vmMoments(psi, kap) {
    var i0 = besselI(0, kap), m = 0, m2 = PI * PI / 3, sgn = 1;
    for (var k = 1; k < 200; k++) {
      var r = kap === 0 ? 0 : besselI(k, kap) / i0;
      m += 2 * sgn * r * Math.sin(k * psi) / k; m2 -= 4 * sgn * r * Math.cos(k * psi) / (k * k);
      sgn = -sgn;
      if (r < 1e-17 && k > kap) break;
    }
    return [m, m2];
  }
  function wrapAngle(t) { t = (t + PI) % (2 * PI); if (t < 0) t += 2 * PI; return t - PI; }
  function vonMises(mu, kap, R) {       // Best and Fisher (1979)
    if (kap < 1e-6) return wrapAngle(2 * PI * R.u());
    var tau = 1 + Math.sqrt(1 + 4 * kap * kap), rho = (tau - Math.sqrt(2 * tau)) / (2 * kap), r = (1 + rho * rho) / (2 * rho), f;
    for (;;) {
      var z = Math.cos(PI * R.u()), u2 = R.u();
      f = (1 + r * z) / (r + z);
      var c = kap * (r - f);
      if (c * (2 - c) - u2 > 0 || Math.log(c / u2) + 1 - c >= 0) break;
    }
    return wrapAngle(mu + (R.u() < 0.5 ? -1 : 1) * Math.acos(Math.max(-1, Math.min(1, f))));
  }
  function circ(o) {
    var lmarg = function (x, p) { return o.lx(x, p) + Math.log(besselI(0, o.kap(x, p))); };    // ln of the marginal of X, up to a constant
    var key = function (p) { return o.id + JSON.stringify(p); };
    var C = function (p) { return remember('c' + key(p), function () { return 2 * PI * integrate1(function (x) { return Math.exp(lmarg(x, p)); }, -PI, PI, [-PI / 2, 0, PI / 2], 16); }); };
    o.group = 'circular'; o.kind = 'c';
    o.range = function () { return { x: [-PI, PI], y: [-PI, PI] }; };
    o.pdf = function (x, y, p) { return (Math.abs(x) > PI || Math.abs(y) > PI) ? 0 : Math.exp(o.lx(x, p) + o.ly(x, y, p)) / C(p); };
    o.regYX = function (x, p) { return vmMoments(o.psi(x, p), o.kap(x, p))[0]; };
    o.mom = function (p) {
      return remember('m' + key(p), function () {
        var c = C(p), I = function (g) { return 2 * PI * integrate1(function (x) { return g(x) * Math.exp(lmarg(x, p)); }, -PI, PI, [-PI / 2, 0, PI / 2], 16) / c; };
        var vx = I(function (x) { return x * x; }), vy = I(function (x) { return vmMoments(o.psi(x, p), o.kap(x, p))[1]; });
        return { mx: 0, my: 0, vx: vx, vy: vy, cov: I(function (x) { return x * vmMoments(o.psi(x, p), o.kap(x, p))[0]; }) };
      });
    };
    o.sample = function (p, R) {
      var pts = []; for (var i = 0; i <= 4000; i++) pts.push(-PI + 2 * PI * i / 4000);
      var T = invTable(key(p), function (x) { return Math.exp(lmarg(x, p)); }, pts), x = fromTable(T, R.u());
      return [x, vonMises(o.psi(x, p), o.kap(x, p), R)];
    };
    o.support = 'two angles, \\(-\\pi < x, y \\le \\pi\\) (a torus: the edges join up)';
    add(o);
  }
  circ({ id: 'vm-sine', name: 'Bivariate von Mises (sine model)', params: [P('k1', 'κ₁ (concentration of X)', 0, 8, 0.1, 2), P('k2', 'κ₂ (concentration of Y)', 0, 8, 0.1, 1.5), P('lam', 'λ (dependence)', -6, 6, 0.1, 2)],
    lx: function (x, p) { return p.k1 * Math.cos(x); },
    ly: function (x, y, p) { return p.k2 * Math.cos(y) + p.lam * Math.sin(x) * Math.sin(y); },
    kap: function (x, p) { var s = p.lam * Math.sin(x); return Math.sqrt(p.k2 * p.k2 + s * s); },
    psi: function (x, p) { return Math.atan2(p.lam * Math.sin(x), p.k2); },
    sampler: '\\(X\\) from its marginal \\(\\propto e^{\\kappa_1\\cos x}I_0\\!\\left(\\sqrt{\\kappa_2^2 + \\lambda^2\\sin^2x}\\right)\\) by inverting a table; then \\(Y \\mid x\\) is von Mises, drawn by the Best\u2013Fisher method.',
    tex: 'f(x,y)=\\frac{1}{C}\\exp\\left\\{\\kappa_1\\cos x+\\kappa_2\\cos y+\\lambda\\sin x\\sin y\\right\\}',
    about: 'Two angles that depend on each other, such as the two backbone angles of a protein or the wind direction at two times. Each conditional law is a von Mises law, the circular analogue of the normal.',
    facts: ['Given \\(X = x\\), \\(Y\\) is von Mises with concentration \\(\\sqrt{\\kappa_2^2 + \\lambda^2\\sin^2x}\\) and mean direction \\(\\arctan\\frac{\\lambda\\sin x}{\\kappa_2}\\).',
      'The constant is \\(C = 2\\pi\\int_{-\\pi}^{\\pi}e^{\\kappa_1\\cos x}I_0\\!\\left(\\sqrt{\\kappa_2^2 + \\lambda^2\\sin^2x}\\right)dx\\), with \\(I_0\\) the modified Bessel function.',
      '\\(\\lambda = 0\\) is independence. For large concentrations the law is nearly bivariate normal near (0, 0).', 'The atlas measures the angles from \\(-\\pi\\) to \\(\\pi\\); the means are 0 by symmetry.'],
    notice: ['Set \\(\\lambda^2 > \\kappa_1\\kappa_2\\): the single peak splits into two.'],
    history: 'Singh, Hnizdo and Demchuk (2002), for the dihedral angles of proteins.',
    learn: ['joint', 'vonmises', 'conditional'] });

  circ({ id: 'vm-cosine', name: 'Bivariate von Mises (cosine model)', params: [P('k1', 'κ₁ (concentration of X)', 0, 8, 0.1, 2), P('k2', 'κ₂ (concentration of Y)', 0, 8, 0.1, 2), P('k3', 'κ₃ (dependence; negative pulls Y towards X)', -4, 4, 0.1, -1)],
    lx: function (x, p) { return p.k1 * Math.cos(x); },
    ly: function (x, y, p) { return p.k2 * Math.cos(y) - p.k3 * Math.cos(x - y); },
    kap: function (x, p) { return Math.sqrt(Math.max(0, p.k2 * p.k2 + p.k3 * p.k3 - 2 * p.k2 * p.k3 * Math.cos(x))); },
    psi: function (x, p) { return -Math.atan2(p.k3 * Math.sin(x), p.k2 - p.k3 * Math.cos(x)); },
    sampler: '\\(X\\) from its marginal \\(\\propto e^{\\kappa_1\\cos x}I_0\\!\\left(\\sqrt{\\kappa_2^2 + \\kappa_3^2 - 2\\kappa_2\\kappa_3\\cos x}\\right)\\) by inverting a table; then \\(Y \\mid x\\) is von Mises (Best\u2013Fisher).',
    tex: 'f(x,y)=\\frac{1}{C}\\exp\\left\\{\\kappa_1\\cos x+\\kappa_2\\cos y-\\kappa_3\\cos(x-y)\\right\\}',
    about: 'Another bivariate von Mises law, with the dependence through the difference of the angles. Each conditional law is again von Mises.',
    facts: ['Given \\(X = x\\), \\(Y\\) is von Mises with concentration \\(\\sqrt{\\kappa_2^2 + \\kappa_3^2 - 2\\kappa_2\\kappa_3\\cos x}\\).', '\\(\\kappa_3 = 0\\) is independence; \\(\\kappa_3 < 0\\) makes the two angles tend to agree.',
      'With \\(\\kappa_1 = \\kappa_2 = 0\\) only the difference \\(X - Y\\) matters.'],
    notice: ['Make \\(\\kappa_3\\) large and negative: the probability gathers along the line \\(y = x\\), which wraps round at the edges.'],
    history: 'Mardia, Taylor and Subramaniam (2007).',
    learn: ['joint', 'vonmises', 'conditional'] });

  /* ---------------- More discrete laws (phase 3) ---------------- */
  function lch(n, k) { return lfact(n) - lfact(k) - lfact(n - k); }
  disc({ id: 'dice-sum', name: 'First die and the total of two dice', params: [P('k', 'k (faces on each die)', 2, 12, 1, 6, 'int')],
    range: function (p) { return { x: [1, p.k], y: [2, 2 * p.k] }; },
    pmf: function (i, j, p) { return (i >= 1 && i <= p.k && j - i >= 1 && j - i <= p.k) ? 1 / (p.k * p.k) : 0; },
    mom: function (p) { var v = (p.k * p.k - 1) / 12; return { mx: (p.k + 1) / 2, my: p.k + 1, vx: v, vy: 2 * v, cov: v }; },
    regYX: function (x, p) { return x + (p.k + 1) / 2; }, regXY: function (y, p) { return y / 2; },
    sample: function (p, R) { var a = 1 + Math.floor(p.k * R.u()), b = 1 + Math.floor(p.k * R.u()); return [a, a + b]; },
    sampler: 'Two fair dice are rolled; \\(X\\) is the first, \\(Y\\) the total.',
    tex: 'P(X=i,\\,Y=j)=\\frac{1}{k^2},\\quad 1\\le i\\le k,\\ 1\\le j-i\\le k',
    support: '\\(1 \\le x \\le k\\), \\(x + 1 \\le y \\le x + k\\)',
    about: 'A first example of dependence: the total of two dice depends on the first die, through its own value.',
    facts: ['\\(\\text{Cov}(X, Y) = V(X) = \\frac{k^2 - 1}{12}\\), so \\(\\text{Corr}(X, Y) = 1/\\sqrt2\\) for every \\(k\\).', 'The marginal of \\(Y\\) is triangular: for ordinary dice, 7 is the most likely total.',
      '\\(E(X \\mid Y = y) = y/2\\): given the total, either die is equally likely to be the larger.'],
    notice: ['The bars stand on a slanted band of equal heights.'],
    history: 'Totals of dice were among the first problems of probability (Cardano, Galileo).',
    learn: ['jointd', 'duniform', 'conditional'] });

  disc({ id: 'dice-minmax', name: 'Smaller and larger of two dice', params: [P('k', 'k (faces on each die)', 2, 12, 1, 6, 'int')],
    range: function (p) { return { x: [1, p.k], y: [1, p.k] }; },
    pmf: function (i, j, p) { return (i < 1 || j > p.k || j < i) ? 0 : (i === j ? 1 : 2) / (p.k * p.k); },
    mom: function (p) {
      var k = p.k, a = (k + 1) * (2 * k + 1) / (6 * k), b = (k + 1) * (4 * k - 1) / (6 * k);
      var a2 = (k + 1) * (k * k + k + 1) / (6 * k), b2 = (k + 1) * (3 * k * k + k - 1) / (6 * k);
      return { mx: a, my: b, vx: a2 - a * a, vy: b2 - b * b, cov: Math.pow((k + 1) / 2, 2) - a * b };
    },
    regYX: function (i, p) { return (p.k * (p.k + 1) - i * i) / (2 * p.k - 2 * i + 1); },
    sample: function (p, R) { var a = 1 + Math.floor(p.k * R.u()), b = 1 + Math.floor(p.k * R.u()); return [Math.min(a, b), Math.max(a, b)]; },
    sampler: 'Two fair dice are rolled; \\(X\\) is the smaller value and \\(Y\\) the larger.',
    tex: 'P(X=i,\\,Y=j)=\\begin{cases}1/k^2, & i=j\\\\ 2/k^2, & i<j\\end{cases}',
    support: '\\(1 \\le x \\le y \\le k\\)',
    about: 'The order statistics of two dice: the off-diagonal cells count twice, because the larger value can come from either die.',
    facts: ['\\(E(\\min) = \\frac{(k+1)(2k+1)}{6k}\\), \\(E(\\max) = \\frac{(k+1)(4k-1)}{6k}\\).', '\\(\\min \\times \\max = D_1D_2\\), so \\(E(\\min\\cdot\\max) = \\left(\\frac{k+1}{2}\\right)^2\\).',
      '\\(P(\\max \\le j) = (j/k)^2\\): the maximum favours large values.'],
    notice: ['The diagonal bars are half as tall as the others.'],
    history: 'A classical exercise; the continuous analogue is the uniform order statistics in the sampling group.',
    learn: ['jointd', 'order', 'duniform'] });

  disc({ id: 'neyman-pair', name: 'Poisson count and its Poisson offspring (Neyman type A pair)', params: [P('l', 'λ (mean number of clusters)', 0.2, 10, 0.1, 3), P('f', 'φ (mean offspring per cluster)', 0.1, 5, 0.1, 1.5)],
    range: function (p) { var vy = p.f * p.l * (1 + p.f), my = p.f * p.l; return { x: [0, Math.ceil(p.l + 4.5 * Math.sqrt(p.l) + 2)], y: [0, Math.ceil(my + 4.5 * Math.sqrt(vy) + 2)] }; },
    pmf: function (i, j, p) {
      if (i < 0 || j < 0) return 0;
      var m = p.f * i;
      if (m === 0) return j === 0 ? Math.exp(-p.l) : 0;
      return Math.exp(-p.l + i * Math.log(p.l) - lfact(i) - m + j * Math.log(m) - lfact(j));
    },
    mom: function (p) { var m = p.f * p.l; return { mx: p.l, my: m, vx: p.l, vy: m * (1 + p.f), cov: m }; },
    regYX: function (x, p) { return p.f * x; },
    sample: function (p, R) { var x = R.poisson(p.l); return [x, x > 0 ? R.poisson(p.f * x) : 0]; },
    sampler: '\\(X \\sim \\text{Poisson}(\\lambda)\\); given \\(X = x\\), \\(Y \\sim \\text{Poisson}(\\varphi x)\\).',
    tex: 'P(X=i,\\,Y=j)=e^{-\\lambda}\\frac{\\lambda^i}{i!}\\cdot e^{-\\varphi i}\\frac{(\\varphi i)^j}{j!}',
    support: 'whole numbers \\(x, y \\ge 0\\)',
    about: 'Clusters (say, egg masses) arrive as a Poisson count \\(X\\); each cluster produces a Poisson number of individuals, \\(Y\\) in all.',
    facts: ['\\(Y\\) has the Neyman type A law: \\(V(Y) = \\varphi\\lambda(1 + \\varphi)\\) exceeds its mean (over-dispersion).', '\\(\\text{Cov}(X, Y) = \\varphi\\lambda\\); \\(E(Y \\mid x) = \\varphi x\\).',
      'When \\(X = 0\\), \\(Y = 0\\) for certain, which piles extra probability on (0, 0).'],
    notice: ['Make \\(\\lambda\\) small: \\(Y\\) has far more zeros than a Poisson law with its mean.'],
    history: 'J. Neyman (1939), for the counts of larvae on plots in field trials.',
    learn: ['jointd', 'poisson', 'compound'] });

  disc({ id: 'success-times', name: 'Trials to the first and to the second success', params: [P('p', 'p (chance of success)', 0.05, 0.95, 0.01, 0.3)],
    range: function (p) { var q = 1 - p.p; return { x: [1, Math.ceil((1 + 4.5 * Math.sqrt(q)) / p.p + 1)], y: [2, Math.ceil((2 + 4.5 * Math.sqrt(2 * q)) / p.p + 2)] }; },
    pmf: function (i, j, p) { return (i < 1 || j <= i) ? 0 : p.p * p.p * Math.pow(1 - p.p, j - 2); },
    mom: function (p) { var q = 1 - p.p, v = q / (p.p * p.p); return { mx: 1 / p.p, my: 2 / p.p, vx: v, vy: 2 * v, cov: v }; },
    regYX: function (x, p) { return x + 1 / p.p; }, regXY: function (y) { return y / 2; },
    sample: function (p, R) { var g = function () { return 1 + Math.floor(Math.log(R.u()) / Math.log(1 - p.p)); }; var a = g(); return [a, a + g()]; },
    sampler: 'Two independent geometric waiting times \\(G_1, G_2\\) (on 1, 2, \u2026); \\(X = G_1\\), \\(Y = G_1 + G_2\\).',
    tex: 'P(X=i,\\,Y=j)=p^2q^{\\,j-2},\\quad 1\\le i<j,\\quad q=1-p',
    support: 'whole numbers \\(1 \\le x < y\\)',
    about: 'Repeated trials with success chance \\(p\\): \\(X\\) is the trial of the first success and \\(Y\\) the trial of the second.',
    facts: ['The probability does not depend on \\(i\\): given \\(Y = j\\), the first success is equally likely on any of the trials \\(1, \\dots, j - 1\\).',
      '\\(Y\\) is negative binomial (two successes); \\(Y - X\\) is geometric and independent of \\(X\\).', '\\(\\text{Corr}(X, Y) = 1/\\sqrt2\\).'],
    notice: ['Each column of bars is flat up to the diagonal: that is the uniform conditional law of \\(X\\) given \\(Y\\).'],
    history: 'Waiting-time problems of this kind go back to Montmort and de Moivre.',
    learn: ['jointd', 'geometric', 'negbin'] });

  disc({ id: 'zt-poisson2', name: 'Zero-truncated bivariate Poisson', params: BP3(),
    range: function (p) { return bpRange(p); },
    pmf: function (i, j, p) { return (i < 0 || j < 0 || (i === 0 && j === 0)) ? 0 : bpois(i, j, p.l1, p.l2, p.l12) / (1 - Math.exp(-(p.l1 + p.l2 + p.l12))); },
    mom: function (p) {
      var a = p.l1 + p.l12, b = p.l2 + p.l12, k = 1 / (1 - Math.exp(-(p.l1 + p.l2 + p.l12))), mx = a * k, my = b * k;
      return { mx: mx, my: my, vx: (a + a * a) * k - mx * mx, vy: (b + b * b) * k - my * my, cov: (p.l12 + a * b) * k - mx * my };
    },
    sample: function (p, R) { for (;;) { var c = R.poisson(p.l12), x = R.poisson(p.l1) + c, y = R.poisson(p.l2) + c; if (x || y) return [x, y]; } },
    sampler: 'Bivariate Poisson pairs \\((A + C, B + C)\\) are drawn until one is not (0, 0).',
    tex: 'P(X=i,\\,Y=j)=\\frac{p_{\\text{BP}}(i,j)}{1-e^{-(\\lambda_1+\\lambda_2+\\lambda_{12})}},\\quad (i,j)\\ne(0,0)',
    support: 'whole numbers \\(x, y \\ge 0\\), except (0, 0)',
    about: 'A bivariate Poisson law (Holgate) observed only when at least one event happened, as when only households with some illness are surveyed.',
    facts: ['\\(p_{\\text{BP}}\\) is the bivariate Poisson probability; the factor rescales it to sum to 1 without (0, 0).', 'Every raw moment is the Poisson one divided by \\(1 - e^{-\\lambda}\\), \\(\\lambda = \\lambda_1 + \\lambda_2 + \\lambda_{12}\\).',
      'Truncation can make the counts negatively correlated even when \\(\\lambda_{12} = 0\\).'],
    notice: ['Set \\(\\lambda_{12} = 0\\) with small \\(\\lambda\\)s: the covariance in the summary is negative.'],
    history: 'Truncated bivariate Poisson laws were studied by Hamdan (1972) and Patil, Patel and Kornes (1977).',
    learn: ['jointd', 'poisson', 'truncated'] });

  disc({ id: 'partial-successes', name: 'Successes in the first m trials and in all n trials', params: [P('n', 'n (all trials)', 2, 30, 1, 12, 'int'), P('m', 'm (first trials)', 1, 29, 1, 5, 'int'), P('p', 'p (chance of success)', 0.05, 0.95, 0.01, 0.4)],
    check: function (p) { return p.m >= p.n ? 'm must be smaller than n.' : null; },
    range: function (p) { return { x: [0, p.m], y: [0, p.n] }; },
    pmf: function (i, j, p) {
      var r = p.n - p.m, k = j - i;
      if (i < 0 || i > p.m || k < 0 || k > r) return 0;
      return Math.exp(lch(p.m, i) + lch(r, k) + j * Math.log(p.p) + (p.n - j) * Math.log1p(-p.p));
    },
    mom: function (p) { var q = 1 - p.p; return { mx: p.m * p.p, my: p.n * p.p, vx: p.m * p.p * q, vy: p.n * p.p * q, cov: p.m * p.p * q }; },
    regYX: function (x, p) { return x + (p.n - p.m) * p.p; }, regXY: function (y, p) { return y * p.m / p.n; },
    sample: function (p, R) { var x = R.binom(p.m, p.p); return [x, x + R.binom(p.n - p.m, p.p)]; },
    sampler: '\\(X \\sim \\text{Bin}(m, p)\\) and an independent \\(\\text{Bin}(n - m, p)\\) count; \\(Y\\) is their total.',
    tex: 'P(X=i,\\,Y=j)=\\binom{m}{i}\\binom{n-m}{j-i}p^{\\,j}q^{\\,n-j}',
    support: 'whole numbers \\(0 \\le x \\le m\\), \\(x \\le y \\le x + n - m\\)',
    about: 'A running count of successes, looked at twice: after \\(m\\) trials and after all \\(n\\).',
    facts: ['\\(\\text{Cov}(X, Y) = V(X) = mpq\\); \\(\\text{Corr}(X, Y) = \\sqrt{m/n}\\).', 'Given \\(Y = j\\), \\(X\\) is hypergeometric: \\(E(X \\mid j) = jm/n\\), whatever \\(p\\).',
      'The same structure gives the bivariate normal limit of a random walk at two times.'],
    notice: ['Change \\(p\\) and watch \\(E(X \\mid Y)\\): it does not move.'],
    history: 'A standard example in the theory of sums of independent variables.',
    learn: ['jointd', 'binomial', 'hyper'] });

  disc({ id: 'nb-thinning', name: 'Negative binomial with binomial thinning', params: [P('r', 'r (shape)', 0.5, 10, 0.1, 3), P('p', 'p (negative binomial p)', 0.1, 0.9, 0.01, 0.4), P('q', 'q (chance each event is kept)', 0.05, 0.95, 0.01, 0.5)],
    range: function (p) { var m = p.r * (1 - p.p) / p.p, v = m / p.p; return { x: [0, Math.ceil(m + 4.5 * Math.sqrt(v) + 2)], y: [0, Math.ceil(p.q * m + 4.5 * Math.sqrt(p.q * v) + 2)] }; },
    pmf: function (i, j, p) {
      if (i < 0 || j < 0 || j > i) return 0;
      return Math.exp(lgamma(p.r + i) - lgamma(p.r) - lfact(i) + p.r * Math.log(p.p) + i * Math.log1p(-p.p) + lch(i, j) + j * Math.log(p.q) + (i - j) * Math.log1p(-p.q));
    },
    mom: function (p) {
      var m = p.r * (1 - p.p) / p.p, v = m / p.p;
      return { mx: m, my: p.q * m, vx: v, vy: p.q * p.q * v + p.q * (1 - p.q) * m, cov: p.q * v };
    },
    regYX: function (x, p) { return p.q * x; },
    sample: function (p, R) { var x = R.poisson(R.gamma(p.r) * (1 - p.p) / p.p); return [x, R.binom(x, p.q)]; },
    sampler: '\\(X\\) negative binomial (a Poisson count with a gamma mean); \\(Y \\sim \\text{Bin}(X, q)\\).',
    tex: 'P(X=i,\\,Y=j)=\\frac{\\Gamma(r+i)}{\\Gamma(r)\\,i!}p^r(1-p)^i\\binom{i}{j}q^j(1-q)^{i-j},\\quad 0\\le j\\le i',
    support: 'whole numbers \\(0 \\le y \\le x\\)',
    about: 'Over-dispersed counts (say, insurance claims) of which each is reported or kept with chance \\(q\\).',
    facts: ['\\(Y\\) is again negative binomial, with the same \\(r\\) and \\(p\' = \\frac{p}{p + q(1-p)}\\).', '\\(\\text{Cov}(X, Y) = qV(X)\\); \\(E(Y \\mid x) = qx\\).',
      'The Poisson case of thinning is in the atlas too; there \\(Y\\) and \\(X - Y\\) are independent, here they are not.'],
    notice: ['Lower \\(r\\): the counts become more spread out, and the cloud of bars stretches along \\(y = qx\\).'],
    history: 'Thinning of point processes goes back to R\u00e9nyi (1956).',
    learn: ['jointd', 'negbin', 'binomial'] });

  disc({ id: 'beta-binomial2', name: 'Bivariate beta-binomial (two counts sharing a beta chance)', params: [P('n1', 'n₁ (trials for X)', 1, 30, 1, 8, 'int'), P('n2', 'n₂ (trials for Y)', 1, 30, 1, 10, 'int'), P('a', 'a (beta)', 0.2, 10, 0.1, 2), P('b', 'b (beta)', 0.2, 10, 0.1, 3)],
    range: function (p) { return { x: [0, p.n1], y: [0, p.n2] }; },
    pmf: function (i, j, p) {
      if (i < 0 || j < 0 || i > p.n1 || j > p.n2) return 0;
      var lb = function (x, y) { return lgamma(x) + lgamma(y) - lgamma(x + y); };
      return Math.exp(lch(p.n1, i) + lch(p.n2, j) + lb(p.a + i + j, p.b + p.n1 + p.n2 - i - j) - lb(p.a, p.b));
    },
    mom: function (p) {
      var s = p.a + p.b, m = p.a / s, v = p.a * p.b / (s * s * (s + 1));
      return { mx: p.n1 * m, my: p.n2 * m, vx: p.n1 * m * (1 - m) + p.n1 * (p.n1 - 1) * v, vy: p.n2 * m * (1 - m) + p.n2 * (p.n2 - 1) * v, cov: p.n1 * p.n2 * v };
    },
    regYX: function (x, p) { return p.n2 * (p.a + x) / (p.a + p.b + p.n1); }, regXY: function (y, p) { return p.n1 * (p.a + y) / (p.a + p.b + p.n2); },
    sample: function (p, R) { var g = R.gamma(p.a), P0 = g / (g + R.gamma(p.b)); return [R.binom(p.n1, P0), R.binom(p.n2, P0)]; },
    sampler: 'A chance \\(P \\sim \\text{Beta}(a, b)\\) (as a ratio of gammas); then \\(X \\sim \\text{Bin}(n_1, P)\\) and \\(Y \\sim \\text{Bin}(n_2, P)\\) independently given \\(P\\).',
    tex: 'P(X=i,\\,Y=j)=\\binom{n_1}{i}\\binom{n_2}{j}\\frac{B(a+i+j,\\ b+n_1+n_2-i-j)}{B(a,b)}',
    support: 'whole numbers \\(0 \\le x \\le n_1\\), \\(0 \\le y \\le n_2\\)',
    about: 'Two sets of trials with the same unknown success chance, which itself varies from case to case (from batch to batch, or patient to patient).',
    facts: ['Each count is beta-binomial; \\(\\text{Cov}(X, Y) = n_1n_2V(P)\\), always positive.', '\\(E(Y \\mid x) = n_2\\frac{a + x}{a + b + n_1}\\): the Bayes estimate of the chance, times \\(n_2\\).',
      'It is the predictive law of future successes in Bayesian inference for a binomial chance.'],
    notice: ['Make \\(a\\) and \\(b\\) large with \\(a/(a+b)\\) fixed: the shared chance varies less and \\(X, Y\\) become nearly independent binomials.'],
    history: 'Skellam (1948) introduced the beta-binomial law.',
    learn: ['jointd', 'binomial', 'bayes', 'compound'] });

  /* ---------------- More trivariate laws (phase 3) ---------------- */
  function cube01() { return { x: [0, 1], y: [0, 1], z: [0, 1] }; }
  function in01(u, v, w) { return u > 0 && v > 0 && w > 0 && u < 1 && v < 1 && w < 1; }
  function eqCov(m, d, c) { return { m: [m, m, m], S: [[d, c, c], [c, d, c], [c, c, d]] }; }
  tri({ id: 'tri-gumbel', name: 'Gumbel–Hougaard copula (trivariate)', kind: 'c3', bounded3: true, params: [P('t', 'θ', 1, 4, 0.1, 1.5)],
    range: cube01,
    pdf3: function (u, v, w, p) {
      if (!in01(u, v, w)) return 0;
      var t = p.t, a = 1 / t, x = [-Math.log(u), -Math.log(v), -Math.log(w)];
      var s = Math.pow(x[0], t) + Math.pow(x[1], t) + Math.pow(x[2], t), ls = Math.log(s);
      var g = a * a * a * Math.exp((3 * a - 3) * ls) - 3 * a * a * (a - 1) * Math.exp((2 * a - 3) * ls) + a * (a - 1) * (a - 2) * Math.exp((a - 3) * ls);
      var jac = t * t * t * Math.pow(x[0] * x[1] * x[2], t - 1) / (u * v * w);
      return Math.exp(-Math.pow(s, a)) * g * jac;
    },
    mom3: function (p) { var c = A.moments(A.byId('gumbel-copula'), { t: p.t }).cov; return eqCov(0.5, 1 / 12, c); },
    sample: function (p, R) {
      var V = stable(1 / p.t, R), f = function () { return Math.exp(-Math.pow(R.exp() / V, 1 / p.t)); };
      return [f(), f(), f()];
    },
    sampler: 'One positive stable frailty \\(V\\) (index \\(1/\\theta\\), drawn by Kanter\u2019s formula) shared by all three: \\(U_i = \\exp\\{-(E_i/V)^{1/\\theta}\\}\\) (Marshall and Olkin, 1988).',
    tex: 'C(u,v,w)=\\exp\\left\\{-\\left[(-\\ln u)^{\\theta}+(-\\ln v)^{\\theta}+(-\\ln w)^{\\theta}\\right]^{1/\\theta}\\right\\}',
    support: 'the unit cube; all three marginals are uniform',
    about: 'Three variables whose large values come together. The density is the third mixed derivative of \\(C\\), worked out in closed form.',
    facts: ['Every pair has the bivariate Gumbel\u2013Hougaard copula, with Kendall\u2019s \\(\\tau = 1 - 1/\\theta\\).', 'It is an extreme-value copula: the copula of three maxima in the limit.'],
    notice: ['The isosurfaces reach into the corner (1, 1, 1).'], history: 'Gumbel (1960); Hougaard (1986) for the frailty view.', learn: ['copula', 'joint'] });

  tri({ id: 'tri-lomax', name: 'Trivariate Lomax (Pareto II)', kind: 'c3', params: [P('a', 'a (tail index)', 3, 15, 0.1, 10), P('t1', 'θ₁ (scale)', 0.5, 3, 0.1, 1), P('t2', 'θ₂', 0.5, 3, 0.1, 1), P('t3', 'θ₃', 0.5, 3, 0.1, 1)],
    range: function (p) { var k = Math.pow(200, 1 / p.a) - 1; return { x: [0, k * p.t1], y: [0, k * p.t2], z: [0, k * p.t3] }; },
    pdf3: function (x, y, z, p) {
      if (x < 0 || y < 0 || z < 0) return 0;
      return p.a * (p.a + 1) * (p.a + 2) / (p.t1 * p.t2 * p.t3) * Math.pow(1 + x / p.t1 + y / p.t2 + z / p.t3, -p.a - 3);
    },
    mom3: function (p) {
      var a = p.a, t = [p.t1, p.t2, p.t3], d = (a - 1) * (a - 1) * (a - 2);
      return { m: t.map(function (v) { return v / (a - 1); }), S: t.map(function (u, i) { return t.map(function (v, j) { return u * v * (i === j ? a : 1) / d; }); }) };
    },
    sample: function (p, R) { var w = R.gamma(p.a); return [p.t1 * R.exp() / w, p.t2 * R.exp() / w, p.t3 * R.exp() / w]; },
    sampler: 'A gamma frailty \\(W \\sim \\text{Gamma}(a)\\): \\(X_i = \\theta_iE_i/W\\) with independent exponentials \\(E_i\\).',
    tex: 'P(X>x,\\,Y>y,\\,Z>z)=\\left(1+\\frac{x}{\\theta_1}+\\frac{y}{\\theta_2}+\\frac{z}{\\theta_3}\\right)^{-a}',
    support: '\\(x, y, z > 0\\)',
    about: 'Three lifetimes or claim sizes that share an unseen gamma frailty, which gives each a Pareto (Lomax) tail.',
    facts: ['Each pair is the bivariate Lomax law; every correlation is \\(1/a\\).', '\\(V(X_i) = \\frac{a\\theta_i^2}{(a-1)^2(a-2)}\\), \\(\\text{Cov}(X_i, X_j) = \\frac{\\theta_i\\theta_j}{(a-1)^2(a-2)}\\).'],
    notice: ['Lower \\(a\\): the isosurfaces stretch out along the three axes.'], history: 'Lindley and Singpurwalla (1986); Mardia (1962) for the Pareto type.', learn: ['pareto', 'mixture'] });

  tri({ id: 'tri-inv-dirichlet', name: 'Inverted Dirichlet (trivariate)', kind: 'c3',
    params: [P('a1', 'α₁', 1, 6, 0.1, 2), P('a2', 'α₂', 1, 6, 0.1, 2), P('a3', 'α₃', 1, 6, 0.1, 3), P('a0', 'α₀ (shared denominator)', 3, 20, 0.1, 12)],
    range: function (p) {
      var r = function (a) { var m = a / (p.a0 - 1), v = a * (a + p.a0 - 1) / (Math.pow(p.a0 - 1, 2) * (p.a0 - 2)); return [0, m + 4 * Math.sqrt(v)]; };
      return { x: r(p.a1), y: r(p.a2), z: r(p.a3) };
    },
    prep: function (p) { return { lc: lgamma(p.a0 + p.a1 + p.a2 + p.a3) - lgamma(p.a0) - lgamma(p.a1) - lgamma(p.a2) - lgamma(p.a3) }; },
    pdf3: function (x, y, z, p, c) {
      if (x <= 0 || y <= 0 || z <= 0) return 0;
      return Math.exp(c.lc + (p.a1 - 1) * Math.log(x) + (p.a2 - 1) * Math.log(y) + (p.a3 - 1) * Math.log(z) - (p.a0 + p.a1 + p.a2 + p.a3) * Math.log(1 + x + y + z));
    },
    mom3: function (p) {
      var a = [p.a1, p.a2, p.a3], b = p.a0, d = (b - 1) * (b - 1) * (b - 2);
      return { m: a.map(function (v) { return v / (b - 1); }), S: a.map(function (u, i) { return a.map(function (v, j) { return i === j ? u * (u + b - 1) / d : u * v / d; }); }) };
    },
    sample: function (p, R) { var g = R.gamma(p.a0); return [R.gamma(p.a1) / g, R.gamma(p.a2) / g, R.gamma(p.a3) / g]; },
    sampler: 'Four independent gamma variables; \\(X_i = G_i/G_0\\).',
    tex: 'f(x,y,z)=\\frac{\\Gamma(\\alpha_0+\\alpha_1+\\alpha_2+\\alpha_3)}{\\Gamma(\\alpha_0)\\Gamma(\\alpha_1)\\Gamma(\\alpha_2)\\Gamma(\\alpha_3)}\\,\\frac{x^{\\alpha_1-1}y^{\\alpha_2-1}z^{\\alpha_3-1}}{(1+x+y+z)^{\\alpha_0+\\alpha_1+\\alpha_2+\\alpha_3}}',
    support: '\\(x, y, z > 0\\)',
    about: 'Three ratios with a common denominator. Each marginal is a beta law of the second kind.',
    facts: ['\\(E(X_i) = \\frac{\\alpha_i}{\\alpha_0 - 1}\\); all covariances \\(\\frac{\\alpha_i\\alpha_j}{(\\alpha_0-1)^2(\\alpha_0-2)}\\) are positive.', 'The bivariate inverted Dirichlet law in the atlas is a pair from this one.'],
    notice: ['Raise \\(\\alpha_0\\): the common denominator steadies and the correlations fade.'], history: 'Tiao and Guttman (1965).', learn: ['beta2', 'dirichlet'] });

  tri({ id: 'tri-dirichlet-multinomial', name: 'Dirichlet-multinomial (four categories)', kind: 'd3',
    params: [P('n', 'n (trials)', 1, 20, 1, 8, 'int'), P('a1', 'α₁', 0.2, 8, 0.1, 2), P('a2', 'α₂', 0.2, 8, 0.1, 1.5), P('a3', 'α₃', 0.2, 8, 0.1, 1), P('a4', 'α₄ (fourth category)', 0.2, 8, 0.1, 2.5)],
    range: function (p) { return { x: [0, p.n], y: [0, p.n], z: [0, p.n] }; },
    pmf3: function (i, j, k, p) {
      var l = p.n - i - j - k;
      if (i < 0 || j < 0 || k < 0 || l < 0) return 0;
      var A0 = p.a1 + p.a2 + p.a3 + p.a4, a = [p.a1, p.a2, p.a3, p.a4], x = [i, j, k, l], s = lfact(p.n) + lgamma(A0) - lgamma(p.n + A0);
      for (var q = 0; q < 4; q++) s += lgamma(x[q] + a[q]) - lgamma(a[q]) - lfact(x[q]);
      return Math.exp(s);
    },
    mom3: function (p) {
      var a = [p.a1, p.a2, p.a3], A0 = a[0] + a[1] + a[2] + p.a4, f = p.n * (p.n + A0) / (1 + A0);
      return { m: a.map(function (v) { return p.n * v / A0; }), S: a.map(function (u, i) { return a.map(function (v, j) { return f * ((i === j ? u / A0 : 0) - u * v / (A0 * A0)); }); }) };
    },
    sample: function (p, R) {
      var g = [R.gamma(p.a1), R.gamma(p.a2), R.gamma(p.a3), R.gamma(p.a4)], t = g[0] + g[1] + g[2] + g[3], left = p.n, rest = 1, out = [];
      for (var q = 0; q < 3; q++) { var pr = g[q] / t / rest, c = R.binom(left, Math.min(1, pr)); out.push(c); left -= c; rest -= g[q] / t; }
      return out;
    },
    sampler: 'Category chances \\((P_1, \\dots, P_4)\\) from a Dirichlet law (four gammas, normalised); then a multinomial count, drawn as a chain of binomials.',
    tex: 'P(x,y,z)=\\frac{n!}{x!\\,y!\\,z!\\,w!}\\,\\frac{\\Gamma(A)}{\\Gamma(n+A)}\\prod_{i=1}^{4}\\frac{\\Gamma(x_i+\\alpha_i)}{\\Gamma(\\alpha_i)},\\quad w=n-x-y-z,\\ A=\\textstyle\\sum\\alpha_i',
    support: 'whole numbers \\(x, y, z \\ge 0\\) with \\(x + y + z \\le n\\)',
    about: 'A multinomial count whose category chances are themselves uncertain (Dirichlet). The counts spread more than multinomial ones.',
    facts: ['Every variance and covariance is the multinomial one times \\(\\frac{n + A}{1 + A}\\).', 'As all \\(\\alpha_i \\to \\infty\\) with fixed proportions it tends to the multinomial law.'],
    notice: ['Lower all four \\(\\alpha\\)s: the probability moves to the corners of the simplex.'], history: 'Mosimann (1962), for pollen counts.', learn: ['multinomial', 'dirichlet', 'compound'] });

  tri({ id: 'tri-binomial-chain', name: 'Binomial thinned twice (a chain of three counts)', kind: 'd3',
    params: [P('n', 'n (trials)', 1, 30, 1, 12, 'int'), P('p', 'p (X-success)', 0.05, 0.95, 0.01, 0.7), P('q', 'q (kept for Y)', 0.05, 0.95, 0.01, 0.6), P('r', 'r (kept again for Z)', 0.05, 0.95, 0.01, 0.5)],
    range: function (p) { return { x: [0, p.n], y: [0, p.n], z: [0, p.n] }; },
    pmf3: function (i, j, k, p) {
      if (k < 0 || j < k || i < j || i > p.n) return 0;
      var b = function (m, s, c) { return lch(m, s) + s * Math.log(c) + (m - s) * Math.log1p(-c); };
      return Math.exp(b(p.n, i, p.p) + b(i, j, p.q) + b(j, k, p.r));
    },
    mom3: function (p) {
      var a = p.n * p.p, b = a * p.q, c = b * p.r, vx = a * (1 - p.p), vy = b * (1 - p.p * p.q), vz = c * (1 - p.p * p.q * p.r);
      return { m: [a, b, c], S: [[vx, p.q * vx, p.q * p.r * vx], [p.q * vx, vy, p.r * vy], [p.q * p.r * vx, p.r * vy, vz]] };
    },
    sample: function (p, R) { var x = R.binom(p.n, p.p), y = R.binom(x, p.q); return [x, y, R.binom(y, p.r)]; },
    sampler: '\\(X \\sim \\text{Bin}(n, p)\\), \\(Y \\sim \\text{Bin}(X, q)\\), \\(Z \\sim \\text{Bin}(Y, r)\\).',
    tex: 'P(x,y,z)=\\binom{n}{x}p^x(1-p)^{n-x}\\binom{x}{y}q^y(1-q)^{x-y}\\binom{y}{z}r^z(1-r)^{y-z}',
    support: 'whole numbers \\(0 \\le z \\le y \\le x \\le n\\)',
    about: 'A funnel: of \\(n\\) applicants \\(X\\) pass a first test, \\(Y\\) of those pass a second and \\(Z\\) of those a third.',
    facts: ['Each count is binomial: \\(Z \\sim \\text{Bin}(n, pqr)\\).', 'It is a Markov chain: given \\(Y\\), \\(Z\\) does not depend on \\(X\\), so the partial correlation of \\(X\\) and \\(Z\\) given \\(Y\\) is 0.',
      '\\(\\text{Cov}(X, Z) = qr\\,V(X)\\).'],
    notice: ['The bars sit inside the wedge \\(z \\le y \\le x\\).'], history: 'Binomial thinning is a standard model for sequential screening.', learn: ['binomial', 'partial'] });

  tri({ id: 'tri-poisson-chain', name: 'Poisson thinned twice (a chain of three counts)', kind: 'd3',
    params: [P('l', 'λ (mean of X)', 0.2, 12, 0.1, 5), P('q', 'q (kept for Y)', 0.05, 0.95, 0.01, 0.6), P('r', 'r (kept again for Z)', 0.05, 0.95, 0.01, 0.5)],
    range: function (p) { return { x: [0, Math.ceil(p.l + 4.5 * Math.sqrt(p.l) + 2)], y: [0, Math.ceil(p.l * p.q + 4.5 * Math.sqrt(p.l * p.q) + 2)], z: [0, Math.ceil(p.l * p.q * p.r + 4.5 * Math.sqrt(p.l * p.q * p.r) + 2)] }; },
    pmf3: function (i, j, k, p) {
      if (k < 0 || j < k || i < j) return 0;
      var b = function (m, s, c) { return lch(m, s) + s * Math.log(c) + (m - s) * Math.log1p(-c); };
      return Math.exp(-p.l + i * Math.log(p.l) - lfact(i) + b(i, j, p.q) + b(j, k, p.r));
    },
    mom3: function (p) {
      var a = p.l, b = a * p.q, c = b * p.r;
      return { m: [a, b, c], S: [[a, b, c], [b, b, c], [c, c, c]] };
    },
    sample: function (p, R) { var x = R.poisson(p.l), y = R.binom(x, p.q); return [x, y, R.binom(y, p.r)]; },
    sampler: '\\(X \\sim \\text{Poisson}(\\lambda)\\), \\(Y \\sim \\text{Bin}(X, q)\\), \\(Z \\sim \\text{Bin}(Y, r)\\).',
    tex: 'P(x,y,z)=e^{-\\lambda}\\frac{\\lambda^x}{x!}\\binom{x}{y}q^y(1-q)^{x-y}\\binom{y}{z}r^z(1-r)^{y-z}',
    support: 'whole numbers \\(0 \\le z \\le y \\le x\\)',
    about: 'Events arrive as a Poisson count; each is noticed with chance \\(q\\), and each noticed one is reported with chance \\(r\\).',
    facts: ['Each count is Poisson: \\(Y \\sim \\text{Poisson}(\\lambda q)\\), \\(Z \\sim \\text{Poisson}(\\lambda qr)\\).', 'Every covariance equals the mean of the smaller count: \\(\\text{Cov}(X, Z) = \\lambda qr\\).',
      '\\(X - Y\\), \\(Y - Z\\) and \\(Z\\) are independent Poisson counts.'],
    notice: ['Compare with the binomial chain: here the counts have no upper limit.'], history: 'Poisson thinning: R\u00e9nyi (1956).', learn: ['poisson', 'binomial'] });

  tri({ id: 'tri-uniform-order', name: 'Three order statistics of a uniform sample', kind: 'c3', bounded3: true,
    params: [P('n', 'n (sample size)', 3, 20, 1, 5, 'int'), P('i', 'i (rank of X)', 1, 18, 1, 1, 'int'), P('j', 'j (rank of Y)', 2, 19, 1, 3, 'int'), P('k', 'k (rank of Z)', 3, 20, 1, 5, 'int')],
    check: function (p) { return (p.i < 1 || p.i >= p.j || p.j >= p.k || p.k > p.n) ? 'The ranks must satisfy 1 ≤ i < j < k ≤ n.' : null; },
    range: cube01,
    prep: function (p) { return { lc: lfact(p.n) - lfact(p.i - 1) - lfact(p.j - p.i - 1) - lfact(p.k - p.j - 1) - lfact(p.n - p.k) }; },
    pdf3: function (x, y, z, p, c) {
      if (!(x > 0 && y > x && z > y && z < 1)) return 0;
      return Math.exp(c.lc + (p.i - 1) * Math.log(x) + (p.j - p.i - 1) * Math.log(y - x) + (p.k - p.j - 1) * Math.log(z - y) + (p.n - p.k) * Math.log(1 - z));
    },
    mom3: function (p) {
      var r = [p.i, p.j, p.k], n1 = p.n + 1, d = n1 * n1 * (p.n + 2);
      return { m: r.map(function (v) { return v / n1; }), S: r.map(function (a) { return r.map(function (b) { var lo = Math.min(a, b), hi = Math.max(a, b); return lo * (n1 - hi) / d; }); }) };
    },
    sample: function (p, R) { var u = []; for (var q = 0; q < p.n; q++) u.push(R.u()); u.sort(function (a, b) { return a - b; }); return [u[p.i - 1], u[p.j - 1], u[p.k - 1]]; },
    sampler: 'Draw \\(n\\) uniform numbers, sort them, and keep the \\(i\\)-th, \\(j\\)-th and \\(k\\)-th smallest.',
    tex: 'f(x,y,z)=\\frac{n!\\;x^{i-1}(y-x)^{j-i-1}(z-y)^{k-j-1}(1-z)^{n-k}}{(i-1)!\\,(j-i-1)!\\,(k-j-1)!\\,(n-k)!},\\quad 0<x<y<z<1',
    support: '\\(0 < x < y < z < 1\\)',
    about: 'Three order statistics of a uniform sample; with \\(n = 3\\) and ranks 1, 2, 3 the density is the constant 6 on a corner of the cube.',
    facts: ['\\(\\text{Cov}(U_{(a)}, U_{(b)}) = \\frac{a(n+1-b)}{(n+1)^2(n+2)}\\) for \\(a \\le b\\).', 'Given the middle one, the other two are independent (the order statistics form a Markov chain).'],
    notice: ['Take \\(n = 3\\), ranks 1, 2, 3: the isosurface is the edge of a wedge, because the density is flat.'], history: 'See David and Nagaraja, Order Statistics (2003).', learn: ['order', 'joint'] });

  tri({ id: 'tri-logistic', name: 'Gumbel multivariate logistic (trivariate)', kind: 'c3',
    params: [P('s1', 's₁ (scale)', 0.3, 2, 0.1, 1), P('s2', 's₂ (scale)', 0.3, 2, 0.1, 1), P('s3', 's₃ (scale)', 0.3, 2, 0.1, 1)],
    range: function (p) { return { x: [-4.5 * p.s1, 4.5 * p.s1], y: [-4.5 * p.s2, 4.5 * p.s2], z: [-4.5 * p.s3, 4.5 * p.s3] }; },
    pdf3: function (x, y, z, p) {
      var a = Math.exp(-x / p.s1), b = Math.exp(-y / p.s2), c = Math.exp(-z / p.s3), D = 1 + a + b + c;
      return 6 * a * b * c / (D * D * D * D) / (p.s1 * p.s2 * p.s3);
    },
    mom3: function (p) {
      var s = [p.s1, p.s2, p.s3], v = PI * PI / 3;
      return { m: [0, 0, 0], S: s.map(function (u, i) { return s.map(function (w, j) { return u * w * (i === j ? v : v / 2); }); }) };
    },
    sample: function (p, R) { var w = Math.log(R.exp()); return [p.s1 * (w - Math.log(R.exp())), p.s2 * (w - Math.log(R.exp())), p.s3 * (w - Math.log(R.exp()))]; },
    sampler: 'A shared exponential \\(W\\): \\(X_i = s_i(\\ln W - \\ln E_i)\\), because \\(E\\,e^{-Wt} = 1/(1+t)\\).',
    tex: 'F(x,y,z)=\\frac{1}{1+e^{-x/s_1}+e^{-y/s_2}+e^{-z/s_3}}',
    support: 'all of three-dimensional space',
    about: 'The three-variable form of Gumbel\u2019s bivariate logistic law. Every pair has correlation exactly 1/2.',
    facts: ['Each marginal is logistic with variance \\(\\pi^2s_i^2/3\\).', 'Every pair is Gumbel\u2019s bivariate logistic law, so all correlations are 1/2, whatever the scales.',
      'The density is \\(\\frac{6e^{-x-y-z}}{(1+e^{-x}+e^{-y}+e^{-z})^4}\\) for unit scales.'],
    notice: ['The isosurfaces are rounded triangles pointing towards the negative octant.'], history: 'E. J. Gumbel (1961).', learn: ['joint', 'mvn'] });

  tri({ id: 'tri-skew-normal', name: 'Trivariate skew-normal (Azzalini)', kind: 'c3',
    params: [P('r12', 'ρ₁₂ (of Ω)', -0.9, 0.9, 0.05, 0.5), P('r13', 'ρ₁₃', -0.9, 0.9, 0.05, 0.3), P('r23', 'ρ₂₃', -0.9, 0.9, 0.05, 0.2),
      P('a1', 'α₁ (skewness)', -6, 6, 0.25, 3), P('a2', 'α₂', -6, 6, 0.25, -1), P('a3', 'α₃', -6, 6, 0.25, 2)], check: CORR3,
    range: function () { return { x: [-3.5, 3.5], y: [-3.5, 3.5], z: [-3.5, 3.5] }; },
    prep: function (p) {
      var O = [[1, p.r12, p.r13], [p.r12, 1, p.r23], [p.r13, p.r23, 1]], a = [p.a1, p.a2, p.a3];
      var Oa = O.map(function (row) { return row[0] * a[0] + row[1] * a[1] + row[2] * a[2]; }), q = Math.sqrt(1 + a[0] * Oa[0] + a[1] * Oa[1] + a[2] * Oa[2]);
      var d = Oa.map(function (v) { return v / q; }), M = O.map(function (row, i) { return row.map(function (v, j) { return v - d[i] * d[j]; }); });
      return { O: O, Oi: S.invertMatrix(O), det: det3(O), d: d, L: chol3(M) };
    },
    pdf3: function (x, y, z, p, c) { return 2 * Math.exp(-0.5 * quad3(x, y, z, c.Oi)) / (Math.pow(2 * PI, 1.5) * Math.sqrt(c.det)) * S.normCdf(p.a1 * x + p.a2 * y + p.a3 * z); },
    mom3: function (p, c) {
      var k = Math.sqrt(2 / PI), d = c.d;
      return { m: d.map(function (v) { return k * v; }), S: c.O.map(function (row, i) { return row.map(function (v, j) { return v - (2 / PI) * d[i] * d[j]; }); }) };
    },
    sample: function (p, R, c) {
      var u0 = Math.abs(R.norm()), z = [R.norm(), R.norm(), R.norm()], L = c.L;
      var w = [L[0][0] * z[0], L[1][0] * z[0] + L[1][1] * z[1], L[2][0] * z[0] + L[2][1] * z[1] + L[2][2] * z[2]];
      return [c.d[0] * u0 + w[0], c.d[1] * u0 + w[1], c.d[2] * u0 + w[2]];
    },
    sampler: '\\(\\mathbf X = \\boldsymbol\\delta|U_0| + \\mathbf W\\), with \\(U_0 \\sim N(0, 1)\\) and \\(\\mathbf W \\sim N_3(\\mathbf 0, \\Omega - \\boldsymbol\\delta\\boldsymbol\\delta^\\top)\\) independent, \\(\\boldsymbol\\delta = \\frac{\\Omega\\boldsymbol\\alpha}{\\sqrt{1 + \\boldsymbol\\alpha^\\top\\Omega\\boldsymbol\\alpha}}\\).',
    tex: 'f(\\mathbf x)=2\\,\\phi_3(\\mathbf x;\\Omega)\\,\\Phi(\\boldsymbol\\alpha^\\top\\mathbf x)',
    support: 'all of three-dimensional space',
    about: 'A normal density tilted by a normal distribution function: one direction, \\(\\boldsymbol\\alpha\\), is favoured, and the ellipsoids become egg-shaped.',
    facts: ['\\(E(\\mathbf X) = \\sqrt{2/\\pi}\\,\\boldsymbol\\delta\\), \\(V(\\mathbf X) = \\Omega - \\frac{2}{\\pi}\\boldsymbol\\delta\\boldsymbol\\delta^\\top\\).', '\\(\\boldsymbol\\alpha = \\mathbf 0\\) is the trivariate normal; every pair is bivariate skew-normal.'],
    notice: ['Set all three \\(\\alpha\\)s to 0, then raise one: the isosurfaces bulge in that direction.'], history: 'Azzalini and Dalla Valle (1996).', learn: ['mvn', 'joint'] });

  function diceOrd(k) {
    return remember('dice3' + k, function () {
      var m = [0, 0, 0], M = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], w = 1 / (k * k * k);
      for (var a = 1; a <= k; a++) for (var b = 1; b <= k; b++) for (var c = 1; c <= k; c++) {
        var v = [a, b, c].sort(function (s, t) { return s - t; });
        for (var i = 0; i < 3; i++) { m[i] += w * v[i]; for (var j = 0; j < 3; j++) M[i][j] += w * v[i] * v[j]; }
      }
      return { m: m, S: M.map(function (row, i) { return row.map(function (v, j) { return v - m[i] * m[j]; }); }) };
    });
  }
  tri({ id: 'tri-dice-order', name: 'Smallest, middle and largest of three dice', kind: 'd3', params: [P('k', 'k (faces on each die)', 2, 12, 1, 6, 'int')],
    range: function (p) { return { x: [1, p.k], y: [1, p.k], z: [1, p.k] }; },
    pmf3: function (i, j, l, p) {
      if (i < 1 || l > p.k || j < i || l < j) return 0;
      return (i === l ? 1 : (i === j || j === l) ? 3 : 6) / (p.k * p.k * p.k);
    },
    mom3: function (p) { return diceOrd(p.k); },
    sample: function (p, R) { var v = [0, 0, 0].map(function () { return 1 + Math.floor(p.k * R.u()); }).sort(function (s, t) { return s - t; }); return v; },
    sampler: 'Roll three dice and sort the values.',
    tex: 'P(x,y,z)=\\frac{c}{k^3},\\quad c=\\begin{cases}6,&x<y<z\\\\3,&\\text{two of them equal}\\\\1,&x=y=z\\end{cases}',
    support: 'whole numbers \\(1 \\le x \\le y \\le z \\le k\\)',
    about: 'The order statistics of three dice. A cell with three different values can arise in 3! = 6 orders, a cell with a repeated value in 3.',
    facts: ['The moments in the summary come from listing all \\(k^3\\) outcomes.', '\\(E(\\text{middle}) = \\frac{k+1}{2}\\) by symmetry.'],
    notice: ['The diagonal cells stand lower than their neighbours.'], history: 'Counting the orders of dice goes back to Galileo\u2019s note on three dice (about 1620).', learn: ['order', 'jointd'] });

  /* Families, in the order the page lists them */
  A.GROUPS = [
    ['elliptical', 'Normal and elliptical', 'Elliptical contours: the normal and its heavier-tailed relatives.'],
    ['skewed', 'Skewed and transformed', 'Normal laws made skewed or positive by a factor or a transformation.'],
    ['lifetime', 'Exponential lifetimes', 'Two lifetimes with different ways of depending on each other.'],
    ['gamma', 'Gamma and chi-square', 'Totals, sums of squares and shared components.'],
    ['bounded', 'Pareto, beta and bounded supports', 'Heavy tails, proportions and laws on bounded regions.'],
    ['extreme', 'Extreme values', 'Limit laws for pairs of maxima, with Gumbel marginals.'],
    ['logistic', 'Logistic', 'Logistic marginals.'],
    ['built', 'Built from conditionals or marginals', 'Laws defined by what their conditional distributions are, or by joining chosen marginals.'],
    ['sampling', 'Sampling distributions', 'Pairs of statistics from one sample: order statistics, sums, the sample mean and variance.'],
    ['circular', 'Angles (circular data)', 'Two angles at once, on a torus: von Mises laws.'],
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
    if (typeof xbExtra === 'function') xbExtra = xbExtra(W);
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
    var br = axisBreaks(lo, hi, d.heavy).concat(along === 'y' && d.ybreaks ? d.ybreaks(at, p) : (along === 'x' && d.xbreaks ? d.xbreaks(p) : []));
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
      // where the strip below the line meets the edge of the window, the inner integral has a kink: break there too
      return { test: function (x, y) { return x + y <= t; }, yint: function (x) { return [-Infinity, t - x]; },
        xbreaks: function (W) { return [t / 2, t - W.y[0]]; }, diagBreaks: [t / 2] };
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
