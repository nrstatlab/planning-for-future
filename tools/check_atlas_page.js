#!/usr/bin/env node
/* Drive the distribution atlas (3d-statistics/atlas.html) in a browser.

     node tools/check_atlas_page.js http://127.0.0.1:8813 [--shots=DIR]

   Serve the site first (python3 -m http.server 8813). PLOTLY_FILE may point at a
   local copy of plotly.min.js 2.35.2 and MATHJAX_DIR at MathJax 3's es5 folder;
   without them those libraries are blocked and the page must still give every
   number (the figures then say Plotly did not load).

   At 1280 px, light: every distribution is opened; every slider is moved to
   both ends (the page must either draw or name the problem); the conditional
   slider, all four probability regions and a simulation of 500 points are run
   on every bivariate law, and a simulation on every trivariate law; the fit
   panel is run on its example. At 390 and 800 px, light and dark, a sample of
   pages is opened. Everywhere: no script error, no MathJax error, no sideways
   scroll; and every course link the atlas can show resolves to a heading. */
'use strict';
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const args = process.argv.slice(2);
const BASE = args.find((a) => a.startsWith('http')) || 'http://127.0.0.1:8813';
const SHOTS = (args.find((a) => a.startsWith('--shots=')) || '').split('=')[1];
const ONLY = ((args.find((a) => a.startsWith('--only=')) || '').split('=')[1] || '').split(',').filter(Boolean);   // e.g. --only=joe,frank
const DEBUG = !!process.env.ATLAS_DEBUG;
const MJ = process.env.MATHJAX_DIR, PLOTLY = process.env.PLOTLY_FILE;
const ROOT = path.resolve(__dirname, '..');
const A = require(path.join(ROOT, 'assets', 'atlas-lib.js'));
let fails = 0;
const fail = (m) => { fails++; console.log('FAIL ' + m); };

async function newPage(browser, width, scheme, errors) {
  const ctx = await browser.newContext({ viewport: { width, height: 900 }, colorScheme: scheme });
  await ctx.route('**/*', (r) => {
    const u = r.request().url();
    if (u.includes('cdn.jsdelivr.net/npm/mathjax@3/es5/')) {
      if (!MJ) return r.abort();
      return r.fulfill({ path: path.join(MJ, u.split('/es5/')[1].split('?')[0]) });
    }
    if (u.includes('plotly.js-dist-min@2.35.2/plotly.min.js')) return PLOTLY ? r.fulfill({ path: PLOTLY, contentType: 'application/javascript' }) : r.abort();
    return u.startsWith(BASE) ? r.continue() : r.abort();
  });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(String(e.stack || e).split('\n').slice(0, 4).join(' / ')));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
  return { ctx, page };
}
async function settle(page) {
  await page.waitForTimeout(60);
  if (MJ) await page.evaluate(() => (window.MathJax && MathJax.startup ? MathJax.startup.promise : null)).catch(() => {});
}
async function sideways(page) { return page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1); }
// Plotly stacks its layers as several <svg class="main-svg">; only the bottom one may be
// painted. A page-wide rule that gives an svg a background (the dark theme does, for the
// course diagrams) would hide the whole figure under an empty panel.
async function covered(page) {
  return page.$$eval('.js-plotly-plot', (plots) => plots.filter((p) => p.offsetParent).flatMap((p) =>
    [...p.querySelectorAll('svg.main-svg')].slice(1).filter((s) => {
      const c = getComputedStyle(s).backgroundColor;
      return c !== 'transparent' && !/rgba\(.*,\s*0\)$/.test(c);
    }).map(() => p.id || 'a figure')));
}
async function mjErrors(page) { return page.$$eval('mjx-merror, .MathJax_Error', (n) => n.map((x) => x.textContent)); }

async function openDist(page, id) {
  await page.evaluate((h) => { location.hash = h; }, '#d-' + id);
  await page.waitForFunction((n) => document.getElementById('at-name').textContent === n, A.byId(id).name, { timeout: 30000 });
  await settle(page);
}
async function setParam(page, k, v) {
  await page.evaluate(([k, v]) => {
    const n = document.getElementById('at-p-' + k + '-n');
    n.value = v; n.dispatchEvent(new Event('change'));
  }, [k, v]);
  await page.waitForTimeout(40);
}

(async () => {
  const browser = await chromium.launch();
  const links = new Set();

  /* ---- full sweep at 1280 px, light ---- */
  {
    const errors = [];
    const { ctx, page } = await newPage(browser, 1280, 'light', errors);
    await page.goto(BASE + '/3d-statistics/atlas.html');
    await settle(page);
    const cards = await page.$$eval('.at-card', (c) => c.length);
    if (cards !== A.list.length) fail('home shows ' + cards + ' cards, library has ' + A.list.length);
    await page.fill('#at-search', 'gamma');
    await page.dispatchEvent('#at-search', 'input');
    const g = await page.$$eval('.at-card', (c) => c.length);
    if (!(g > 0 && g < A.list.length)) fail('search "gamma" shows ' + g + ' cards');
    await page.fill('#at-search', '');
    await page.dispatchEvent('#at-search', 'input');

    // fit to my data
    await page.click('#at-fit-example');
    await page.click('#at-fit-go');
    const fit = await page.textContent('#at-fit-out');
    if (!/Mardia/.test(fit) || !/p = /.test(fit)) fail('fit panel gave: ' + fit.slice(0, 120));
    (await page.$$eval('#at-fit-out a', (a) => a.map((x) => x.getAttribute('href')))).forEach((h) => links.add(h));

    for (const d of A.list) {
      if (ONLY.length && !ONLY.includes(d.id)) continue;
      const t0 = Date.now(), e0 = errors.length;
      const lap = (what) => { if (DEBUG) console.log(d.id, what, ((Date.now() - t0) / 1000).toFixed(1) + ' s'); };
      await openDist(page, d.id);
      const tri = d.kind === 'c3' || d.kind === 'd3';
      const sum = await page.textContent('#at-summary');
      if (!sum || sum.length < 20) fail(d.id + ': no summary');
      // sliders to both ends
      for (const q of d.params) {
        for (const v of [q.min, q.max]) {
          await setParam(page, q.k, v);
          const err = await page.$eval('#at-param-error', (e) => (e.hidden ? '' : e.textContent));
          const s = await page.textContent('#at-summary');
          if (!err && /NaN|undefined/.test(s)) fail(d.id + ' ' + q.k + '=' + v + ': summary shows ' + s.match(/.{0,30}(NaN|undefined).{0,10}/)[0]);
        }
        await setParam(page, q.k, q.def);
        lap('slider ' + q.k);
      }
      if (!tri) {
        // conditional slider
        await page.evaluate(() => { const s = document.getElementById('at-cond-at'); s.value = (+s.min + +s.max) / 2; s.dispatchEvent(new Event('input')); });
        await page.waitForTimeout(80);
        const co = await page.textContent('#at-cond-out');
        if (!/E\(|cannot take/.test(co)) fail(d.id + ': conditional gave ' + co.slice(0, 80));
        // the four regions
        for (const rt of ['rect', 'sum', 'xley', 'ylekx']) {
          await page.selectOption('#at-rtype', rt);
          await page.click('#at-prob-go');
          const po = await page.textContent('#at-prob-out');
          const m = po.match(/= ([0-9.]+)(?: × 10\^(-?\d+))?/);      // small values are shown as a × 10^-k
          const pv = m ? +m[1] * Math.pow(10, m[2] ? +m[2] : 0) : NaN;
          if (!(pv >= 0 && pv <= 1.00001)) fail(d.id + ' region ' + rt + ': ' + po.slice(0, 100));
          const tot = po.match(/total probability as ([0-9.]+)/);
          if (!tot || Math.abs(+tot[1] - 1) > 1e-3) fail(d.id + ' region ' + rt + ': total ' + (tot && tot[1]));
          lap('region ' + rt);
        }
      }
      await page.fill('#at-sim-n', '500');
      await page.click('#at-sim-go');
      const so = await page.textContent('#at-sim-out');
      if (!/Mean of X/.test(so)) fail(d.id + ': simulation gave ' + so.slice(0, 80));
      (await page.$$eval('#at-dist a', (a) => a.map((x) => x.getAttribute('href')))).forEach((h) => links.add(h));
      const mj = await mjErrors(page);
      if (mj.length) fail(d.id + ': MathJax error ' + mj[0]);
      const secs = (Date.now() - t0) / 1000;
      if (secs > 25) fail(d.id + ': took ' + secs.toFixed(1) + ' s');
      if (errors.length > e0) { fail(d.id + ': script error ' + errors[e0]); errors.length = e0; }
    }
    if (errors.length) fail('script errors at 1280: ' + errors.slice(0, 5).join(' | '));
    await ctx.close();
  }

  /* ---- other widths and the dark scheme ---- */
  const SAMPLE = ['normal', 'marshall-olkin', 'clayton', 'bivariate-poisson', 'tri-normal', 'tri-poisson'];
  for (const scheme of ['light', 'dark']) {
    for (const width of [390, 800, 1280]) {
      const errors = [];
      const { ctx, page } = await newPage(browser, width, scheme, errors);
      await page.goto(BASE + '/3d-statistics/atlas.html');
      await settle(page);
      if (await sideways(page)) fail(width + ' ' + scheme + ': home scrolls sideways');
      if (SHOTS && (width === 390 || width === 1280)) await page.screenshot({ path: path.join(SHOTS, `atlas-home-${width}-${scheme}.png`), fullPage: false });
      for (const id of SAMPLE) {
        await openDist(page, id);
        await page.click('#at-sim-go');
        await page.waitForTimeout(150);
        if (await sideways(page)) fail(width + ' ' + scheme + ' ' + id + ': scrolls sideways');
        const hid = await covered(page);
        if (hid.length) fail(width + ' ' + scheme + ' ' + id + ': figure hidden under a painted layer: ' + [...new Set(hid)].join(', '));
        if (SHOTS && (width === 390 || width === 1280) && (id === 'normal' || id === 'tri-normal' || id === 'bivariate-poisson')) {
          await page.screenshot({ path: path.join(SHOTS, `atlas-${id}-${width}-${scheme}.png`), fullPage: true });
        }
      }
      if (errors.length) fail(width + ' ' + scheme + ': script errors ' + errors.slice(0, 3).join(' | '));
      await ctx.close();
    }
  }
  await browser.close();

  /* ---- every course link resolves to an id in the target file ---- */
  for (const h of links) {
    if (!h || /^(https?:|#|mailto:)/.test(h)) continue;
    const [file, frag] = h.split('#');
    const p = path.join(ROOT, '3d-statistics', file);
    if (!fs.existsSync(p)) { fail('link to missing file ' + h); continue; }
    if (frag && !fs.readFileSync(p, 'utf8').includes('id="' + decodeURIComponent(frag) + '"') && !fs.readFileSync(p, 'utf8').includes('id="' + frag + '"')) fail('link to missing heading ' + h);
  }
  console.log(`check_atlas_page: ${fails ? fails + ' problem(s)' : 'all good'}; ${links.size} distinct links checked`);
  process.exit(fails ? 1 : 0);
})();
