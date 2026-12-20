#!/usr/bin/env python3
"""Draw the rejection and acceptance regions of a test, from a one-line spec in the page.

A practical that tests a hypothesis shows, in its Result, the null distribution of its
statistic with the critical region shaded, the critical value(s) marked, and the value the
calculation found. The figure is written from a comment placed where it should go:

    <!-- rr dist=z tail=two crit=1.96 stat=3.33 name=Z part=(a) -->

and is rewritten whole after that comment each time this runs, so the drawing can never
drift from its numbers. The spec keys:

    dist   z | t | chi2 | f | binom | wilcoxon | mannwhitney | dw
    df     degrees of freedom (t, chi2); df1, df2 (f); n (binom, wilcoxon); n1, n2 (mannwhitney)
    tail   two | right | left (default two)
    alpha  level of significance (default 0.05)
    crit   the critical value(s) the page uses, from its table: one number, or lo,hi for a
           two-tailed chi2 test. For the continuous laws it is checked against the exact
           quantile (it may differ only by the table's rounding); for the exact discrete laws
           (binom, wilcoxon, mannwhitney) it is the table value: reject when the statistic is
           at most crit (or at least its mirror image); omit it for binom to have it found.
    stat   the value of the statistic found in the Calculation (as the page prints it)
    stats  instead of stat, several values on the same law, as name:value pairs separated by
           commas (the effects of a factorial, all tested on F with the same df)
    name   the statistic's symbol (Z, t, χ², F, S, W⁺, U₁, d); part  a label such as (a)
    dl, du Durbin-Watson bounds (dist=dw)

The decision drawn (reject or do not reject) comes from comparing stat with crit here; the
caption states it, so a page whose Result says otherwise is caught by reading the two side by
side. Pure Python (no scipy), so it runs in the build:

    python3 tools/rejection_regions.py           # check: fail if any figure is out of date
    python3 tools/rejection_regions.py --apply   # rewrite the figures
"""
import hashlib
import math
import pathlib
import re
import shlex
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
PAGES = sorted(list(ROOT.glob("statistics/*/practical.html")) + list(ROOT.glob("data-science/*/lab.html")))
SPEC = re.compile(r'<!-- rr ([^>]*?) -->(\n\s*<figure class="rr"[^>]*>.*?</figure>)?', re.S)

W, H = 440, 210            # the drawing's own units; it scales to the column
L, R, TOP, BASE = 22, 418, 34, 160


# ---------------- special functions (pure Python) ----------------
def _betacf(a, b, x):
    tiny, qab, qap, qam = 1e-300, a + b, a + 1, a - 1
    c, d = 1.0, 1 - qab * x / qap
    d = 1 / (d if abs(d) > tiny else tiny)
    h = d
    for m in range(1, 400):
        m2 = 2 * m
        aa = m * (b - m) * x / ((qam + m2) * (a + m2))
        d = 1 + aa * d; d = 1 / (d if abs(d) > tiny else tiny)
        c = 1 + aa / c; c = c if abs(c) > tiny else tiny
        h *= d * c
        aa = -(a + m) * (qab + m) * x / ((a + m2) * (qap + m2))
        d = 1 + aa * d; d = 1 / (d if abs(d) > tiny else tiny)
        c = 1 + aa / c; c = c if abs(c) > tiny else tiny
        dl = d * c; h *= dl
        if abs(dl - 1) < 1e-15:
            break
    return h


def betainc(a, b, x):           # regularised incomplete beta I_x(a, b)
    if x <= 0: return 0.0
    if x >= 1: return 1.0
    lb = math.lgamma(a + b) - math.lgamma(a) - math.lgamma(b) + a * math.log(x) + b * math.log1p(-x)
    if x < (a + 1) / (a + b + 2):
        return math.exp(lb) * _betacf(a, b, x) / a
    return 1 - math.exp(lb) * _betacf(b, a, 1 - x) / b


def gammainc(a, x):             # regularised lower incomplete gamma P(a, x)
    if x <= 0: return 0.0
    if x < a + 1:
        s = t = 1 / a; k = a
        for _ in range(1000):
            k += 1; t *= x / k; s += t
            if t < s * 1e-16: break
        return s * math.exp(-x + a * math.log(x) - math.lgamma(a))
    tiny = 1e-300
    b = x + 1 - a; c = 1 / tiny; d = 1 / b; h = d
    for i in range(1, 1000):
        an = -i * (i - a); b += 2
        d = an * d + b; d = 1 / (d if abs(d) > tiny else tiny)
        c = b + an / c; c = c if abs(c) > tiny else tiny
        dl = d * c; h *= dl
        if abs(dl - 1) < 1e-15: break
    return 1 - math.exp(-x + a * math.log(x) - math.lgamma(a)) * h


class Law:
    def __init__(self, kind, **k):
        self.kind, self.k = kind, k

    def pdf(self, x):
        k = self.k
        if self.kind == "z":
            return math.exp(-x * x / 2) / math.sqrt(2 * math.pi)
        if self.kind == "t":
            v = k["df"]
            return math.exp(math.lgamma((v + 1) / 2) - math.lgamma(v / 2) - 0.5 * math.log(v * math.pi) - (v + 1) / 2 * math.log1p(x * x / v))
        if x <= 0:
            return 0.0
        if self.kind == "chi2":
            v = k["df"]
            return math.exp((v / 2 - 1) * math.log(x) - x / 2 - v / 2 * math.log(2) - math.lgamma(v / 2))
        a, b = k["df1"], k["df2"]             # F
        return math.exp(math.lgamma((a + b) / 2) - math.lgamma(a / 2) - math.lgamma(b / 2) + a / 2 * math.log(a / b)
                        + (a / 2 - 1) * math.log(x) - (a + b) / 2 * math.log1p(a * x / b))

    def cdf(self, x):
        k = self.k
        if self.kind == "z":
            return 0.5 * math.erfc(-x / math.sqrt(2))
        if self.kind == "t":
            v = k["df"]; p = 0.5 * betainc(v / 2, 0.5, v / (v + x * x))
            return p if x < 0 else 1 - p
        if x <= 0:
            return 0.0
        if self.kind == "chi2":
            return gammainc(k["df"] / 2, x / 2)
        a, b = k["df1"], k["df2"]
        return betainc(a / 2, b / 2, a * x / (a * x + b))

    def ppf(self, q):
        lo, hi = (-60.0, 60.0) if self.kind in ("z", "t") else (0.0, 1e4)
        for _ in range(200):
            mid = (lo + hi) / 2
            if self.cdf(mid) < q: lo = mid
            else: hi = mid
        return (lo + hi) / 2


def exact_pmf(spec):
    d = spec["dist"]
    if d == "binom":
        n = int(spec["n"])
        return {s: math.comb(n, s) / 2 ** n for s in range(n + 1)}
    if d == "wilcoxon":          # W+ for n untied differences: subsets of the ranks 1..n
        n = int(spec["n"]); cnt = [1] + [0] * (n * (n + 1) // 2)
        for r in range(1, n + 1):
            for s in range(len(cnt) - 1, r - 1, -1):
                cnt[s] += cnt[s - r]
        return {s: c / 2 ** n for s, c in enumerate(cnt)}
    n1, n2 = int(spec["n1"]), int(spec["n2"])    # Mann-Whitney U1: f(i, j, u) = f(i-1, j, u-j) + f(i, j-1, u)
    f = {(0, j): {0: 1} for j in range(n2 + 1)}
    for i in range(1, n1 + 1):
        f[(i, 0)] = {0: 1}
        for j in range(1, n2 + 1):
            out = dict(f[(i, j - 1)])
            for u, c in f[(i - 1, j)].items():
                out[u + j] = out.get(u + j, 0) + c
            f[(i, j)] = out
    tot = math.comb(n1 + n2, n1)
    return {u: c / tot for u, c in sorted(f[(n1, n2)].items())}


# ---------------- drawing ----------------
def fmt(v):
    s = ("%.3f" % v).rstrip("0").rstrip(".")
    return s.replace("-", "−")


def esc(s): return s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")


def text(x, y, s, cls, anchor="middle"):
    return '<text x="%.1f" y="%.1f" class="%s" text-anchor="%s">%s</text>' % (x, y, cls, anchor, esc(s))


def continuous(spec):
    d, tail, alpha = spec["dist"], spec.get("tail", "two"), float(spec.get("alpha", 0.05))
    law = Law(d, **{k: float(spec[k]) for k in ("df", "df1", "df2") if k in spec})
    many = parse_stats(spec) if "stats" in spec else None
    stat = many[0][1] if many else float(spec["stat"].replace("−", "-"))
    crits = [float(c) for c in spec["crit"].replace("−", "-").split(",")]
    # the table's critical value(s) against the exact quantile(s)
    if tail == "two":
        exact = [law.ppf(alpha / 2), law.ppf(1 - alpha / 2)]
        if d in ("z", "t"):
            crits = [-abs(crits[0]), abs(crits[0])]
    elif tail == "right":
        exact = [law.ppf(1 - alpha)]
    else:
        exact = [law.ppf(alpha)]
    for c, e in zip(crits, exact):
        if abs(c - e) > 0.006 * max(1, abs(e)) + 0.006:
            raise ValueError("critical value %s does not match the exact %.4f for %s" % (c, e, spec["raw"]))
    if d in ("z", "t"):       # wide enough to show both tails beyond the critical values
        hi = max(4.0, abs(crits[-1]) * 1.4)
        lo = -hi
    else:
        lo, hi = 0.0, max(law.ppf(0.998), crits[-1] * 1.25)
        if d == "f":           # F has a long tail: keep the acceptance region wide enough to read
            hi = min(hi, crits[-1] * 2.2)
    sx = lambda x: L + (x - lo) / (hi - lo) * (R - L)
    xs = [lo + (hi - lo) * i / 240 for i in range(241)]
    ys = [law.pdf(x) if not (d != "z" and d != "t" and x <= 0) else 0 for x in xs]
    top = max(ys[1:])
    sy = lambda y: BASE - min(y, top * 1.02) / top * (BASE - TOP)
    pts = [(sx(x), sy(y)) for x, y in zip(xs, ys)]

    def area(a, b):           # the filled region under the curve between a and b
        seg = [(sx(x), sy(law.pdf(x) if x > 0 or d in ("z", "t") else 0)) for x in [a + (b - a) * i / 80 for i in range(81)]]
        return "M%.1f,%d " % (seg[0][0], BASE) + " ".join("L%.1f,%.1f" % p for p in seg) + " L%.1f,%d Z" % (seg[-1][0], BASE)

    if tail == "two":
        rej, acc = [(lo, crits[0]), (crits[1], hi)], (crits[0], crits[1])
        reject = stat <= crits[0] or stat >= crits[1]
        tail_txt = "α/2 = %s" % fmt(alpha / 2)
    elif tail == "right":
        rej, acc = [(crits[0], hi)], (lo, crits[0])
        reject = stat >= crits[0]
        tail_txt = "α = %s" % fmt(alpha)
    else:
        rej, acc = [(lo, crits[0])], (crits[0], hi)
        reject = stat <= crits[0]
        tail_txt = "α = %s" % fmt(alpha)
    out = ['<path class="rr-acc" d="%s"/>' % area(*acc)]
    out += ['<path class="rr-rej" d="%s"/>' % area(a, b) for a, b in rej]
    out.append('<path class="rr-curve" d="M%s"/>' % " L".join("%.1f,%.1f" % p for p in pts))
    out.append('<line class="rr-axis" x1="%d" y1="%d" x2="%d" y2="%d"/>' % (L, BASE, R, BASE))
    for c in crits:
        out.append('<line class="rr-crit" x1="%.1f" y1="%d" x2="%.1f" y2="%d"/>' % (sx(c), TOP - 6, sx(c), BASE + 4))
        out.append(text(sx(c), BASE + 17, fmt(c), "rr-t rr-t-crit"))
    # region labels
    a0, a1 = sx(max(acc[0], lo)), sx(min(acc[1], hi))
    ax = (a0 + a1) / 2
    so = sx(stat) if lo <= stat <= hi and not many else None
    if so is not None and abs(so - ax) < 66:
        # the observed line would cross the label: centre it in the wider part
        left, right = so - a0, a1 - so
        ax = (a0 + so) / 2 if left > right else (so + a1) / 2
        ax = max(ax, so + 64) if right >= left else min(ax, so - 64)
    ax = max(L + 62, min(R - 62, ax))
    # drawn last, so its halo sits over any marker line that crosses it
    acc_label = [text(ax, BASE - 22, "Acceptance region", "rr-t rr-t-acc"),
                 text(ax, BASE - 8, "(do not reject H₀)", "rr-t rr-t-acc rr-small")]
    for a, b in rej:
        at_left = a == lo
        x = L + 2 if at_left else R - 2
        out.append(text(x, TOP - 14, "Rejection region", "rr-t rr-t-rej", "start" if at_left else "end"))
        out.append(text(x, TOP, tail_txt, "rr-t rr-t-rej rr-small", "start" if at_left else "end"))
    if many:                   # several statistics on one law (the effects of a factorial)
        is_rej = lambda v: (v <= crits[0] or v >= crits[1]) if tail == "two" else v >= crits[0] if tail == "right" else v <= crits[0]
        out += observed_many(many, lo, hi, sx) + acc_label
        out.append(text(W / 2, H - 8, axis_name(spec), "rr-t rr-small"))
        return out, [(n, v, spec_val, is_rej(v)) for n, v, spec_val in many], crits
    # the observed value
    name = spec.get("name", "")
    label = "%s = %s" % (name, spec["stat"].replace("-", "−")) if name else spec["stat"]
    if lo <= stat <= hi:
        x = sx(stat)
        out.append('<line class="rr-obs" x1="%.1f" y1="%d" x2="%.1f" y2="%d"/>' % (x, TOP + 22, x, BASE))
        out.append('<path class="rr-obs-mark" d="M%.1f,%d l-6,10 h12 Z"/>' % (x, BASE + 1))
        anchor = "start" if x < L + 60 else "end" if x > R - 60 else "middle"
        out.append(text(x, TOP + 16, label, "rr-t rr-t-obs", anchor))
    else:                      # off the scale: an arrow at the edge
        right = stat > hi
        x = R if right else L
        out.append('<path class="rr-obs-mark" d="M%.1f,%d l%d,-7 v14 Z"/>' % (x + (6 if right else -6), BASE - 40, -10 if right else 10))
        out.append(text(x - (8 if right else -8), BASE - 52, label + (" →" if right else ""), "rr-t rr-t-obs", "end" if right else "start"))
    out += acc_label
    out.append(text(W / 2, H - 8, axis_name(spec), "rr-t rr-small"))
    return out, reject, crits


def parse_stats(spec):
    """stats=A:635.25,B:210.58 -> [(name, value, as printed)]"""
    out = []
    for item in spec["stats"].split(","):
        n, _, v = item.rpartition(":")
        out.append((n, float(v.replace("−", "-")), v.replace("-", "−")))
    return out


def observed_many(many, lo, hi, sx):
    """Markers for several observed values: those close together share one label; those off the
    scale share one arrow."""
    out, inside, beyond = [], sorted((sx(v), n) for n, v, _ in many if lo <= v <= hi), [n for n, v, _ in many if v > hi]
    groups = []
    for x, n in inside:
        if groups and x - groups[-1][-1][0] < 30:
            groups[-1].append((x, n))
        else:
            groups.append([(x, n)])
    for i, g in enumerate(groups):
        x = sum(p[0] for p in g) / len(g)
        y = TOP + 16 + (18 if i % 2 else 0)
        for px, _ in g:
            out.append('<line class="rr-obs" x1="%.1f" y1="%d" x2="%.1f" y2="%d"/>' % (px, y + 6, px, BASE))
            out.append('<path class="rr-obs-mark" d="M%.1f,%d l-5,9 h10 Z"/>' % (px, BASE + 1))
        anchor = "start" if x < L + 50 else "end" if x > R - 50 else "middle"
        names = [p[1] for p in g]
        lab = ", ".join(names) if len(", ".join(names)) <= 20 else "%s and %d more" % (names[0], len(names) - 1)
        out.append(text(x, y, lab, "rr-t rr-t-obs", anchor))
    if beyond:
        out.append('<path class="rr-obs-mark" d="M%.1f,%d l-10,-7 v14 Z"/>' % (R + 6, BASE - 40))
        lines, cur = [], ""
        for n in beyond:
            cur2 = (cur + ", " + n) if cur else n
            if len(cur2) > 16 and cur:
                lines.append(cur + ","); cur = n
            else:
                cur = cur2
        lines.append(cur + " →")
        for k, ln in enumerate(lines):
            out.append(text(R - 8, BASE - 52 - 16 * (len(lines) - 1 - k), ln, "rr-t rr-t-obs", "end"))
    return out


def axis_name(spec):
    d = spec["dist"]
    if d == "z": return "standard normal curve N(0, 1)"
    if d == "t": return "t distribution, %s df" % spec["df"]
    if d == "chi2": return "χ² distribution, %s df" % spec["df"]
    if d == "f": return "F distribution, (%s, %s) df" % (spec["df1"], spec["df2"])
    if d == "binom": return "number of + signs when H₀ is true: B(%s, 0.5)" % spec["n"]
    if d == "wilcoxon": return "W⁺ when H₀ is true, n = %s" % spec["n"]
    if d == "mannwhitney": return "U₁ when H₀ is true, n₁ = %s, n₂ = %s" % (spec["n1"], spec["n2"])
    return ""


def discrete(spec):
    pmf, alpha, tail = exact_pmf(spec), float(spec.get("alpha", 0.05)), spec.get("tail", "two")
    ks = sorted(pmf); top = ks[-1]
    if "crit" in spec:
        c = int(spec["crit"])
    else:                       # largest c with P(S <= c) <= alpha/2 (two-tailed) or alpha
        a, c, cum = alpha / 2 if tail == "two" else alpha, -1, 0
        for k in ks:
            cum += pmf[k]
            if cum <= a + 1e-12: c = k
            else: break
    hi_c = top - c              # the laws are symmetric
    lower = sum(v for k, v in pmf.items() if k <= c)
    stat = float(spec["stat"])
    rejected = (lambda k: k <= c or k >= hi_c) if tail == "two" else (lambda k: k <= c) if tail == "left" else (lambda k: k >= hi_c)
    reject = rejected(stat)
    pmax = max(pmf.values())
    bw = (R - L) / (top + 1)
    sx = lambda k: L + (k + 0.5) * bw
    out = []
    for k in ks:
        h = pmf[k] / pmax * (BASE - TOP - 22)
        out.append('<rect class="%s" x="%.1f" y="%.1f" width="%.1f" height="%.1f"/>' % (
            "rr-bar-rej" if rejected(k) else "rr-bar-acc", sx(k) - bw * 0.42, BASE - h, bw * 0.84, h))
    out.append('<line class="rr-axis" x1="%d" y1="%d" x2="%d" y2="%d"/>' % (L, BASE, R, BASE))
    step = max(1, round((top + 1) / 10))
    for k in ks:
        if k % step == 0 or k == top:
            out.append(text(sx(k), BASE + 17, str(k), "rr-t rr-small"))
    edges = [c + 0.5] + ([hi_c - 0.5] if tail == "two" else [])
    for e in edges:
        x = L + (e + 0.5) * bw
        out.append('<line class="rr-crit" x1="%.1f" y1="%d" x2="%.1f" y2="%d"/>' % (x, TOP - 6, x, BASE + 4))
    out.append(text(W / 2, TOP - 14, "Rejection: %s ≤ %d%s" % (spec.get("name", "S"), c, " or ≥ %d" % hi_c if tail == "two" else ""), "rr-t rr-t-rej"))
    out.append(text(W / 2, TOP, "(exact probability %s%s)" % (fmt(lower), " in each tail" if tail == "two" else ""), "rr-t rr-t-rej rr-small"))
    x = sx(stat)
    out.append('<path class="rr-obs-mark" d="M%.1f,%d l-6,10 h12 Z"/>' % (x, BASE + 22))
    lab = "%s = %s" % (spec.get("name", "S"), spec["stat"])
    anchor = "start" if x < L + 60 else "end" if x > R - 60 else "middle"
    out.append(text(x, BASE + 44, lab, "rr-t rr-t-obs", anchor))
    out.append(text(W / 2, H + 18, axis_name(spec), "rr-t rr-small"))
    return out, reject, [c, hi_c]


def durbin_watson(spec):
    dl, du, stat = float(spec["dl"]), float(spec["du"]), float(spec["stat"])
    sx = lambda x: L + x / 4 * (R - L)
    zones = [(0, dl, "rr-rej", "Reject H₀", "positive autocorrelation"), (dl, du, "rr-mid", "No decision", ""),
             (du, 4 - du, "rr-acc", "Do not reject H₀", "no autocorrelation"), (4 - du, 4 - dl, "rr-mid", "No decision", ""),
             (4 - dl, 4, "rr-rej", "Reject H₀", "negative autocorrelation")]
    out = []
    for a, b, cls, t1, t2 in zones:
        out.append('<rect class="%s" x="%.1f" y="%d" width="%.1f" height="%d"/>' % (cls, sx(a), TOP + 40, sx(b) - sx(a), BASE - TOP - 40))
        if b - a > 0.6:
            out.append(text(sx((a + b) / 2), TOP + 70, t1, "rr-t " + ("rr-t-acc" if cls == "rr-acc" else "rr-t-rej")))
            out.append(text(sx((a + b) / 2), TOP + 86, t2, "rr-t rr-small"))
    out.append('<line class="rr-axis" x1="%d" y1="%d" x2="%d" y2="%d"/>' % (L, BASE, R, BASE))
    for v in (0, dl, du, 2, 4 - du, 4 - dl, 4):
        out.append('<line class="rr-crit" x1="%.1f" y1="%d" x2="%.1f" y2="%d"/>' % (sx(v), TOP + 36, sx(v), BASE + 4))
    ticks = [(0, "0"), (dl, fmt(dl)), (du, fmt(du)), (2, "2"), (4 - du, fmt(4 - du)), (4 - dl, fmt(4 - dl)), (4, "4")]
    for i, (v, s) in enumerate(ticks):
        out.append(text(sx(v), BASE + 17 + (12 if i in (2, 4) else 0), s, "rr-t rr-small"))
    x = sx(stat)
    out.append('<line class="rr-obs" x1="%.1f" y1="%d" x2="%.1f" y2="%d"/>' % (x, TOP + 22, x, BASE))
    out.append(text(x, TOP + 16, "d = %s" % spec["stat"], "rr-t rr-t-obs", "start" if x < L + 60 else "end" if x > R - 60 else "middle"))
    reject = stat < dl or stat > 4 - dl
    nodec = (dl <= stat <= du) or (4 - du <= stat <= 4 - dl)
    return out, ("nodecision" if nodec else reject), None


def figure(raw):
    spec = {"raw": raw}
    for tok in shlex.split(raw):
        k, _, v = tok.partition("=")
        spec[k] = v
    d = spec["dist"]
    if d in ("z", "t", "chi2", "f"):
        body, reject, crits = continuous(spec)
        height = H
    elif d == "dw":
        body, reject, crits = durbin_watson(spec)
        height = H
    else:
        body, reject, crits = discrete(spec)
        height = H + 26
    part = spec.get("part", "")
    if isinstance(reject, list):           # several statistics
        name = spec.get("name", "")
        rej = ["%s (%s)" % (n, p) for n, _, p, r in reject if r]
        acc = ["%s (%s)" % (n, p) for n, _, p, r in reject if not r]
        cap = ""
        if rej: cap += "In the rejection region (reject H₀): %s. " % ", ".join(rej)
        if acc: cap += "In the acceptance region (do not reject H₀): %s." % ", ".join(acc)
        cap = (part + " " + cap).strip()
        uid = "rr-" + hashlib.sha1(raw.encode()).hexdigest()[:8]
        svg = ('<svg viewBox="0 0 %d %d" role="img" aria-labelledby="%s"><title id="%s">%s</title>%s</svg>'
               % (W, height, uid, uid, esc(axis_name(spec) + ". " + cap), "".join(body)))
        return '<figure class="rr">%s<figcaption>%s</figcaption></figure>' % (svg, esc(cap)), \
            "/".join(("R:" if r else "a:") + n for n, _, _, r in reject)
    stat = spec["stat"].replace("-", "−")
    name = spec.get("name", "")
    if reject == "nodecision":
        cap = "%s = %s falls between the bounds: the test gives no decision." % (name, stat)
    elif d == "dw":
        cap = "%s = %s falls in the %s region: %s." % (name, stat, "rejection" if reject else "acceptance",
                                                       "reject H₀" if reject else "do not reject H₀")
    else:
        cap = "%s = %s falls in the %s region: %s." % (name, stat, "rejection" if reject else "acceptance",
                                                       "reject H₀" if reject else "do not reject H₀")
    if part:
        cap = part + " " + cap
    uid = "rr-" + hashlib.sha1(raw.encode()).hexdigest()[:8]
    svg = ('<svg viewBox="0 0 %d %d" role="img" aria-labelledby="%s"><title id="%s">%s</title>%s</svg>'
           % (W, height, uid, uid, esc(axis_name(spec) + ". " + cap), "".join(body)))
    return '<figure class="rr">%s<figcaption>%s</figcaption></figure>' % (svg, esc(cap)), reject


def process(page, apply):
    s = page.read_text()
    found = []

    def one(m):
        fig, reject = figure(m.group(1))
        found.append((m.group(1), reject))
        return "<!-- rr %s -->\n  %s" % (m.group(1), fig)
    new = SPEC.sub(one, s)
    changed = new != s
    if changed and apply:
        page.write_text(new)
    return found, changed


def main():
    apply = "--apply" in sys.argv[1:]
    verbose = "-v" in sys.argv[1:]
    stale, total = [], 0
    for p in PAGES:
        found, changed = process(p, apply)
        total += len(found)
        if changed: stale.append(p.relative_to(ROOT))
        if verbose:
            for raw, rej in found:
                print("%-60s %s  %s" % (p.relative_to(ROOT), rej if isinstance(rej, str) else {True: "REJECT", False: "accept", "nodecision": "no decision"}[rej], raw))
    if stale and not apply:
        print("rejection-region figures out of date (run with --apply):", *stale)
        sys.exit(1)
    print("%d rejection-region figures%s" % (total, ", %d pages rewritten" % len(stale) if apply and stale else ", all up to date"))


if __name__ == "__main__":
    main()
