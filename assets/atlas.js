/* The distribution atlas page (3d-statistics/atlas.html).
   The mathematics is in assets/atlas-lib.js (checked by tools/check_atlas.js);
   this file draws the page: the list, one distribution at a time, and the extras. */
(function () {
  'use strict';
  const A = window.Atlas;
  const PI = Math.PI;
  const $ = (id) => document.getElementById(id);
  const C = '../statistics/';

  /* Where each idea is taught. Every link is checked by tools/check_atlas_page.js. */
  const LEARN = {
    joint: [C + 'theory-of-probability/unit3.html#3-joint-probability-density-function-jpdf', 'Joint density functions'],
    jointd: [C + 'theory-of-probability/unit3.html#2-joint-probability-mass-function-jpmf', 'Joint probability mass functions'],
    marginal: [C + 'theory-of-probability/unit3.html#4-marginal-distributions', 'Marginal distributions'],
    conditional: [C + 'theory-of-probability/unit3.html#5-conditional-distributions', 'Conditional distributions'],
    condexp: [C + 'probability-theory/unit2.html#2-conditional-expectation-and-conditional-variance', 'Conditional expectation and variance'],
    indep: [C + 'theory-of-probability/unit3.html#6-independence-of-random-variables', 'Independence of random variables'],
    transform: [C + 'theory-of-probability/unit3.html#8-transformation-of-two-random-variables-jacobian-method', 'Transformation of two variables'],
    bvn: [C + 'theoretical-continuous-distributions/unit4.html#13-bivariate-normal-distribution', 'Bivariate normal distribution'],
    mvn: [C + 'multivariate-analysis/unit1.html#3-the-multivariate-normal-distribution', 'Multivariate normal distribution'],
    tdist: [C + 'distribution-theory/unit3.html#3-students-t-distribution', "Student's t distribution"],
    cauchy: [C + 'theoretical-continuous-distributions/unit4.html#11-cauchy-distribution', 'Cauchy distribution'],
    lognormal: [C + 'theoretical-continuous-distributions/unit4.html#12-lognormal-distribution', 'Lognormal distribution'],
    mixture: [C + 'distribution-theory/unit2.html#3-mixture-distributions', 'Mixture distributions'],
    expo: [C + 'theoretical-continuous-distributions/unit2.html#1-definition-pdf', 'Exponential distribution'],
    gammad: [C + 'theoretical-continuous-distributions/unit3.html#2-gamma-distribution', 'Gamma distribution'],
    chisq: [C + 'distribution-theory/unit3.html#1-the-chi-square-distribution', 'Chi-square distribution'],
    pareto: [C + 'distribution-theory/unit1.html#4-the-pareto-distribution', 'Pareto distribution'],
    dirichlet: [C + 'theoretical-continuous-distributions/unit3.html#3-beta-distribution-of-first-kind', 'Beta distribution of the first kind'],
    betad: [C + 'theoretical-continuous-distributions/unit3.html#3-beta-distribution-of-first-kind', 'Beta distribution of the first kind'],
    beta2: [C + 'theoretical-continuous-distributions/unit3.html#4-beta-distribution-of-second-kind', 'Beta distribution of the second kind'],
    order: [C + 'distribution-theory/unit4.html#2-order-statistics', 'Order statistics'],
    bayes: [C + 'estimation-theory/unit4.html#2-bayes-estimation', 'Bayes estimation'],
    multinomial: [C + 'theoretical-discrete-distributions/unit1.html#4-multinomial-distribution', 'Multinomial distribution'],
    bernoulli: [C + 'theoretical-discrete-distributions/unit1.html#2-bernoulli-distribution', 'Bernoulli distribution'],
    binomial: [C + 'theoretical-discrete-distributions/unit1.html#3-binomial-distribution', 'Binomial distribution'],
    poisson: [C + 'theoretical-discrete-distributions/unit2.html#1-definition-pmf', 'Poisson distribution'],
    negbin: [C + 'theoretical-discrete-distributions/unit3.html#1-definition-pmf', 'Negative binomial distribution'],
    geometric: [C + 'theoretical-discrete-distributions/unit4.html#1-definition-pmf', 'Geometric distribution'],
    hyper: [C + 'theoretical-discrete-distributions/unit5.html#1-definition-pmf', 'Hypergeometric distribution'],
    duniform: [C + 'theoretical-discrete-distributions/unit1.html#1-discrete-uniform-distribution', 'Discrete uniform distribution'],
    partial: [C + 'statistical-methods/unit3.html#5-partial-correlation-coefficient', 'Partial correlation'],
    pearson: [C + 'statistical-methods/unit2.html#4-karl-pearsons-coefficient-of-correlation', 'Correlation coefficient'],
    spearman: [C + 'statistical-methods/unit2.html#5-spearmans-rank-correlation-coefficient', "Spearman's rank correlation"],
    kendall: [C + 'statistical-methods/unit2.html#53-kendalls-rank-correlation-coefficient', "Kendall's \u03c4"],
    copula: [C + 'theory-of-probability/unit3.html#copulas-joining-two-marginals', 'Copulas'],
    simulate: [C + 'theory-of-probability/unit3.html#drawing-random-values-on-a-computer', 'Drawing random values on a computer'],
    cholesky: [C + 'multivariate-analysis/unit1.html#generating-a-multivariate-normal-sample', 'Generating a multivariate normal sample'],
    mle: [C + 'multivariate-analysis/unit1.html#5-random-sampling-from-a-multivariate-normal', 'Estimating the mean vector and dispersion matrix'],
    mardia: [C + 'multivariate-analysis/unit1.html#6-checking-multivariate-normality-mardias-tests', "Mardia's tests of multivariate normality"],
    weibull: [C + 'theoretical-continuous-distributions/unit2.html#7-weibull-distribution', 'Weibull distribution'],
    laplace: [C + 'theoretical-continuous-distributions/unit2.html#8-laplace-double-exponential-distribution', 'Laplace (double exponential) distribution'],
    compound: [C + 'distribution-theory/unit2.html#6-compound-distributions', 'Compound distributions'],
    extreme: [C + 'distribution-theory/unit4.html#the-gumbel-extreme-value-limit', 'The Gumbel (extreme-value) limit'],
    truncated: [C + 'distribution-theory/unit2.html#2-truncated-distributions', 'Truncated distributions'],
    fdist: [C + 'distribution-theory/unit3.html#4-the-f-distribution', 'The F distribution'],
    meanvar: [C + 'distribution-theory/unit3.html#2-the-distribution-of-the-sample-mean-and-variance', 'The distribution of the sample mean and variance'],
    vonmises: [C + 'theoretical-continuous-distributions/unit4.html#angles-as-data-the-von-mises-distribution', 'Angles as data: the von Mises distribution'],
    logisticd: null
  };
  const learnLink = (k) => (LEARN[k] ? '<a href="' + LEARN[k][0] + '">' + LEARN[k][1] + '</a>' : '');
  function learnLine(keys) {
    const seen = {}, links = [];
    keys.forEach((k) => { const l = learnLink(k); if (l && !seen[l]) { seen[l] = 1; links.push(l); } });
    return links.length ? '<p class="at-learn">Learn this: ' + links.join(' &middot; ') + '</p>' : '';
  }

  /* ---------- small helpers ---------- */
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  function fmt(v, k) {
    if (v === null || v === undefined || !isFinite(v)) return '\u2014';
    k = k === undefined ? 4 : k;
    const a = Math.abs(v);
    if (a !== 0 && (a < 1e-4 || a >= 1e7)) return v.toExponential(3).replace('e', ' \u00d7 10^');
    return (+v.toFixed(k)).toString().replace('-', '\u2212');
  }
  function typeset(node) {
    if (window.MathJax && MathJax.typesetPromise) MathJax.typesetPromise([node]).catch(() => {});
  }
  function css(name) { return getComputedStyle(document.documentElement).getPropertyValue(name).trim(); }
  function colours() {
    return { ink: css('--at-ink'), soft: css('--at-soft'), line: css('--at-line'), card: css('--at-card'),
      accent: css('--at-accent'), curve: css('--at-curve'), curve2: css('--at-curve2'), region: css('--at-region'),
      point: css('--at-point'), grid: css('--at-grid') };
  }
  const hasPlotly = () => typeof window.Plotly !== 'undefined';
  const CFG = { responsive: true, displaylogo: false, modeBarButtonsToRemove: ['sendDataToCloud', 'select2d', 'lasso2d'],
    toImageButtonOptions: { format: 'png', scale: 2 } };
  function baseLayout(c, extra) {
    return Object.assign({ paper_bgcolor: c.card, plot_bgcolor: c.card, font: { color: c.ink, size: 12 },
      margin: { l: 50, r: 16, t: 30, b: 44 }, showlegend: false }, extra || {});
  }
  function axis(c, title, extra) {
    return Object.assign({ title: { text: title }, gridcolor: c.grid, zerolinecolor: c.line, linecolor: c.line, color: c.ink }, extra || {});
  }
  function plot(id, traces, layout) {
    const node = $(id);
    if (!node) return;
    if (!hasPlotly()) {
      node.innerHTML = '<p class="at-note">The figures need the Plotly library, which did not load. The numbers below are still worked out.</p>';
      return;
    }
    // A 3-D scene whose traces change type (surface, isosurface, bars) can be left half-updated by
    // Plotly.react while it is picking under the mouse: start such a figure afresh instead.
    const kinds = traces.map((t) => t.type).join(',');
    if (node.dataset.kinds && node.dataset.kinds !== kinds && node.data) Plotly.purge(node);
    node.dataset.kinds = kinds;
    Plotly.react(node, traces, layout, CFG);
  }
  function seq(lo, hi, n) { const out = []; for (let i = 0; i < n; i++) out.push(lo + (hi - lo) * i / (n - 1)); return out; }

  /* ---------- state ---------- */
  const S = { d: null, p: null, err: null, sim: null, region: null, condAt: null, condAlong: 'y', sliceAt: null, opacity: 0.35 };
  const LIST = A.list;
  const KIND = { c: 'Continuous', d: 'Discrete', c3: 'Trivariate', d3: 'Trivariate' };
  const groupName = (g) => (A.GROUPS.find((x) => x[0] === g) || [g, g])[1];
  const tri = (d) => d.kind === 'c3' || d.kind === 'd3';

  /* ================================================================== */
  /* Home view: search, filter, cards                                    */
  /* ================================================================== */
  function firstSentence(t) {
    const m = String(t || '').match(/^.*?[.!?](\s|$)/);
    return m ? m[0].trim() : t;
  }
  function renderHome() {
    const q = ($('at-search').value || '').trim().toLowerCase();
    const kind = $('at-kind').value, group = $('at-group').value;
    let shown = 0;
    const html = A.GROUPS.map((g) => {
      if (group && group !== g[0]) return '';
      const items = LIST.filter((d) => d.group === g[0]).filter((d) => {
        if (kind === 'c' && d.kind !== 'c') return false;
        if (kind === 'd' && d.kind !== 'd') return false;
        if (kind === '3' && !tri(d)) return false;
        if (kind === 'cop' && !d.copula) return false;
        if (!q) return true;
        const text = (d.name + ' ' + d.about + ' ' + groupName(d.group) + ' ' + (d.facts || []).join(' ')).toLowerCase();
        return q.split(/\s+/).every((w) => text.indexOf(w) >= 0);
      });
      shown += items.length;
      if (!items.length) return '';
      return '<section class="at-group"><h3 id="family-' + g[0] + '">' + esc(g[1]) + '</h3><p>' + esc(g[2]) + '</p><div class="at-cards">' +
        items.map((d) => '<article class="at-card"><h4>' + esc(d.name) + '</h4>' +
          '<p><span class="at-tag">' + KIND[d.kind] + (d.copula ? ' \u00b7 copula' : '') + '</span></p>' +
          '<p>' + firstSentence(d.about) + '</p>' +
          '<a class="at-open" href="#d-' + d.id + '">Open<span class="visually-hidden"> ' + esc(d.name) + '</span> &rarr;</a></article>').join('') +
        '</div></section>';
    }).join('');
    $('at-cards').innerHTML = html || '<p>No distribution matches. Try fewer words.</p>';
    $('at-count').textContent = shown + ' of ' + LIST.length + ' distributions shown.';
    typeset($('at-cards'));
  }

  /* ================================================================== */
  /* Distribution view                                                    */
  /* ================================================================== */
  function openDist(id) {
    const d = A.byId(id);
    if (!d) { location.hash = ''; return; }
    S.d = d; S.p = A.defaults(d); S.sim = null; S.region = null; S.condAt = null; S.sliceAt = null; S.condAlong = 'y';
    $('at-home').hidden = true; $('at-dist').hidden = false;
    const i = LIST.indexOf(d);
    $('at-prev').dataset.id = LIST[(i - 1 + LIST.length) % LIST.length].id;
    $('at-next').dataset.id = LIST[(i + 1) % LIST.length].id;
    $('at-prev').textContent = '\u2039 ' + LIST[(i - 1 + LIST.length) % LIST.length].name;
    $('at-next').textContent = LIST[(i + 1) % LIST.length].name + ' \u203a';
    $('at-name').textContent = d.name;
    document.title = d.name + ' \u2014 Distribution Atlas \u2014 StatsTricks360';
    $('at-family').innerHTML = groupName(d.group) + ' \u00b7 ' + KIND[d.kind] + (d.copula ? ' \u00b7 copula' : '') +
      ' \u00b7 number ' + (i + 1) + ' of ' + LIST.length;
    $('at-about').innerHTML = d.about;
    buildParams();
    buildText();
    $('at-cond-panel').hidden = tri(d);
    $('at-prob-panel').hidden = tri(d);
    $('at-slice-panel').hidden = !tri(d);
    $('at-sim-out').innerHTML = '';
    $('at-prob-out').innerHTML = '';
    setupRegionInputs();
    update();
    typeset($('at-dist'));
    window.scrollTo(0, 0);
    $('at-name').focus({ preventScroll: true });
  }

  function buildParams() {
    const d = S.d;
    $('at-param-list').innerHTML = d.params.map((q) => {
      const id = 'at-p-' + q.k;
      return '<div class="at-param"><label for="' + id + '-n">' + esc(q.label) + '</label><div class="at-row">' +
        '<input type="range" id="' + id + '-r" min="' + q.min + '" max="' + q.max + '" step="' + q.step + '" value="' + q.def + '" aria-label="' + esc(q.label) + ' slider">' +
        '<input type="number" id="' + id + '-n" min="' + q.min + '" max="' + q.max + '" step="' + q.step + '" value="' + q.def + '" inputmode="decimal">' +
        '</div><span class="at-limits">from ' + q.min + ' to ' + q.max + (q.int ? ', whole numbers' : '') + '</span></div>';
    }).join('');
    d.params.forEach((q) => {
      const r = $('at-p-' + q.k + '-r'), n = $('at-p-' + q.k + '-n');
      r.addEventListener('input', () => { n.value = r.value; S.p[q.k] = +r.value; schedule(); });
      n.addEventListener('change', () => {
        const v = parseFloat(n.value);
        S.p[q.k] = v;
        if (isFinite(v) && v >= q.min && v <= q.max) r.value = v;
        schedule();
      });
    });
  }
  function resetParams() {
    S.p = A.defaults(S.d);
    S.d.params.forEach((q) => { $('at-p-' + q.k + '-r').value = q.def; $('at-p-' + q.k + '-n').value = q.def; });
    S.sim = null; $('at-sim-out').innerHTML = '';
    update();
  }

  let pending = 0;
  function schedule() {
    if (pending) return;
    pending = requestAnimationFrame(() => { pending = 0; S.sim = null; $('at-sim-out').innerHTML = ''; update(); });
  }

  function buildText() {
    const d = S.d;
    $('at-formula').innerHTML = '\\[' + d.tex + '\\]<p class="at-small">Support: ' + d.support + '</p>';
    $('at-facts').innerHTML = (d.facts || []).map((f) => '<li>' + f + '</li>').join('');
    $('at-notice').innerHTML = (d.notice || []).map((f) => '<li>' + f + '</li>').join('');
    $('at-history').innerHTML = d.history || '';
    const keys = (d.learn || []).map((k) => (k === 'joint' && (d.kind === 'd' || d.kind === 'd3') ? 'jointd' : k));
    const extra = d.copula ? ['copula', 'kendall', 'spearman'] : ['marginal', 'conditional'];
    $('at-learn').innerHTML = learnLine(keys.concat(extra));
    $('at-sampler').innerHTML = d.sample
      ? '<strong>How the points are drawn:</strong> ' + (d.sampler || 'an exact method for this law.')
      : '<strong>How the points are drawn:</strong> this law has no short exact recipe here, so the points are drawn from the density on a fine 300 \u00d7 300 grid (each cell chosen with its probability, then a uniform point inside it). This is very close to, but not exactly, the true law.';
    $('at-sim-learn').innerHTML = learnLine(['simulate'].concat(['normal', 'student-t', 'tri-normal', 'tri-t', 'lognormal', 'mixture', 'cauchy', 't-copula', 'gaussian-copula'].indexOf(d.id) >= 0 ? ['cholesky'] : []));
  }

  /* ---------- the whole view, after any change ---------- */
  function update() {
    const d = S.d, p = S.p;
    S.err = A.checkParams(d, p);
    $('at-param-error').hidden = !S.err;
    $('at-param-error').textContent = S.err ? S.err + ' The figures show the last valid values.' : '';
    if (S.err) return;
    if (tri(d)) { drawTri(); summaryTri(); return; }
    drawSurface();
    drawMap();
    drawMarginals();
    summary();
    condUpdate();
  }

  /* ---------- 3-D surface or bars ---------- */
  function drawSurface() {
    const d = S.d, p = S.p, c = colours();
    const g = A.grid(d, p, d.kind === 'd' ? 0 : 56);
    let traces;
    if (d.kind === 'd') {
      traces = [bars3d(g, c)];
    } else {
      const zmax = Math.max.apply(null, g.z.map((r) => Math.max.apply(null, r)));
      traces = [{ type: 'surface', x: g.x, y: g.y, z: g.z, colorscale: 'Viridis', showscale: false,
        cmin: 0, cmax: zmax, contours: { z: { show: isFlat(g.z) === null, usecolormap: true, project: { z: true } } },
        hovertemplate: 'x %{x:.3f}<br>y %{y:.3f}<br>f %{z:.4f}<extra></extra>' }];
    }
    if (S.sim) {
      traces.push({ type: 'scatter3d', mode: 'markers', x: S.sim.pts.map((q) => q[0]), y: S.sim.pts.map((q) => q[1]),
        z: S.sim.pts.map(() => 0), marker: { size: 2, color: c.point }, hoverinfo: 'skip' });
    }
    plot('at-surface', traces, baseLayout(c, { margin: { l: 0, r: 0, t: 10, b: 0 },
      scene: { xaxis: axis(c, 'x'), yaxis: axis(c, 'y'), zaxis: axis(c, d.kind === 'd' ? 'P(x, y)' : 'f(x, y)'),
        camera: { eye: { x: 1.55, y: -1.55, z: 1.0 } }, bgcolor: c.card } }));
    $('at-surface-cap').textContent = d.kind === 'd'
      ? 'Each bar is P(X = x, Y = y). Drag to turn it; the camera button saves a picture.'
      : 'The surface z = f(x, y), with its contour map on the floor. Drag to turn it; the camera button saves a picture.' +
        (d.singular ? ' The line x = y also carries probability ' + fmt(d.singular(p).mass) + ', which a surface cannot show.' : '');
  }
  function bars3d(g, c) {
    let zmax = 0;
    g.z.forEach((r) => r.forEach((v) => { if (v > zmax) zmax = v; }));
    const X = [], Y = [], Z = [], I = [], J = [], K = [], V = [];
    const w = 0.38;
    for (let j = 0; j < g.y.length; j++) for (let i = 0; i < g.x.length; i++) {
      const v = g.z[j][i];
      if (!(v > zmax * 1e-4)) continue;
      const x = g.x[i], y = g.y[j], b = X.length;
      [[-w, -w, 0], [w, -w, 0], [w, w, 0], [-w, w, 0], [-w, -w, v], [w, -w, v], [w, w, v], [-w, w, v]].forEach((q) => {
        X.push(x + q[0]); Y.push(y + q[1]); Z.push(q[2]); V.push(v);
      });
      [[0, 1, 2], [0, 2, 3], [4, 5, 6], [4, 6, 7], [0, 1, 5], [0, 5, 4], [1, 2, 6], [1, 6, 5], [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7]]
        .forEach((t) => { I.push(b + t[0]); J.push(b + t[1]); K.push(b + t[2]); });
    }
    return { type: 'mesh3d', x: X, y: Y, z: Z, i: I, j: J, k: K, intensity: V, colorscale: 'Viridis', cmin: 0, cmax: zmax,
      showscale: false, flatshading: true, hovertemplate: 'x %{x:.0f}<br>y %{y:.0f}<br>P %{z:.5f}<extra></extra>' };
  }

  /* ---------- contour map with regression curves, region and points ---------- */
  /* Plotly cannot choose contour levels for a flat surface (the independence copula): give it levels. */
  function isFlat(z) {
    let lo = Infinity, hi = -Infinity;
    z.forEach((r) => r.forEach((v) => { if (isFinite(v)) { if (v < lo) lo = v; if (v > hi) hi = v; } }));
    return !(hi - lo > 1e-9 * Math.max(Math.abs(hi), 1e-300)) ? (isFinite(hi) ? hi : 0) : null;
  }
  function contourLevels(tr) {
    const f = isFlat(tr.z);
    if (f !== null) { tr.autocontour = false; tr.contours.start = f - 0.5; tr.contours.end = f + 0.5; tr.contours.size = 0.25; tr.zmin = f - 1; tr.zmax = f + 1; delete tr.ncontours; }
    return tr;
  }
  function regressionCurve(along) {
    const d = S.d, p = S.p, r = d.range(p);
    const lo = along === 'y' ? r.x[0] : r.y[0], hi = along === 'y' ? r.x[1] : r.y[1];
    const closed = along === 'y' ? d.regYX : d.regXY;
    const ts = d.kind === 'd' ? seq(lo, hi, hi - lo + 1).map(Math.round) : seq(lo + (hi - lo) * 0.01, hi - (hi - lo) * 0.01, closed ? 41 : 25);
    const out = [];
    ts.forEach((t) => {
      let m = NaN;
      if (closed) m = closed(t, p);
      else { const cd = A.conditional(d, p, along, t, 2); if (cd && cd.marg > 1e-9) m = cd.mean; }
      if (isFinite(m)) out.push(along === 'y' ? [t, m] : [m, t]);
    });
    return out;
  }
  function drawMap() {
    const d = S.d, p = S.p, c = colours(), r = d.range(p);
    const traces = [];
    if (d.kind === 'd') {
      const g = A.grid(d, p);
      const xs = [], ys = [], vs = [];
      g.y.forEach((y, j) => g.x.forEach((x, i) => { if (g.z[j][i] > 1e-6) { xs.push(x); ys.push(y); vs.push(g.z[j][i]); } }));
      const vmax = Math.max.apply(null, vs);
      traces.push({ type: 'scatter', mode: 'markers', x: xs, y: ys, marker: { size: vs.map((v) => 4 + 16 * Math.sqrt(v / vmax)), color: vs, colorscale: 'Viridis' },
        hovertemplate: 'x %{x}<br>y %{y}<extra></extra>' });
    } else {
      const g = A.grid(d, p, 90);
      traces.push(contourLevels({ type: 'contour', x: g.x, y: g.y, z: g.z, colorscale: 'Viridis', showscale: false, ncontours: 14,
        contours: { coloring: 'heatmap' }, line: { width: 0.5 }, hovertemplate: 'x %{x:.3f}<br>y %{y:.3f}<br>f %{z:.4f}<extra></extra>' }));
    }
    if ($('at-show-reg').checked) {
      const ry = regressionCurve('y'), rx = regressionCurve('x');
      traces.push({ type: 'scatter', mode: 'lines', x: ry.map((q) => q[0]), y: ry.map((q) => q[1]), line: { color: c.curve, width: 2.5 }, name: 'E(Y | X = x)', hoverinfo: 'name' });
      traces.push({ type: 'scatter', mode: 'lines', x: rx.map((q) => q[0]), y: rx.map((q) => q[1]), line: { color: c.curve2, width: 2.5, dash: 'dash' }, name: 'E(X | Y = y)', hoverinfo: 'name' });
    }
    if (S.condAt !== null) {
      const v = S.condAt;
      traces.push(S.condAlong === 'y'
        ? { type: 'scatter', mode: 'lines', x: [v, v], y: r.y, line: { color: c.ink, width: 1.5, dash: 'dot' }, hoverinfo: 'skip' }
        : { type: 'scatter', mode: 'lines', x: r.x, y: [v, v], line: { color: c.ink, width: 1.5, dash: 'dot' }, hoverinfo: 'skip' });
    }
    if (S.region) {
      const poly = regionPolygon(S.region, r);
      if (poly) traces.push({ type: 'scatter', mode: 'lines', x: poly.x, y: poly.y, fill: 'toself', fillcolor: c.region, line: { color: c.accent, width: 1.5 }, hoverinfo: 'skip' });
    }
    if (S.sim) {
      const pts = S.sim.pts.slice(0, 3000);
      traces.push({ type: 'scatter', mode: 'markers', x: pts.map((q) => q[0]), y: pts.map((q) => q[1]),
        marker: { size: 3, color: c.point, opacity: 0.6 }, hoverinfo: 'skip' });
    }
    const pad = d.kind === 'd' ? 0.6 : 0;
    plot('at-map', traces, baseLayout(c, { margin: { l: 50, r: 12, t: 12, b: 44 },
      xaxis: axis(c, 'x', { range: [r.x[0] - pad, r.x[1] + pad] }), yaxis: axis(c, 'y', { range: [r.y[0] - pad, r.y[1] + pad] }) }));
    const bits = ['Seen from above: darker is lower, brighter is higher.'];
    if ($('at-show-reg').checked) bits.push('Solid red: the regression curve E(Y | X = x); dashed green: E(X | Y = y)' +
      (d.regYX ? '' : ' (worked out numerically from the conditional densities)') + '.');
    if (S.region) bits.push('Shaded: the region of the probability calculator.');
    if (S.sim) bits.push('Dots: the simulated sample.');
    $('at-map-cap').textContent = bits.join(' ');
  }

  /* ---------- marginals ---------- */
  function drawMarginals() {
    const d = S.d, p = S.p, c = colours(), r = d.range(p);
    const mk = (axisName, lo, hi) => {
      if (d.kind === 'd') { const ts = []; for (let t = lo; t <= hi; t++) ts.push(t); return { t: ts, f: ts.map((t) => A.marginal(d, p, axisName, t)) }; }
      const ts = seq(lo, hi, 61);
      return { t: ts, f: ts.map((t) => A.marginal(d, p, axisName, t)) };
    };
    const mx = mk('x', r.x[0], r.x[1]), my = mk('y', r.y[0], r.y[1]);
    const tr = (m, col, name) => (d.kind === 'd'
      ? { type: 'bar', x: m.t, y: m.f, marker: { color: col }, name: name, hovertemplate: '%{x}: %{y:.4f}<extra>' + name + '</extra>' }
      : { type: 'scatter', mode: 'lines', x: m.t, y: m.f, line: { color: col, width: 2.5 }, name: name, hovertemplate: '%{x:.3f}: %{y:.4f}<extra>' + name + '</extra>' });
    const lay = (t) => baseLayout(c, { margin: { l: 50, r: 12, t: 30, b: 40 }, title: { text: t, font: { size: 13 } },
      xaxis: axis(c, ''), yaxis: axis(c, '', { rangemode: 'tozero' }) });
    $('at-marg-plots').hidden = false;
    plot('at-marg-x', [tr(mx, c.accent, 'X')], lay(d.kind === 'd' ? 'P(X = x)' : 'Marginal density of X'));
    plot('at-marg-y', [tr(my, c.curve2, 'Y')], lay(d.kind === 'd' ? 'P(Y = y)' : 'Marginal density of Y'));
    $('at-marg-cap').textContent = 'Each marginal is found by integrating (or summing) the joint ' + (d.kind === 'd' ? 'probabilities' : 'density') +
      ' over the other variable.' + (d.singular ? ' These curves leave out the probability on the line x = y.' : '');
  }

  /* ---------- summary measures ---------- */
  function summary() {
    const d = S.d, p = S.p, m = d.mom ? d.mom(p) : null;
    let rows = [];
    let note = '';
    if (m) {
      let cov = m.cov, how = 'closed form';
      if (!isFinite(cov) && m.why === 'numeric') { cov = A.moments(d, p).cov; how = 'by numerical integration'; }
      const corr = isFinite(cov) && m.vx > 0 && m.vy > 0 ? cov / Math.sqrt(m.vx * m.vy) : NaN;
      rows = [['Mean of X, E(X)', m.mx], ['Mean of Y, E(Y)', m.my], ['Variance of X', m.vx], ['Variance of Y', m.vy],
        ['Standard deviation of X', isFinite(m.vx) ? Math.sqrt(m.vx) : NaN], ['Standard deviation of Y', isFinite(m.vy) ? Math.sqrt(m.vy) : NaN],
        ['Covariance' + (how !== 'closed form' ? ' (' + how + ')' : ''), cov], ['Correlation coefficient \u03c1', corr]];
      if (m.why && m.why !== 'numeric') note = m.why;
    }
    if (d.tau) rows.push(["Kendall's \u03c4", d.tau(p)]);
    if (d.rhoS) rows.push(["Spearman's \u03c1\u209b", d.rhoS(p)]);
    if (d.singular) rows.push(['Probability on the line x = y', d.singular(p).mass]);
    const g = A.grid(d, p, d.kind === 'd' ? 0 : 90);
    let best = -1, bx = 0, by = 0;
    g.y.forEach((y, j) => g.x.forEach((x, i) => { if (g.z[j][i] > best) { best = g.z[j][i]; bx = x; by = y; } }));
    rows.push([d.kind === 'd' ? 'Most likely pair (mode)' : 'Highest point of the surface (mode, to grid accuracy)', null, '(' + fmt(bx, d.kind === 'd' ? 0 : 3) + ', ' + fmt(by, d.kind === 'd' ? 0 : 3) + ')']);
    $('at-summary').innerHTML = '<div class="at-table-wrap"><table><thead><tr><th scope="col">Measure</th><th scope="col">Value</th></tr></thead><tbody>' +
      rows.map((r) => '<tr><td>' + r[0] + '</td><td class="num">' + (r[2] || fmt(r[1])) + '</td></tr>').join('') + '</tbody></table></div>' +
      (note ? '<p class="at-small">\u2014 means the value does not exist here. ' + esc(note) + '</p>' : '');
  }

  /* ---------- trivariate ---------- */
  function drawTri() {
    const d = S.d, p = S.p, c = colours(), r = d.range(p), pr = d.prep ? d.prep(p) : null;
    const slider = $('at-slice');
    slider.min = r.z[0]; slider.max = r.z[1]; slider.step = d.kind === 'd3' ? 1 : (r.z[1] - r.z[0]) / 100;
    if (S.sliceAt === null || S.sliceAt < r.z[0] || S.sliceAt > r.z[1]) {
      S.sliceAt = d.kind === 'd3' ? Math.round(A.byId(d.id).mom3(p, pr).m[2]) : (r.z[0] + r.z[1]) / 2;
    }
    slider.value = S.sliceAt;
    $('at-slice-val').textContent = fmt(S.sliceAt, 3);
    let traces;
    if (d.kind === 'c3') {
      const n = 26, xs = seq(r.x[0], r.x[1], n), ys = seq(r.y[0], r.y[1], n), zs = seq(r.z[0], r.z[1], n);
      const X = [], Y = [], Z = [], V = [];
      let vmax = 0;
      zs.forEach((z) => ys.forEach((y) => xs.forEach((x) => { const v = d.pdf3(x, y, z, p, pr); X.push(x); Y.push(y); Z.push(z); V.push(v); if (v > vmax) vmax = v; })));
      traces = [{ type: 'isosurface', x: X, y: Y, z: Z, value: V, isomin: vmax * 0.08, isomax: vmax * 0.8, surface: { count: 4 },
        opacity: S.opacity, colorscale: 'Viridis', showscale: false, caps: { x: { show: false }, y: { show: false }, z: { show: false } },
        hovertemplate: 'f %{value:.4f}<extra></extra>' }];
    } else {
      const X = [], Y = [], Z = [], V = [];
      let vmax = 0;
      for (let i = r.x[0]; i <= r.x[1]; i++) for (let j = r.y[0]; j <= r.y[1]; j++) for (let k = r.z[0]; k <= r.z[1]; k++) {
        const v = d.pmf3(i, j, k, p, pr); if (v > vmax) vmax = v;
        if (v > 0) { X.push(i); Y.push(j); Z.push(k); V.push(v); }
      }
      const keep = V.map((v) => v > vmax * 2e-3);
      const f = (a) => a.filter((_, i) => keep[i]);
      traces = [{ type: 'scatter3d', mode: 'markers', x: f(X), y: f(Y), z: f(Z),
        marker: { size: f(V).map((v) => 2 + 12 * Math.sqrt(v / vmax)), color: f(V), colorscale: 'Viridis', opacity: Math.max(0.25, S.opacity + 0.3) },
        hovertemplate: '(%{x}, %{y}, %{z})<extra></extra>' }];
    }
    if (S.sim) traces.push({ type: 'scatter3d', mode: 'markers', x: S.sim.pts.map((q) => q[0]), y: S.sim.pts.map((q) => q[1]), z: S.sim.pts.map((q) => q[2]),
      marker: { size: 2, color: c.point }, hoverinfo: 'skip' });
    plot('at-surface', traces, baseLayout(c, { margin: { l: 0, r: 0, t: 10, b: 0 },
      scene: { xaxis: axis(c, 'x'), yaxis: axis(c, 'y'), zaxis: axis(c, 'z'), camera: { eye: { x: 1.6, y: -1.6, z: 1.1 } }, bgcolor: c.card } }));
    $('at-surface-cap').textContent = d.kind === 'c3'
      ? 'Nested surfaces of equal density (inner = higher). Change the see-through setting to look inside; drag to turn.'
      : 'Each ball is a point (x, y, z); its size and colour show the probability. Drag to turn.';
    // the slice z = c
    let tr2;
    if (d.kind === 'c3') {
      const xs = seq(r.x[0], r.x[1], 70), ys = seq(r.y[0], r.y[1], 70);
      tr2 = contourLevels({ type: 'contour', x: xs, y: ys, z: ys.map((y) => xs.map((x) => d.pdf3(x, y, S.sliceAt, p, pr))), colorscale: 'Viridis', showscale: false,
        contours: { coloring: 'heatmap' }, line: { width: 0.5 }, hovertemplate: 'x %{x:.3f}<br>y %{y:.3f}<br>f %{z:.4f}<extra></extra>' });
    } else {
      const xs = [], ys = [];
      for (let i = r.x[0]; i <= r.x[1]; i++) xs.push(i);
      for (let j = r.y[0]; j <= r.y[1]; j++) ys.push(j);
      tr2 = { type: 'heatmap', x: xs, y: ys, z: ys.map((y) => xs.map((x) => d.pmf3(x, y, S.sliceAt, p, pr))), colorscale: 'Viridis', showscale: false,
        hovertemplate: 'x %{x}<br>y %{y}<br>P %{z:.5f}<extra></extra>' };
    }
    plot('at-map', [tr2], baseLayout(c, { margin: { l: 50, r: 12, t: 12, b: 44 }, xaxis: axis(c, 'x'), yaxis: axis(c, 'y') }));
    $('at-map-cap').textContent = 'The slice z = ' + fmt(S.sliceAt, 3) + ': the ' + (d.kind === 'c3' ? 'density' : 'probabilities') +
      ' on that level, seen from above. Its shape is the shape of the conditional law of (X, Y) given Z = ' + fmt(S.sliceAt, 3) + '.';
  }
  function summaryTri() {
    const d = S.d, p = S.p, pr = d.prep ? d.prep(p) : null, m = d.mom3(p, pr);
    const names = ['X', 'Y', 'Z'];
    const sd = [0, 1, 2].map((i) => Math.sqrt(m.S[i][i]));
    let h = '<div class="at-table-wrap"><table><thead><tr><th scope="col"></th><th scope="col">Mean</th><th scope="col">Variance</th>' +
      names.map((n) => '<th scope="col">Correlation with ' + n + '</th>').join('') + '</tr></thead><tbody>';
    for (let i = 0; i < 3; i++) {
      h += '<tr><th scope="row">' + names[i] + '</th><td class="num">' + fmt(m.m[i]) + '</td><td class="num">' + fmt(m.S[i][i]) + '</td>' +
        [0, 1, 2].map((j) => '<td class="num">' + fmt(m.S[i][j] / (sd[i] * sd[j])) + '</td>').join('') + '</tr>';
    }
    h += '</tbody></table></div>';
    const R = (i, j) => m.S[i][j] / (sd[i] * sd[j]);
    const r12_3 = (R(0, 1) - R(0, 2) * R(1, 2)) / Math.sqrt((1 - R(0, 2) ** 2) * (1 - R(1, 2) ** 2));
    h += '<p>Partial correlation of X and Y with Z held fixed: \\(\\rho_{12\\cdot3} = ' + fmt(r12_3).replace('\u2212', '-') + '\\).</p>';
    $('at-summary').innerHTML = h;
    typeset($('at-summary'));
    $('at-marg-plots').hidden = true;
    $('at-marg-cap').textContent = 'Every pair of these three variables is shown on the bivariate pages of the same family.';
  }

  /* ================================================================== */
  /* Extra 1: conditionals and regression                                 */
  /* ================================================================== */
  function condSetup() {
    const d = S.d, r = d.range(S.p), along = S.condAlong;
    const lo = along === 'y' ? r.x[0] : r.y[0], hi = along === 'y' ? r.x[1] : r.y[1];
    const s = $('at-cond-at');
    s.min = lo; s.max = hi; s.step = d.kind === 'd' ? 1 : (hi - lo) / 200;
    if (S.condAt === null || S.condAt < lo || S.condAt > hi) S.condAt = d.kind === 'd' ? Math.round((lo + hi) / 2) : lo + 0.4 * (hi - lo);
    s.value = S.condAt;
  }
  function condUpdate() {
    if (tri(S.d)) return;
    condSetup();
    const d = S.d, p = S.p, c = colours(), along = S.condAlong, at = S.condAt;
    const given = along === 'y' ? 'X' : 'Y', of = along === 'y' ? 'Y' : 'X';
    $('at-cond-label').textContent = given + ' = ' + fmt(at, 3);
    const cd = A.conditional(d, p, along, at, 300);
    if (!cd) {
      $('at-cond-out').innerHTML = '<p>' + given + ' cannot take the value ' + fmt(at, 3) + ' (its density is zero there). Move the slider.</p>';
      plot('at-cond-plot', [], baseLayout(c));
      return;
    }
    const closed = along === 'y' ? d.regYX : d.regXY;
    const tr = d.kind === 'd'
      ? { type: 'bar', x: cd.pts.map((q) => q[0]), y: cd.pts.map((q) => q[1]), marker: { color: c.accent } }
      : { type: 'scatter', mode: 'lines', x: cd.pts.map((q) => q[0]), y: cd.pts.map((q) => q[1]), line: { color: c.accent, width: 2.5 } };
    const top = Math.max.apply(null, cd.pts.map((q) => q[1]));
    plot('at-cond-plot', [tr, { type: 'scatter', mode: 'lines', x: [cd.mean, cd.mean], y: [0, top], line: { color: c.curve, dash: 'dash', width: 2 }, hoverinfo: 'skip' }],
      baseLayout(c, { margin: { l: 50, r: 12, t: 30, b: 40 }, title: { text: (d.kind === 'd' ? 'P(' : 'f(') + of.toLowerCase() + ' | ' + given + ' = ' + fmt(at, 3) + ')', font: { size: 13 } },
        xaxis: axis(c, of.toLowerCase()), yaxis: axis(c, '', { rangemode: 'tozero' }) }));
    let h = '<p class="at-result">E(' + of + ' | ' + given + ' = ' + fmt(at, 3) + ') = <strong>' + fmt(Math.abs(cd.mean) < 1e-10 * Math.sqrt(Math.max(cd.var, 1e-300)) ? 0 : cd.mean) + '</strong>, &nbsp; Var(' + of + ' | ' + given + ' = ' + fmt(at, 3) + ') = <strong>' + fmt(cd.var) + '</strong></p>';
    if (closed) h += '<p class="at-small">The regression of ' + of + ' on ' + given + ' is known in closed form; at this point it gives ' + fmt(closed(at, p)) + ', the same as the mean of the curve above.</p>';
    else h += '<p class="at-small">This law has no simple formula for the regression of ' + of + ' on ' + given + '; the mean is found by integrating the conditional ' + (d.kind === 'd' ? 'probabilities' : 'density') + ' numerically.</p>';
    h += learnLine(['conditional', 'condexp']);
    $('at-cond-out').innerHTML = h;
    drawMap();
  }

  /* ================================================================== */
  /* Extra 2: probability calculator                                      */
  /* ================================================================== */
  function setupRegionInputs() {
    const d = S.d, r = d.range(S.p);
    const q = (t) => +(r.x[0] + t * (r.x[1] - r.x[0])).toFixed(d.kind === 'd' ? 0 : 2);
    const qy = (t) => +(r.y[0] + t * (r.y[1] - r.y[0])).toFixed(d.kind === 'd' ? 0 : 2);
    $('at-ra').value = q(0.25); $('at-rb').value = q(0.6); $('at-rc').value = qy(0.25); $('at-rd').value = qy(0.6);
    $('at-rt').value = +((q(0.5) + qy(0.5))).toFixed(2); $('at-rk').value = 1;
    showRegionInputs();
  }
  function showRegionInputs() {
    const t = $('at-rtype').value;
    document.querySelectorAll('[data-region]').forEach((n) => { n.hidden = n.dataset.region.split(' ').indexOf(t) < 0; });
  }
  function readRegion() {
    const t = $('at-rtype').value, v = (id) => parseFloat($(id).value);
    if (t === 'rect') {
      const a = v('at-ra'), b = v('at-rb'), c = v('at-rc'), e = v('at-rd');
      if (![a, b, c, e].every(isFinite) || !(b > a) || !(e > c)) return { error: 'Give numbers with a < b and c < d.' };
      return { type: t, a: a, b: b, c: c, d: e, label: 'P(' + fmt(a, 3) + ' &lt; X \u2264 ' + fmt(b, 3) + ', ' + fmt(c, 3) + ' &lt; Y \u2264 ' + fmt(e, 3) + ')', R: A.regions.rect(a, b, c, e) };
    }
    if (t === 'sum') { const s = v('at-rt'); if (!isFinite(s)) return { error: 'Give a number t.' }; return { type: t, t: s, label: 'P(X + Y \u2264 ' + fmt(s, 3) + ')', R: A.regions.sum(s) }; }
    if (t === 'xley') return { type: t, label: 'P(X \u2264 Y)', R: A.regions.xley() };
    const k = v('at-rk'); if (!isFinite(k)) return { error: 'Give a number k.' };
    return { type: t, k: k, label: 'P(Y \u2264 ' + fmt(k, 3) + 'X)', R: A.regions.ylekx(k) };
  }
  function regionPolygon(g, r) {
    const big = 1e3 * Math.max(r.x[1] - r.x[0], r.y[1] - r.y[0]) + 10;
    const clip = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
    if (g.type === 'rect') {
      const a = clip(g.a, r.x[0], r.x[1]), b = clip(g.b, r.x[0], r.x[1]), c = clip(g.c, r.y[0], r.y[1]), e = clip(g.d, r.y[0], r.y[1]);
      return { x: [a, b, b, a, a], y: [c, c, e, e, c] };
    }
    const xs = seq(r.x[0], r.x[1], 120), lo = [], hi = [];
    xs.forEach((x) => {
      const I = g.R.yint(x);
      const l = clip(Math.max(I[0], -big), r.y[0], r.y[1]), h = clip(Math.min(I[1], big), r.y[0], r.y[1]);
      lo.push(l); hi.push(Math.max(l, h));
    });
    return { x: xs.concat(xs.slice().reverse(), [xs[0]]), y: hi.concat(lo.slice().reverse(), [hi[0]]) };
  }
  function runProbability() {
    const g = readRegion();
    if (g.error) { $('at-prob-out').innerHTML = '<p class="at-error">' + g.error + '</p>'; return; }
    const d = S.d, res = A.probability(d, S.p, g.R);
    S.region = g;
    const digits = d.kind === 'd' ? 6 : 5;
    let h = '<p class="at-result">' + g.label + ' = <strong>' + fmt(res.p, digits) + '</strong></p>';
    h += '<p class="at-small">Method: ' + esc(res.method) + '. As a check, the same method gives the total probability as ' + fmt(res.mass, 6) +
      (Math.abs(res.mass - 1) < 1e-5 ? ', so the answer can be trusted to about five decimal places.' : '; the answer is reliable to about the same accuracy.') +
      (d.singular ? ' The probability on the line x = y is included.' : '') + '</p>';
    h += learnLine([d.kind === 'd' ? 'jointd' : 'joint']);
    $('at-prob-out').innerHTML = h;
    drawMap();
  }

  /* ================================================================== */
  /* Extra 3: simulate a sample                                           */
  /* ================================================================== */
  function runSimulation() {
    const d = S.d, p = S.p;
    let n = Math.round(parseFloat($('at-sim-n').value)), seed = Math.round(parseFloat($('at-sim-seed').value));
    if (!(n >= 10 && n <= 5000)) { $('at-sim-out').innerHTML = '<p class="at-error">Choose a sample size from 10 to 5000.</p>'; return; }
    if (!isFinite(seed)) seed = 1;
    const pr = d.prep ? d.prep(p) : null;
    S.sim = A.sample(d, p, n, seed, pr);
    const st = A.sampleStats(S.sim.pts);
    let h;
    if (tri(d)) {
      const m = d.mom3(p, pr), names = ['X', 'Y', 'Z'];
      h = '<div class="at-table-wrap"><table><thead><tr><th scope="col">Measure</th><th scope="col">Sample</th><th scope="col">True</th></tr></thead><tbody>' +
        [0, 1, 2].map((i) => '<tr><td>Mean of ' + names[i] + '</td><td class="num">' + fmt(st.m[i]) + '</td><td class="num">' + fmt(m.m[i]) + '</td></tr>' +
          '<tr><td>Variance of ' + names[i] + '</td><td class="num">' + fmt(st.S[i][i]) + '</td><td class="num">' + fmt(m.S[i][i]) + '</td></tr>').join('') +
        [[0, 1], [0, 2], [1, 2]].map((q) => '<tr><td>Covariance of ' + names[q[0]] + ' and ' + names[q[1]] + '</td><td class="num">' + fmt(st.S[q[0]][q[1]]) + '</td><td class="num">' + fmt(m.S[q[0]][q[1]]) + '</td></tr>').join('') +
        '</tbody></table></div>';
    } else {
      const m = d.mom ? d.mom(p) : {};
      let cov = m.cov;
      if (!isFinite(cov) && m.why === 'numeric') cov = A.moments(d, p).cov;
      const rr = st.S[0][1] / Math.sqrt(st.S[0][0] * st.S[1][1]);
      const rho = isFinite(cov) ? cov / Math.sqrt(m.vx * m.vy) : NaN;
      const rows = [['Mean of X', st.m[0], m.mx], ['Mean of Y', st.m[1], m.my], ['Variance of X (divisor n \u2212 1)', st.S[0][0], m.vx],
        ['Variance of Y (divisor n \u2212 1)', st.S[1][1], m.vy], ['Covariance', st.S[0][1], cov], ['Correlation', rr, rho]];
      if (d.tau) rows.push(["Kendall's \u03c4", A.kendall(S.sim.pts.slice(0, 2000)), d.tau(p)]);
      h = '<div class="at-table-wrap"><table><thead><tr><th scope="col">Measure</th><th scope="col">Sample of ' + n + '</th><th scope="col">True value</th></tr></thead><tbody>' +
        rows.map((r) => '<tr><td>' + r[0] + '</td><td class="num">' + fmt(r[1]) + '</td><td class="num">' + fmt(r[2]) + '</td></tr>').join('') + '</tbody></table></div>';
      if (d.tau) h += '<p class="at-small">Kendall\u2019s \u03c4 is computed from the first ' + Math.min(n, 2000) + ' points.</p>';
    }
    h += '<p class="at-small">\u2014 means the true value does not exist for these parameters, so the sample value will not settle down as n grows. ' +
      'Seed ' + seed + ': the same seed and parameters give the same sample. The points are drawn on the figures above.</p>';
    $('at-sim-out').innerHTML = h;
    if (tri(d)) drawTri(); else { drawSurface(); drawMap(); }
  }

  /* ================================================================== */
  /* Fit to my data                                                       */
  /* ================================================================== */
  function parsePairs(text) {
    const x = [], y = [], bad = [];
    text.split(/\r?\n/).forEach((line, i) => {
      const t = line.trim();
      if (!t) return;
      const parts = t.split(/[\s,;\t]+/).filter(Boolean);
      const a = parseFloat(parts[0]), b = parseFloat(parts[1]);
      if (parts.length < 2 || !isFinite(a) || !isFinite(b)) { if (i > 0 || isFinite(a)) bad.push(i + 1); return; }
      x.push(a); y.push(b);
    });
    return { x: x, y: y, bad: bad };
  }
  function runFit() {
    const c = colours(), d = parsePairs($('at-fit-data').value);
    const out = $('at-fit-out');
    if (d.x.length < 5) { out.innerHTML = '<p class="at-error">Give at least five pairs of numbers, one pair to a line.</p>'; $('at-fit-plot').hidden = true; return; }
    const f = A.fitNormal(d.x, d.y), m = A.mardia(d.x, d.y), n = f.n;
    const decide = (pv) => (pv < 0.05 ? '<span class="at-no">reject bivariate normality at the 5% level</span>' : '<span class="at-ok">no evidence against bivariate normality at the 5% level</span>');
    let h = (d.bad.length ? '<p class="at-small">Lines skipped (not two numbers): ' + d.bad.slice(0, 12).join(', ') + (d.bad.length > 12 ? ', \u2026' : '') + '.</p>' : '');
    h += '<h4>Bivariate normal fitted by maximum likelihood (n = ' + n + ')</h4>' +
      '<div class="at-table-wrap"><table><thead><tr><th scope="col">Parameter</th><th scope="col">Estimate</th><th scope="col">Formula</th></tr></thead><tbody>' +
      '<tr><td>\\(\\mu_1\\)</td><td class="num">' + fmt(f.m1) + '</td><td>\\(\\bar x\\)</td></tr>' +
      '<tr><td>\\(\\mu_2\\)</td><td class="num">' + fmt(f.m2) + '</td><td>\\(\\bar y\\)</td></tr>' +
      '<tr><td>\\(\\sigma_1\\)</td><td class="num">' + fmt(f.s1) + '</td><td>\\(\\sqrt{\\sum(x_i-\\bar x)^2/n}\\) (with divisor \\(n-1\\): ' + fmt(f.s1u) + ')</td></tr>' +
      '<tr><td>\\(\\sigma_2\\)</td><td class="num">' + fmt(f.s2) + '</td><td>\\(\\sqrt{\\sum(y_i-\\bar y)^2/n}\\) (with divisor \\(n-1\\): ' + fmt(f.s2u) + ')</td></tr>' +
      '<tr><td>\\(\\rho\\)</td><td class="num">' + fmt(f.r) + '</td><td>\\(r = S_{xy}/\\sqrt{S_{xx}S_{yy}}\\)</td></tr></tbody></table></div>';
    h += "<h4>Mardia's tests</h4>" +
      '<p>Skewness \\(b_{1,2} = ' + fmt(m.b1).replace('\u2212', '-') + '\\); \\(n b_{1,2}/6 = ' + fmt(m.skewStat).replace('\u2212', '-') + '\\) on \\(\\chi^2_4\\), p = ' + fmt(m.pSkew) + ': ' + decide(m.pSkew) + '.</p>' +
      '<p>Kurtosis \\(b_{2,2} = ' + fmt(m.b2).replace('\u2212', '-') + '\\) (8 for a normal law); \\(z = (b_{2,2} - 8)/\\sqrt{64/n} = ' + fmt(m.kurtZ).replace('\u2212', '-') + '\\), p = ' + fmt(m.pKurt) + ': ' + decide(m.pKurt) + '.</p>' +
      (n < 20 ? '<p class="at-note">Both tests rest on large-sample approximations. With fewer than about 20 pairs, read them as a rough guide only.</p>' : '');
    const counts = d.x.concat(d.y).every((v) => v >= 0 && Math.abs(v - Math.round(v)) < 1e-12);
    if (counts) {
      const q = A.fitPoisson2(d.x, d.y);
      h += '<h4>Bivariate Poisson by the method of moments (the data are counts)</h4>' +
        '<p>\\(\\hat\\lambda_{12} = s_{xy} = ' + fmt(q.l12).replace('\u2212', '-') + '\\), \\(\\hat\\lambda_1 = \\bar x - \\hat\\lambda_{12} = ' + fmt(q.l1).replace('\u2212', '-') +
        '\\), \\(\\hat\\lambda_2 = \\bar y - \\hat\\lambda_{12} = ' + fmt(q.l2).replace('\u2212', '-') + '\\).</p>' +
        (q.ok ? '' : '<p class="at-note">The estimates are not valid rates (the covariance must lie between 0 and the smaller mean), so the bivariate Poisson does not suit these counts.</p>');
    }
    const inRange = f.m1 >= -5 && f.m1 <= 5 && f.m2 >= -5 && f.m2 <= 5 && f.s1 >= 0.2 && f.s1 <= 4 && f.s2 >= 0.2 && f.s2 <= 4 && Math.abs(f.r) <= 0.95;
    if (inRange) h += '<p><button type="button" id="at-fit-open">Open the bivariate normal with these estimates</button></p>';
    h += learnLine(['mle', 'mardia', 'bvn'].concat(counts ? ['poisson'] : []));
    out.innerHTML = h;
    typeset(out);
    if (inRange) $('at-fit-open').addEventListener('click', () => {
      location.hash = '#d-normal';
      setTimeout(() => {
        const set = { m1: f.m1, m2: f.m2, s1: f.s1, s2: f.s2, r: f.r };
        S.d.params.forEach((q) => {
          const v = +(Math.round(set[q.k] / q.step) * q.step).toFixed(6);
          S.p[q.k] = v; $('at-p-' + q.k + '-r').value = v; $('at-p-' + q.k + '-n').value = v;
        });
        update();
      }, 0);
    });
    // fitted contours with the data
    $('at-fit-plot').hidden = false;
    const xs = seq(Math.min.apply(null, d.x) - f.s1, Math.max.apply(null, d.x) + f.s1, 80);
    const ys = seq(Math.min.apply(null, d.y) - f.s2, Math.max.apply(null, d.y) + f.s2, 80);
    const nd = A.byId('normal'), pp = { m1: f.m1, m2: f.m2, s1: f.s1, s2: f.s2, r: Math.max(-0.999, Math.min(0.999, f.r)) };
    plot('at-fit-plot', [
      { type: 'contour', x: xs, y: ys, z: ys.map((y) => xs.map((x) => nd.pdf(x, y, pp))), colorscale: 'Viridis', showscale: false, contours: { coloring: 'lines' }, line: { width: 1.5 }, hoverinfo: 'skip' },
      { type: 'scatter', mode: 'markers', x: d.x, y: d.y, marker: { size: 6, color: c.point }, hovertemplate: '(%{x}, %{y})<extra></extra>' }
    ], baseLayout(c, { margin: { l: 50, r: 12, t: 12, b: 44 }, xaxis: axis(c, 'first column'), yaxis: axis(c, 'second column') }));
  }
  function exampleData() {
    const rows = [[158, 52], [162, 58], [165, 61], [170, 66], [155, 50], [172, 70], [168, 60], [160, 57], [175, 74], [163, 55],
      [167, 64], [171, 63], [159, 54], [166, 62], [174, 69], [161, 59], [169, 67], [157, 51], [173, 65], [164, 60],
      [176, 72], [156, 53], [170, 61], [162, 56], [168, 68]];
    $('at-fit-data').value = 'height weight\n' + rows.map((r) => r[0] + ' ' + r[1]).join('\n');
    $('at-fit-note').textContent = 'Example: heights (cm) and weights (kg) of 25 people, made up for practice.';
  }
  function calculatorData() {
    try {
      const raw = localStorage.getItem('statstricks360.stats3d.v2');
      if (!raw) { $('at-fit-note').textContent = 'The calculator has no remembered data in this browser. Tick \u201cRemember my data\u201d there first.'; return; }
      const o = JSON.parse(raw);
      const a = (o.values && o.values[0]) || [], b = (o.values && o.values[1]) || [];
      const n = Math.min(a.length, b.length), lines = [];
      for (let i = 0; i < n; i++) if (String(a[i]).trim() !== '' && String(b[i]).trim() !== '') lines.push(a[i] + ' ' + b[i]);
      if (lines.length < 2) { $('at-fit-note').textContent = 'The calculator\u2019s first two variables do not have enough paired values.'; return; }
      $('at-fit-data').value = lines.join('\n');
      $('at-fit-note').textContent = 'Taken from the calculator: ' + ((o.names && o.names[0]) || 'X1') + ' and ' + ((o.names && o.names[1]) || 'X2') + ', ' + lines.length + ' pairs.';
    } catch (e) { $('at-fit-note').textContent = 'The remembered data could not be read in this browser.'; }
  }

  /* ================================================================== */
  /* Wiring                                                               */
  /* ================================================================== */
  function route() {
    const h = location.hash;
    if (h.indexOf('#d-') === 0) { openDist(h.slice(3)); return; }
    $('at-dist').hidden = true; $('at-home').hidden = false;
    document.title = 'Distribution Atlas \u2014 Bivariate and Trivariate Laws in 3D \u2014 StatsTricks360';
    renderHome();
    if (h && h.length > 1) { const t = document.getElementById(h.slice(1)); if (t) t.scrollIntoView(); }
  }
  function init() {
    if (!A) return;
    $('at-noscript-note') && ($('at-noscript-note').hidden = true);
    const gsel = $('at-group');
    gsel.innerHTML = '<option value="">All families</option>' + A.GROUPS.map((g) => '<option value="' + g[0] + '">' + esc(g[1]) + '</option>').join('');
    const jump = $('at-jump');
    jump.innerHTML = '<option value="">Choose a distribution\u2026</option>' + A.GROUPS.map((g) => '<optgroup label="' + esc(g[1]) + '">' +
      LIST.filter((d) => d.group === g[0]).map((d) => '<option value="' + d.id + '">' + esc(d.name) + '</option>').join('') + '</optgroup>').join('');
    jump.addEventListener('change', () => { if (jump.value) location.hash = '#d-' + jump.value; });
    ['at-search', 'at-kind', 'at-group'].forEach((id) => $(id).addEventListener('input', renderHome));
    $('at-total').textContent = LIST.length;
    $('at-back').addEventListener('click', () => { location.hash = '#browse'; });
    $('at-prev').addEventListener('click', (e) => { location.hash = '#d-' + e.currentTarget.dataset.id; });
    $('at-next').addEventListener('click', (e) => { location.hash = '#d-' + e.currentTarget.dataset.id; });
    $('at-reset').addEventListener('click', resetParams);
    $('at-show-reg').addEventListener('change', () => drawMap());
    $('at-cond-along').addEventListener('change', (e) => { S.condAlong = e.target.value; S.condAt = null; condUpdate(); });
    let ct = 0;
    $('at-cond-at').addEventListener('input', (e) => { S.condAt = +e.target.value; if (!ct) ct = requestAnimationFrame(() => { ct = 0; condUpdate(); }); });
    $('at-rtype').addEventListener('change', showRegionInputs);
    $('at-prob-go').addEventListener('click', runProbability);
    $('at-prob-clear').addEventListener('click', () => { S.region = null; $('at-prob-out').innerHTML = ''; drawMap(); });
    $('at-sim-go').addEventListener('click', runSimulation);
    $('at-sim-clear').addEventListener('click', () => { S.sim = null; $('at-sim-out').innerHTML = ''; if (tri(S.d)) drawTri(); else { drawSurface(); drawMap(); } });
    let st = 0;
    $('at-slice').addEventListener('input', (e) => { S.sliceAt = +e.target.value; if (!st) st = requestAnimationFrame(() => { st = 0; drawTri(); }); });
    $('at-opacity').addEventListener('input', (e) => { S.opacity = +e.target.value; drawTri(); });
    $('at-fit-go').addEventListener('click', runFit);
    $('at-fit-example').addEventListener('click', exampleData);
    $('at-fit-calc').addEventListener('click', calculatorData);
    window.addEventListener('hashchange', route);
    if (window.matchMedia) {
      const mq = window.matchMedia('(prefers-color-scheme: dark)');
      const redraw = () => { if (!$('at-dist').hidden && S.d && !S.err) update(); };
      if (mq.addEventListener) mq.addEventListener('change', redraw);
    }
    document.querySelectorAll('.at-js').forEach((n) => { n.hidden = false; });
    route();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
