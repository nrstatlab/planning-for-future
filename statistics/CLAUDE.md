# Statistics — Authoring Guide

This section is **statistics study material for exam preparation** (UGC NET,
CSIR NET, ASRB NET, ISS, APPSC), organised as one catalogue of courses — no
degree programme, no semester. The audience is learners, not experts, so content
must teach — not merely state the answer.

Every course lives at `statistics/<course>/`. Its place in the learning order,
its topic group and its level (Foundation or Advanced) are set in
`tools/course_catalogue.py`, which the menu and the hub both read. A new course
folder must be added there, or the build fails.

## Pedagogy — write for a first-time learner (most important)

**Never take "direct steps" when solving a problem or proving a theorem.**
Show the full reasoning at a pace a first-time learner can follow:

- **Proofs:** give the *Statement*, then a *Proof* that moves one small,
  justified step at a time. Name the tool each step uses (definition, a named
  theorem, an inequality, an algebraic identity) rather than jumping to the
  result. Do not compress several manipulations into a single line, and do not
  write "clearly", "obviously", or "it follows that" in place of a step.
- **Problems:** restate what is given and what is asked, then work through
  *every* intermediate step — set up the formula, substitute the numbers, show
  the arithmetic, and end with a one-line interpretation of what the answer
  means. Never present only the final value.
- Prefer an extra explanatory line over a skipped one. When a step relies on a
  result from earlier in the unit, say so explicitly.

A worked example is good when a student who is seeing the topic for the first
time could reproduce it without external help.

## Correctness

- **Verify every numeric claim and each step of algebra in Python before
  writing it** (pure `math`/`statistics`/`fractions`; no numpy/scipy — implement
  special functions by hand when needed). This applies to proofs, worked
  examples, tables, and figure coordinates.
- When a source (textbook/PDF) has a slip, use the correct value and note the
  correction; never propagate an error.

## HTML / math conventions

- Math uses **MathJax v3**: `\( … \)` for inline, `\[ … \]` for display.
  **Never** use `$` as a math delimiter (a literal `$` is allowed only inside
  `<code>` for R syntax). Unicode symbols (μ, σ, χ², ≤, ×) are fine.
- In display math, break lines with `\\`, not `\\[6pt]` (the row-spacing form
  trips the delimiter-balance check).
- Section content sits inside `.concept`, `.formula`, and `.example` blocks with
  a `<span class="label">` heading, matching the existing units.

## Figures

- Inline **SVG** wrapped in `<figure class="figure"> … <figcaption>`, reusing the
  site palette (#1e7fbf blue, #dc2626 red, #f59e0b amber, #059669 green,
  #8b5cf6 purple, #0f4c81 title-blue, grays #374151/#64748b/#94a3b8).
- Compute all plotted coordinates in Python; keep figure text as plain SVG
  `<text>` (no LaTeX inside SVG). Every `<svg>` must be well-formed XML.

## Structure

- Topics live as numbered `<h2>`/`<h3>` sections. There is **no** "Some more
  related topics" catch-all — put each topic beside the core section it extends.

## Workflow

- Develop on the designated feature branch; **one squash-merged PR per course**.
- Before committing, validate each edited file: `\(`/`\)` and `\[`/`\]` balance,
  `<div>`/`<h2>` balance, no stray `$`, and every `<svg>` parses.

## Course status notes

- The **`computational-statistics-and-r-programming-2023`** directory is a
  deliberate, *temporary* duplicate of the current `computational statistics and
  r programming` course. It is to be **kept until about January 2027**, after
  which the entire `…2023` course (its unit/index/syllabus/practical files and
  its line in `tools/course_catalogue.py`) should be **removed**, leaving
  redirect stubs at its old URLs to the current course. Until then, keep
  both in sync when adding shared R content. Do the removal as its own PR and
  confirm before merging — do not delete it earlier without the user's say-so.

## Content rules (owner, 15 October 2026) — apply to Statistics, Data Science and exam pages

- **Courses are the spine.** Exam pages (syllabus maps, study material) only point
  into course units. When a new exam syllabus arrives, map every syllabus line to an
  existing course unit. If no unit teaches a topic, add it to the most closely related
  unit of the most relevant course — do not create an exam-only page for it.
- **Theorems, definitions and proofs follow the uploaded PDF** (owner, 27 October 2026,
  replacing the 15 October "rewrite" rule): keep each statement and each proof as the PDF gives
  it, in the same steps and order, typeset in the site's MathJax and block style. Correct only a
  genuine mistake, and report it to the owner rather than noting it on the page.
- **Change only the numbers of worked examples and exercises.** Use fresh data, follow the PDF's
  method for that kind of example, recompute every value exactly in Python, and check every stated
  number against the computation.
- Nothing about the source (scan, book, page numbers) appears on the page; corrections
  to the source are reported to the owner instead.
- **Exams: UGC NET, CSIR NET and IIT JAM MS** (owner, 16 and 28 October 2026), classified on
  the hub and in the menu as NET exams (UGC NET, CSIR NET), PG entrance exams (IIT JAM
  Mathematical Statistics, `tools/exams/jam_map.py`) and PhD entrance exams (none mapped yet).
  A new exam gets a syllabus map in the same pattern and goes in its class. APPSC, ISS and ASRB NET
  pages are redirect stubs to `exams/index.html`; their generators stay in `tools/exams/`,
  unbuilt, and `tools/exams/retired_exam_courses.json` keeps the course pages' "Useful for"
  lines unchanged. Exam changes stay inside `exams/` (plus the Examinations menu).
- **Website only, no webapp** (owner, 27 October 2026). The site is a free, non-commercial study
  site: no app, no sign-in, no ads, no affiliate links, no paid products, no visitor tracking.
  Do not work on, move or push `nrstatlab-learn`.
- **3D Statistics calculator** (owner, 8 November 2026): `3d-statistics/index.html`, the fourth
  menu tab. Up to five variables of up to 50 observations each (owner, 9 November 2026), with
  each sample size n1 ... n5 asked before the values; tests that pair the variables (paired t,
  correlation, regression, paired sign and Wilcoxon) refuse unequal sizes and name them.
  Descriptive statistics, 27 tests and intervals (two-way ANOVA, the χ² test of independence, the test of Spearman's ρ and
  regression prediction intervals added 16 November 2026), least-squares curve fitting (line, parabola, Y = ab^X,
  Y = ae^(bX), Y = aX^b, with the working of Statistical Methods Unit 1) on a fifth tab, and comparison with 20 distributions. It runs only in the visitor's browser and
  sends nothing anywhere. The mathematics is in `assets/stats3d-lib.js` and must agree with
  scipy/statsmodels (`tools/check_stats3d.js`, run by `build_all.sh`; regenerate the reference
  with `tools/stats3d_reference.py` when a method changes). The page is checked in a browser by
  `tools/check_stats3d_page.js`. Every result links to the course section that teaches it, and
  uses the courses' definitions: the (n+1)p quartile rule, Spearman with the tie correction,
  and "reject" / "do not reject" H0.
- **Practicals: where the working tables go** (owner, 20 December 2026). In a statistical
  practical the *blank working table* (for the student to copy and fill) closes "3. Formula"; the
  same table completed ("Completed working table", every cell filled) closes "4. Calculation",
  after the working; "5. Result" states only the decision or conclusion. The working must add up
  to what the table shows (keep enough figures in a recurrence; round only the answers).
  `tools/check_practicals.py` fails a practical that breaks this.
- **Distribution atlas** (owner, 17 December 2026): `3d-statistics/atlas.html`, under the 3D
  Statistics menu. 43 bivariate and trivariate laws in phase 1 (normal and elliptical, lifetime,
  gamma, beta/Pareto, copulas, discrete, trivariate); phase 2 (20 December 2026) brought it to 75
  (Pearson II and VII, Laplace, skew-t, Gumbel Types II and III, Hougaard Weibull, Lomax, Olkin–Liu
  beta, extreme-value laws, laws built from conditionals or marginals, seven more copulas, five more
  discrete and six more trivariate laws); phase 3 (20 December 2026) brought it to 138, past the
  ~135 of the third-party page the owner showed us (BB1–BB10 and other Archimedean copulas,
  asymmetric extreme-value copulas, rotated and survival copulas, Kotz, power-exponential, slash,
  NIG and variance-gamma laws, half-normal, truncated normal, Birnbaum–Saunders, Nakagami, Moran
  and gamma-conditionals laws, bivariate F and Burr, normal–inverse-gamma, two new groups
  (sampling distributions; two angles on a torus, the von Mises sine and cosine models), eight more
  discrete and ten more trivariate laws). That page is a list of features
  only: never copy its code or wording and never name its author. Each law: sliders, 3-D surface,
  contours, marginals, moments, conditionals and regression curves, a probability calculator,
  a seeded simulation, formula, facts and "Learn this" links to course sections; the home view
  also fits a bivariate normal (MLE, Mardia's tests) or bivariate Poisson to pasted data.
  Mathematics in `assets/atlas-lib.js` (loads after `stats3d-lib.js`); page code `assets/atlas.js`.
  Plotly is `plotly.js-dist-min@2.35.2` from jsDelivr, loaded on this page only. Checks:
  `tools/check_atlas.js` (run by `build_all.sh`) against `tools/atlas_reference.json`
  (regenerate with `tools/atlas_reference.py`, about 3 minutes), and `tools/check_atlas_page.js`
  in a browser (needs `PLOTLY_FILE` and `MATHJAX_DIR` pointing at local copies). A new law needs
  reference values, closed-form moments where they exist, and an exact sampler.
