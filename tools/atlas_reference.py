"""Reference values for the distribution atlas (assets/atlas-lib.js).

Every value here is computed independently of the JavaScript: with scipy and
statsmodels where they provide the law, otherwise from the textbook formula
written afresh in Python (convolution sums for the discrete laws built from
independent parts, numerical integration for the Cheriyan law and for
probabilities). tools/check_atlas.js compares the library with this file.

Run:  python tools/atlas_reference.py   (writes tools/atlas_reference.json)
"""
import json
import math
import os

import numpy as np
from scipy import integrate, special, stats
from statsmodels.distributions.copula.api import (ClaytonCopula, FrankCopula, GaussianCopula,
                                                  GumbelCopula, StudentTCopula)

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'atlas_reference.json')
cases = []


def add(what, did, p, pt, value):
    cases.append({'what': what, 'id': did, 'p': p, 'at': list(pt), 'value': float(value)})


def mvn(m1, m2, s1, s2, r):
    return stats.multivariate_normal([m1, m2], [[s1 * s1, r * s1 * s2], [r * s1 * s2, s2 * s2]])


# Parameter sets used besides the defaults (also used by the checker's own tests).
SETS = {
    'normal': [dict(m1=1, m2=-2, s1=2, s2=0.5, r=-0.7), dict(m1=0, m2=0, s1=1, s2=3, r=0.9)],
    'student-t': [dict(m1=1, m2=0, s1=1.5, s2=1, r=-0.4, nu=7), dict(m1=0, m2=0, s1=1, s2=1, r=0.8, nu=12)],
    'cauchy': [dict(m1=0, m2=1, s1=1, s2=2, r=0.5)],
    'ellipse': [dict(a=1, b=3), dict(a=2.5, b=2.5)],
    'mixture': [dict(w=0.3, dx=-2, dy=3, r1=0, r2=0.8), dict(w=0.8, dx=1, dy=1, r1=-0.6, r2=0.6)],
    'lognormal': [dict(m1=0.5, m2=-0.3, s1=0.3, s2=0.6, r=-0.5), dict(m1=0, m2=0, s1=0.8, s2=0.4, r=0.8)],
    'skew-normal': [dict(r=-0.4, a1=-2, a2=4), dict(r=0.7, a1=0, a2=0)],
    'gumbel-exp': [dict(t=1), dict(t=0.2)],
    'marshall-olkin': [dict(l1=0.5, l2=2, l12=1), dict(l1=2, l2=1, l12=0)],
    'freund': [dict(a1=1, a2=2, b1=0.5, b2=3), dict(a1=0.5, a2=0.5, b1=0.5, b2=0.5)],
    'block-basu': [dict(l1=0.5, l2=2, l12=1), dict(l1=2, l2=1, l12=2.5)],
    'mckay': [dict(p=1.5, q=3, a=2), dict(p=4, q=1, a=0.7)],
    'kibble': [dict(al=1, rho=0.8), dict(al=4.5, rho=0.2)],
    'chi-square': [dict(nu=2, rho=0.7), dict(nu=7, rho=0.3)],
    'cheriyan': [dict(t0=0.5, t1=1, t2=3), dict(t0=3, t1=1.5, t2=1.5)],
    'mardia-pareto': [dict(a=5, t1=1, t2=2), dict(a=8, t1=2, t2=0.5)],
    'dirichlet': [dict(a1=1, a2=1, a3=1), dict(a1=1.2, a2=2.5, a3=1.5)],
    'inv-dirichlet': [dict(a1=1.5, a2=3, a3=6), dict(a1=3, a2=1, a3=8)],
    'triangle': [dict(c=2.5)],
    'gumbel-logistic': [dict(m1=1, m2=-1, s1=0.5, s2=2)],
    'normal-gamma': [dict(m0=1, k=0.5, al=4, be=1), dict(m0=-1, k=5, al=2.5, be=3)],
    'fgm': [dict(t=-0.9), dict(t=1)],
    'clayton': [dict(t=0.5), dict(t=6)],
    'frank': [dict(t=-4), dict(t=12)],
    'gumbel-copula': [dict(t=1.3), dict(t=4)],
    'gaussian-copula': [dict(r=-0.5), dict(r=0.9)],
    't-copula': [dict(r=-0.3, nu=6), dict(r=0.8, nu=3)],
    'plackett': [dict(t=0.3), dict(t=15)],
    'amh': [dict(t=-0.8), dict(t=0.95)],
    'bernoulli2': [dict(p11=0.1, p10=0.3, p01=0.4)],
    'trinomial': [dict(n=6, p1=0.5, p2=0.2)],
    'bivariate-binomial': [dict(n=5, p11=0.05, p10=0.4, p01=0.3)],
    'bivariate-poisson': [dict(l1=0.5, l2=1, l12=2), dict(l1=4, l2=2, l12=0)],
    'neg-multinomial': [dict(k=5, p1=0.1, p2=0.3)],
    'bivariate-hypergeometric': [dict(N1=5, N2=15, N3=6, n=12)],
    'bivariate-geometric': [dict(q1=0.6, q2=0.7, q12=0.95)],
    'log-series': [dict(t1=0.1, t2=0.6)],
    'discrete-uniform': [dict(a=2, b=7)],
    'tri-normal': [dict(s1=2, s2=0.5, s3=1, r12=-0.4, r13=0.5, r23=0.1)],
    'tri-t': [dict(s1=1, s2=2, s3=1, r12=0.3, r13=-0.2, r23=0.6, nu=8)],
    'tri-dirichlet': [dict(a1=1, a2=3, a3=2, a4=1.5)],
    'tri-multinomial': [dict(n=6, p1=0.1, p2=0.3, p3=0.4)],
    'tri-poisson': [dict(l1=0.5, l2=2, l3=1, l0=2)],
}
DEFAULTS = {   # the atlas's default parameters, repeated here so this script stands alone
    'normal': dict(m1=0, m2=0, s1=1, s2=1, r=0.5), 'student-t': dict(m1=0, m2=0, s1=1, s2=1, r=0.5, nu=4),
    'cauchy': dict(m1=0, m2=0, s1=1, s2=1, r=0), 'ellipse': dict(a=2, b=1),
    'mixture': dict(w=0.5, dx=3, dy=2, r1=0.5, r2=-0.5), 'lognormal': dict(m1=0, m2=0, s1=0.5, s2=0.5, r=0.5),
    'skew-normal': dict(r=0.3, a1=3, a2=1), 'gumbel-exp': dict(t=0.5), 'marshall-olkin': dict(l1=1, l2=1, l12=0.5),
    'freund': dict(a1=1, a2=1, b1=2, b2=2), 'block-basu': dict(l1=1, l2=1, l12=0.5), 'mckay': dict(p=2, q=2, a=1),
    'kibble': dict(al=2, rho=0.5), 'chi-square': dict(nu=4, rho=0.5), 'cheriyan': dict(t0=1, t1=2, t2=2),
    'mardia-pareto': dict(a=3, t1=1, t2=1), 'dirichlet': dict(a1=2, a2=3, a3=4), 'inv-dirichlet': dict(a1=2, a2=2, a3=5),
    'triangle': dict(c=1), 'gumbel-logistic': dict(m1=0, m2=0, s1=1, s2=1), 'normal-gamma': dict(m0=0, k=2, al=3, be=2),
    'fgm': dict(t=0.6), 'clayton': dict(t=2), 'frank': dict(t=5), 'gumbel-copula': dict(t=2),
    'gaussian-copula': dict(r=0.6), 't-copula': dict(r=0.5, nu=4), 'plackett': dict(t=4), 'amh': dict(t=0.6),
    'bernoulli2': dict(p11=0.4, p10=0.2, p01=0.1), 'trinomial': dict(n=10, p1=0.3, p2=0.4),
    'bivariate-binomial': dict(n=8, p11=0.3, p10=0.2, p01=0.2), 'bivariate-poisson': dict(l1=2, l2=3, l12=1),
    'neg-multinomial': dict(k=3, p1=0.25, p2=0.25), 'bivariate-hypergeometric': dict(N1=10, N2=8, N3=12, n=10),
    'bivariate-geometric': dict(q1=0.8, q2=0.85, q12=0.9), 'log-series': dict(t1=0.3, t2=0.4),
    'discrete-uniform': dict(a=5, b=4),
    'tri-normal': dict(s1=1, s2=1, s3=1, r12=0.5, r13=0.3, r23=0.2),
    'tri-t': dict(s1=1, s2=1, s3=1, r12=0.5, r13=0.3, r23=0.2, nu=5),
    'tri-dirichlet': dict(a1=2, a2=2, a3=3, a4=3), 'tri-multinomial': dict(n=8, p1=0.25, p2=0.25, p3=0.25),
    'tri-poisson': dict(l1=1.5, l2=1.5, l3=1.5, l0=1),
}


def allsets(did):
    return [DEFAULTS[did]] + SETS.get(did, [])


# ---------------- densities written afresh ----------------
def f_normal(x, y, p): return mvn(p['m1'], p['m2'], p['s1'], p['s2'], p['r']).pdf([x, y])


def f_t(x, y, p, nu=None):
    s1, s2, r = p['s1'], p['s2'], p['r']
    return stats.multivariate_t([p['m1'], p['m2']], [[s1 * s1, r * s1 * s2], [r * s1 * s2, s2 * s2]],
                                df=nu or p['nu']).pdf([x, y])


def f_ellipse(x, y, p): return 1 / (math.pi * p['a'] * p['b']) if (x / p['a']) ** 2 + (y / p['b']) ** 2 <= 1 else 0


def f_mixture(x, y, p):
    return p['w'] * mvn(0, 0, 1, 1, p['r1']).pdf([x, y]) + (1 - p['w']) * mvn(p['dx'], p['dy'], 1, 1, p['r2']).pdf([x, y])


def f_lognormal(x, y, p):
    if x <= 0 or y <= 0: return 0
    return mvn(p['m1'], p['m2'], p['s1'], p['s2'], p['r']).pdf([math.log(x), math.log(y)]) / (x * y)


def f_skew(x, y, p): return 2 * mvn(0, 0, 1, 1, p['r']).pdf([x, y]) * stats.norm.cdf(p['a1'] * x + p['a2'] * y)


def f_gumbel_exp(x, y, p):
    t = p['t']
    return ((1 + t * x) * (1 + t * y) - t) * math.exp(-x - y - t * x * y)


def f_mo(x, y, p):     # absolutely continuous part: minus the mixed derivative of the survival function
    l1, l2, l12 = p['l1'], p['l2'], p['l12']
    if x > y: return l2 * (l1 + l12) * math.exp(-(l1 + l12) * x - l2 * y)
    return l1 * (l2 + l12) * math.exp(-l1 * x - (l2 + l12) * y)


def f_freund(x, y, p):
    a1, a2, b1, b2 = p['a1'], p['a2'], p['b1'], p['b2']
    if x < y: return a1 * math.exp(-(a1 + a2) * x) * b2 * math.exp(-b2 * (y - x))
    return a2 * math.exp(-(a1 + a2) * y) * b1 * math.exp(-b1 * (x - y))


def f_bb(x, y, p):
    L = p['l1'] + p['l2'] + p['l12']
    return f_mo(x, y, p) * L / (p['l1'] + p['l2'])


def f_mckay(x, y, p):
    if not 0 < x < y: return 0
    a, pp, q = p['a'], p['p'], p['q']
    return math.exp((pp + q) * math.log(a) - special.gammaln(pp) - special.gammaln(q)
                    + (pp - 1) * math.log(x) + (q - 1) * math.log(y - x) - a * y)


def f_kibble(x, y, al, rho):
    z = 2 * math.sqrt(rho * x * y) / (1 - rho)
    # ive(v, z) = iv(v, z) e^{-z}
    return math.exp((al - 1) / 2 * math.log(x * y / rho) - special.gammaln(al) - math.log(1 - rho)
                    - (x + y) / (1 - rho) + z) * special.ive(al - 1, z)


def f_cheriyan(x, y, p):
    g = lambda u, th: stats.gamma.pdf(u, th)
    v, _ = integrate.quad(lambda u: g(u, p['t0']) * g(x - u, p['t1']) * g(y - u, p['t2']), 0, min(x, y),
                          epsabs=1e-13, epsrel=1e-11, limit=200)
    return v


def f_pareto(x, y, p):
    a, t1, t2 = p['a'], p['t1'], p['t2']
    if x <= t1 or y <= t2: return 0
    return a * (a + 1) / (t1 * t2) * (x / t1 + y / t2 - 1) ** (-(a + 2))


def f_dirichlet(x, y, p): return stats.dirichlet.pdf([x, y, 1 - x - y], [p['a1'], p['a2'], p['a3']])


def f_invdir(x, y, p):
    a1, a2, a3 = p['a1'], p['a2'], p['a3']
    return math.exp(special.gammaln(a1 + a2 + a3) - special.gammaln(a1) - special.gammaln(a2) - special.gammaln(a3)
                    + (a1 - 1) * math.log(x) + (a2 - 1) * math.log(y) - (a1 + a2 + a3) * math.log(1 + x + y))


def f_gl(x, y, p):
    u, v = (x - p['m1']) / p['s1'], (y - p['m2']) / p['s2']
    return 2 * math.exp(-u - v) / (p['s1'] * p['s2'] * (1 + math.exp(-u) + math.exp(-v)) ** 3)


def f_ng(x, y, p):
    return stats.norm.pdf(x, p['m0'], 1 / math.sqrt(p['k'] * y)) * stats.gamma.pdf(y, p['al'], scale=1 / p['be'])


# copulas
def c_fgm(u, v, t): return 1 + t * (1 - 2 * u) * (1 - 2 * v)
def C_fgm(u, v, t): return u * v * (1 + t * (1 - u) * (1 - v))
def c_amh(u, v, t):
    d = 1 - t * (1 - u) * (1 - v)
    return (1 + t * ((1 + u) * (1 + v) - 3) + t * t * (1 - u) * (1 - v)) / d ** 3
def C_amh(u, v, t): return u * v / (1 - t * (1 - u) * (1 - v))
def c_plackett(u, v, t):
    return t * (1 + (t - 1) * (u + v - 2 * u * v)) / ((1 + (t - 1) * (u + v)) ** 2 - 4 * u * v * t * (t - 1)) ** 1.5
def C_plackett(u, v, t):
    s = 1 + (t - 1) * (u + v)
    return (s - math.sqrt(s * s - 4 * u * v * t * (t - 1))) / (2 * (t - 1))


SM = {'clayton': lambda p: ClaytonCopula(theta=p['t']), 'frank': lambda p: FrankCopula(theta=p['t']),
      'gumbel-copula': lambda p: GumbelCopula(theta=p['t']), 'gaussian-copula': lambda p: GaussianCopula(corr=p['r']),
      't-copula': lambda p: StudentTCopula(corr=p['r'], df=p['nu'])}


# discrete laws from independent parts
def pois(k, l): return stats.poisson.pmf(k, l) if l > 0 else float(k == 0)


def pmf_bpois(x, y, p):     # X = Z1 + Z12, Y = Z2 + Z12
    return sum(pois(x - k, p['l1']) * pois(y - k, p['l2']) * pois(k, p['l12']) for k in range(min(x, y) + 1))


def pmf_bbinom(x, y, p):    # n independent trials, each giving (1,1), (1,0), (0,1), (0,0); convolve one trial at a time
    q = {(1, 1): p['p11'], (1, 0): p['p10'], (0, 1): p['p01'], (0, 0): 1 - p['p11'] - p['p10'] - p['p01']}
    dist = {(0, 0): 1.0}
    for _ in range(int(p['n'])):
        nd = {}
        for (a, b), w in dist.items():
            for (da, db), qq in q.items():
                nd[(a + da, b + db)] = nd.get((a + da, b + db), 0) + w * qq
        dist = nd
    return dist.get((x, y), 0.0)


def pmf_negmult(x, y, p):
    k, p1, p2 = p['k'], p['p1'], p['p2']
    return math.exp(special.gammaln(k + x + y) - special.gammaln(k) - special.gammaln(x + 1) - special.gammaln(y + 1)
                    + k * math.log(1 - p1 - p2) + x * math.log(p1) + y * math.log(p2))


def pmf_geom(x, y, p):      # difference the joint survival function P(X >= x, Y >= y)
    S = lambda a, b: p['q1'] ** a * p['q2'] ** b * p['q12'] ** max(a, b)
    return S(x, y) - S(x + 1, y) - S(x, y + 1) + S(x + 1, y + 1)


def pmf_logser(x, y, p):
    if x + y == 0: return 0
    t1, t2 = p['t1'], p['t2']
    return math.exp(special.gammaln(x + y) - special.gammaln(x + 1) - special.gammaln(y + 1)) * t1 ** x * t2 ** y / (-math.log(1 - t1 - t2))


def pmf_tripois(i, j, k, p):
    return sum(pois(i - m, p['l1']) * pois(j - m, p['l2']) * pois(k - m, p['l3']) * pois(m, p['l0'])
               for m in range(min(i, j, k) + 1))


def sig3(p):
    s = [p['s1'], p['s2'], p['s3']]
    r = [[1, p['r12'], p['r13']], [p['r12'], 1, p['r23']], [p['r13'], p['r23'], 1]]
    return np.array([[r[i][j] * s[i] * s[j] for j in range(3)] for i in range(3)])


# ---------------- the evaluation points ----------------
CONT = {
    'normal': (f_normal, lambda p: [(p['m1'], p['m2']), (p['m1'] + p['s1'], p['m2'] - 0.5 * p['s2']), (p['m1'] - 2 * p['s1'], p['m2'] + 1.5 * p['s2'])]),
    'student-t': (f_t, lambda p: [(0, 0), (1, -0.5), (-2.5, 3)]),
    'cauchy': (lambda x, y, p: f_t(x, y, p, 1), lambda p: [(0, 0), (1, -0.5), (-4, 6)]),
    'ellipse': (f_ellipse, lambda p: [(0, 0), (0.3 * p['a'], -0.4 * p['b'])]),
    'mixture': (f_mixture, lambda p: [(0, 0), (1.5, 1), (p['dx'], p['dy'])]),
    'lognormal': (f_lognormal, lambda p: [(1, 1), (0.5, 2), (2.5, 0.8)]),
    'skew-normal': (f_skew, lambda p: [(0, 0), (1, -0.5), (-1, 1.5)]),
    'gumbel-exp': (f_gumbel_exp, lambda p: [(0.1, 0.2), (1, 1), (3, 0.5)]),
    'marshall-olkin': (f_mo, lambda p: [(0.2, 0.7), (1.5, 0.4), (2, 3)]),
    'freund': (f_freund, lambda p: [(0.2, 0.7), (1.5, 0.4), (2, 3)]),
    'block-basu': (f_bb, lambda p: [(0.2, 0.7), (1.5, 0.4), (2, 3)]),
    'mckay': (f_mckay, lambda p: [(0.5, 1.5), (2, 4), (1, 6)]),
    'kibble': (lambda x, y, p: f_kibble(x, y, p['al'], p['rho']), lambda p: [(0.5, 1), (2, 2), (5, 1.5), (12, 9)]),
    'chi-square': (lambda x, y, p: f_kibble(x / 2, y / 2, p['nu'] / 2, p['rho']) / 4, lambda p: [(1, 2), (4, 4), (9, 2.5)]),
    'cheriyan': (f_cheriyan, lambda p: [(1, 2), (3, 3), (6, 1.5)]),
    'mardia-pareto': (f_pareto, lambda p: [(p['t1'] * 1.2, p['t2'] * 1.1), (p['t1'] * 2, p['t2'] * 3)]),
    'dirichlet': (f_dirichlet, lambda p: [(0.2, 0.3), (0.5, 0.1), (0.1, 0.8)]),
    'inv-dirichlet': (f_invdir, lambda p: [(0.5, 0.5), (1, 2), (3, 0.2)]),
    'triangle': (lambda x, y, p: 2 / p['c'] ** 2 if 0 < x < y < p['c'] else 0, lambda p: [(0.2 * p['c'], 0.6 * p['c']), (0.6 * p['c'], 0.2 * p['c'])]),
    'gumbel-logistic': (f_gl, lambda p: [(0, 0), (1, -1), (-2, 3)]),
    'normal-gamma': (f_ng, lambda p: [(p['m0'], 1), (p['m0'] + 0.7, 2.2), (p['m0'] - 1, 0.4)]),
}
COPS = {'fgm': (c_fgm, C_fgm), 'amh': (c_amh, C_amh), 'plackett': (c_plackett, C_plackett)}
COP_PTS = [(0.2, 0.3), (0.5, 0.5), (0.9, 0.15), (0.75, 0.8)]

DISC = {
    'bernoulli2': (lambda x, y, p: {(1, 1): p['p11'], (1, 0): p['p10'], (0, 1): p['p01'], (0, 0): 1 - p['p11'] - p['p10'] - p['p01']}[(x, y)],
                   lambda p: [(0, 0), (1, 0), (0, 1), (1, 1)]),
    'trinomial': (lambda x, y, p: stats.multinomial.pmf([x, y, p['n'] - x - y], p['n'], [p['p1'], p['p2'], 1 - p['p1'] - p['p2']]),
                  lambda p: [(2, 3), (0, 0), (3, 4), (1, p['n'] - 1)]),
    'bivariate-binomial': (pmf_bbinom, lambda p: [(0, 0), (2, 3), (4, 4), (p['n'], 1)]),
    'bivariate-poisson': (pmf_bpois, lambda p: [(0, 0), (2, 3), (5, 1), (4, 7)]),
    'neg-multinomial': (pmf_negmult, lambda p: [(0, 0), (1, 2), (4, 3)]),
    'bivariate-hypergeometric': (lambda x, y, p: stats.multivariate_hypergeom.pmf([x, y, p['n'] - x - y], [p['N1'], p['N2'], p['N3']], p['n']),
                                 lambda p: [(3, 3), (5, 2), (0, 4)]),
    'bivariate-geometric': (pmf_geom, lambda p: [(0, 0), (2, 2), (1, 4), (5, 3)]),
    'log-series': (pmf_logser, lambda p: [(1, 0), (0, 1), (2, 3), (5, 1)]),
    'discrete-uniform': (lambda x, y, p: 1 / ((p['a'] + 1) * (p['b'] + 1)), lambda p: [(0, 0), (2, 1)]),
}

for did, (f, pts) in CONT.items():
    for p in allsets(did):
        for pt in pts(p):
            add('pdf', did, p, pt, f(pt[0], pt[1], p))
for did in list(COPS) + list(SM):
    for p in allsets(did):
        for u, v in COP_PTS:
            if did in COPS:
                c, C = COPS[did]
                add('pdf', did, p, (u, v), c(u, v, p['t']))
                add('cdf', did, p, (u, v), C(u, v, p['t']))
            else:
                cop = SM[did](p)
                add('pdf', did, p, (u, v), cop.pdf(np.array([u, v])))
                if did != 't-copula':
                    add('cdf', did, p, (u, v), cop.cdf(np.array([u, v])))
for did, (f, pts) in DISC.items():
    for p in allsets(did):
        for pt in pts(p):
            add('pmf', did, p, pt, f(pt[0], pt[1], p))

# Kendall's tau and Spearman's rho of the copulas: statsmodels where it has them, else by integrating the
# copula numerically (tau = 4 E[C(U,V)] - 1 = 4∫∫C c - 1, rho_S = 12∫∫C - 3).
def dbl(fn): return integrate.dblquad(lambda v, u: fn(u, v), 0, 1, 0, 1, epsabs=1e-11, epsrel=1e-10)[0]


for did in ['clayton', 'gumbel-copula', 'gaussian-copula']:
    for p in allsets(did):
        add('tau', did, p, (), SM[did](p).tau())
for p in allsets('frank'):     # Debye function by quadrature (statsmodels is slightly off for negative theta)
    a = abs(p['t'])
    D1 = integrate.quad(lambda x: x / math.expm1(x), 0, a, epsabs=1e-14, epsrel=1e-13)[0] / a
    add('tau', 'frank', p, (), math.copysign(1 - 4 / a * (1 - D1), p['t']))
for p in allsets('t-copula'):
    add('tau', 't-copula', p, (), 2 / math.pi * math.asin(p['r']))     # same as for every elliptical copula
for did in ['fgm', 'amh']:
    c, C = COPS[did]
    for p in allsets(did):
        add('tau', did, p, (), 4 * dbl(lambda u, v: C(u, v, p['t']) * c(u, v, p['t'])) - 1)
for did in ['fgm', 'plackett']:
    c, C = COPS[did]
    for p in allsets(did):
        add('rhoS', did, p, (), 12 * dbl(lambda u, v: C(u, v, p['t'])) - 3)
for p in allsets('gaussian-copula'):
    add('rhoS', 'gaussian-copula', p, (), 12 * dbl(lambda u, v: GaussianCopula(corr=p['r']).cdf(np.array([u, v])) * 1.0) - 3)

# Trivariate densities and probabilities
for p in allsets('tri-normal'):
    for pt in [(0, 0, 0), (0.5, -0.3, 1), (-1, 1, -0.5)]:
        add('pdf3', 'tri-normal', p, pt, stats.multivariate_normal(np.zeros(3), sig3(p)).pdf(pt))
for p in allsets('tri-t'):
    for pt in [(0, 0, 0), (0.5, -0.3, 1), (-2, 1.5, -0.5)]:
        add('pdf3', 'tri-t', p, pt, stats.multivariate_t(np.zeros(3), sig3(p), df=p['nu']).pdf(pt))
for p in allsets('tri-dirichlet'):
    for pt in [(0.2, 0.2, 0.3), (0.1, 0.5, 0.2), (0.4, 0.1, 0.1)]:
        a = [p['a1'], p['a2'], p['a3'], p['a4']]
        add('pdf3', 'tri-dirichlet', p, pt, stats.dirichlet.pdf([pt[0], pt[1], pt[2], 1 - sum(pt)], a))
for p in allsets('tri-multinomial'):
    for pt in [(2, 2, 2), (0, 1, 3), (1, 0, 0)]:
        pr = [p['p1'], p['p2'], p['p3'], 1 - p['p1'] - p['p2'] - p['p3']]
        add('pmf3', 'tri-multinomial', p, pt, stats.multinomial.pmf(list(pt) + [p['n'] - sum(pt)], p['n'], pr))
for p in allsets('tri-poisson'):
    for pt in [(0, 0, 0), (2, 3, 1), (4, 2, 5)]:
        add('pmf3', 'tri-poisson', p, pt, pmf_tripois(*pt, p))

# Probabilities of regions: rectangles, X + Y <= t and X <= Y
probs = []


def addprob(did, p, region, value): probs.append({'id': did, 'p': p, 'region': region, 'value': float(value)})


for p in allsets('normal'):
    m = mvn(p['m1'], p['m2'], p['s1'], p['s2'], p['r'])
    a, b, c, d = p['m1'] - p['s1'], p['m1'] + 0.5 * p['s1'], p['m2'] - 2 * p['s2'], p['m2'] + p['s2']
    rect = m.cdf([b, d]) - m.cdf([a, d]) - m.cdf([b, c]) + m.cdf([a, c])
    addprob('normal', p, {'type': 'rect', 'a': a, 'b': b, 'c': c, 'd': d}, rect)
    t = p['m1'] + p['m2'] + 0.7
    sd = math.sqrt(p['s1'] ** 2 + p['s2'] ** 2 + 2 * p['r'] * p['s1'] * p['s2'])
    addprob('normal', p, {'type': 'sum', 't': t}, stats.norm.cdf(0.7 / sd))
for p in allsets('dirichlet'):
    addprob('dirichlet', p, {'type': 'xley'}, integrate.dblquad(lambda y, x: f_dirichlet(x, y, p), 0, 0.5, lambda x: x, lambda x: 1 - x, epsabs=1e-11)[0])
    addprob('dirichlet', p, {'type': 'rect', 'a': 0.1, 'b': 0.4, 'c': 0.2, 'd': 0.5},
            integrate.dblquad(lambda y, x: f_dirichlet(x, y, p) if x + y < 1 else 0, 0.1, 0.4, 0.2, 0.5, epsabs=1e-11)[0])
for p in allsets('gumbel-exp'):     # P(X > a, Y > b) is the survival function e^{-a-b-θab}
    a, b = 0.5, 1.2
    addprob('gumbel-exp', p, {'type': 'rect', 'a': a, 'b': 1e9, 'c': b, 'd': 1e9}, math.exp(-a - b - p['t'] * a * b))
for p in allsets('marshall-olkin'):   # includes the line x = y: P(X > a, Y > b) = exp(-l1 a - l2 b - l12 max(a,b))
    a, b = 0.4, 0.9
    addprob('marshall-olkin', p, {'type': 'rect', 'a': a, 'b': 1e9, 'c': b, 'd': 1e9},
            math.exp(-p['l1'] * a - p['l2'] * b - p['l12'] * max(a, b)))
    L = p['l1'] + p['l2'] + p['l12']
    addprob('marshall-olkin', p, {'type': 'xley'}, (p['l1'] + p['l12']) / L)     # P(X <= Y) = P(E1 or E12 first)
for p in allsets('bivariate-poisson'):
    addprob('bivariate-poisson', p, {'type': 'sum', 't': 4}, sum(pmf_bpois(x, y, p) for x in range(5) for y in range(5 - x)))
    addprob('bivariate-poisson', p, {'type': 'xley'}, sum(pmf_bpois(x, y, p) for x in range(60) for y in range(x, 60)))
for did in ['clayton', 'gaussian-copula']:
    for p in allsets(did):
        cop = SM[did](p)
        C = lambda u, v: float(cop.cdf(np.array([u, v])))
        a, b, c, d = 0.2, 0.7, 0.1, 0.6
        addprob(did, p, {'type': 'rect', 'a': a, 'b': b, 'c': c, 'd': d}, C(b, d) - C(a, d) - C(b, c) + C(a, c))
for p in allsets('trinomial'):
    n = p['n']
    addprob('trinomial', p, {'type': 'xley'}, sum(DISC['trinomial'][0](x, y, p) for x in range(n + 1) for y in range(x, n + 1 - x)))

# ---------------- Phase 2 (December 2026) ----------------
# Densities that are derivatives of a distribution, survival or copula function are differentiated
# symbolically with sympy here, so they do not share the hand-written formulas of the library.
import sympy as sp

SETS.update({
    'pearson2': [dict(s1=2, s2=0.5, r=-0.6, m=1), dict(s1=1, s2=1.5, r=0.8, m=5.5)],
    'pearson7': [dict(s1=1.5, s2=1, r=-0.3, m=5), dict(s1=1, s2=2, r=0.7, m=2.5)],
    'laplace2': [dict(s1=2, s2=0.5, r=-0.7), dict(s1=1, s2=1.5, r=0)],
    'skew-t': [dict(r=-0.4, a1=-2, a2=4, nu=10), dict(r=0.6, a1=0, a2=0, nu=5)],
    'gumbel-exp2': [dict(t=-1), dict(t=0.25)],
    'gumbel-exp3': [dict(m=1.3), dict(m=4)],
    'hougaard-weibull': [dict(b1=1, b2=1, s1=1, s2=1, dl=0.7), dict(b1=3, b2=1.2, s1=2, s2=0.7, dl=0.3)],
    'lomax2': [dict(a=3, t1=1, t2=2), dict(a=8, t1=2, t2=0.5)],
    'olkin-liu': [dict(a=1, b=1, c=2), dict(a=4, b=1.5, c=5)],
    'arnold-strauss': [dict(t=0.2), dict(t=6)],
    'normal-conditionals': [dict(c=0.5), dict(c=9)],
    'fgm-normal': [dict(t=-1), dict(t=0.3)],
    'bev-logistic': [dict(m=1.2), dict(m=4)],
    'bev-mixed': [dict(t=0.2), dict(t=1)],
    'joe': [dict(t=1.3), dict(t=6)],
    'galambos': [dict(t=0.4), dict(t=4)],
    'husler-reiss': [dict(l=0.5), dict(l=4)],
    'gumbel-barnett': [dict(t=0.1), dict(t=1)],
    'clayton-survival': [dict(t=0.5), dict(t=6)],
    'gumbel-survival': [dict(t=1.3), dict(t=4)],
    'huang-kotz': [dict(t=-0.25, q=2), dict(t=0.9, q=1)],
    'dirichlet-multinomial': [dict(n=5, a1=0.5, a2=0.5, a3=0.5), dict(n=20, a1=6, a2=2, a3=4)],
    'zip2': [dict(w=0.6, l1=0.5, l2=3, l12=0), dict(w=0.05, l1=4, l2=1, l12=2)],
    'diag-inflated': [dict(l1=1, l2=1, l12=0, w=0.5, th=3), dict(l1=3, l2=0.5, l12=1.5, w=0.1, th=0.4)],
    'binomial-thinning': [dict(n=5, p=0.2, q=0.9), dict(n=25, p=0.9, q=0.15)],
    'poisson-thinning': [dict(l=1, q=0.8), dict(l=12, q=0.1)],
    'tri-lognormal': [dict(s1=0.6, s2=0.3, s3=0.5, r12=-0.4, r13=0.5, r23=0.1)],
    'tri-clayton': [dict(t=0.5)],
    'tri-fgm': [dict(t12=-0.4, t13=0.2, t23=0.2, t123=0.15)],
    'tri-gamma': [dict(a1=1, a2=3, a3=1.5, a0=2.5)],
    'tri-neg-multinomial': [dict(k=6, p1=0.05, p2=0.2, p3=0.1)],
    'tri-hypergeometric': [dict(N1=3, N2=10, N3=4, N4=2, n=12)],
})
DEFAULTS.update({
    'pearson2': dict(s1=1, s2=1, r=0.5, m=2), 'pearson7': dict(s1=1, s2=1, r=0.5, m=3.5), 'laplace2': dict(s1=1, s2=1, r=0.5),
    'skew-t': dict(r=0.3, a1=3, a2=1, nu=6), 'gumbel-exp2': dict(t=0.6), 'gumbel-exp3': dict(m=2),
    'hougaard-weibull': dict(b1=1.5, b2=2, s1=1, s2=1, dl=0.5), 'lomax2': dict(a=5, t1=1, t2=1), 'olkin-liu': dict(a=2, b=3, c=2.5),
    'arnold-strauss': dict(t=1), 'normal-conditionals': dict(c=3), 'fgm-normal': dict(t=0.8), 'bev-logistic': dict(m=2), 'bev-mixed': dict(t=0.7),
    'joe': dict(t=2.5), 'galambos': dict(t=1.5), 'husler-reiss': dict(l=1.5), 'gumbel-barnett': dict(t=0.6), 'clayton-survival': dict(t=2),
    'gumbel-survival': dict(t=2), 'huang-kotz': dict(t=0.5, q=1.5),
    'dirichlet-multinomial': dict(n=10, a1=2, a2=3, a3=2), 'zip2': dict(w=0.3, l1=2, l2=1.5, l12=1),
    'diag-inflated': dict(l1=2, l2=1.5, l12=1, w=0.25, th=1.5), 'binomial-thinning': dict(n=12, p=0.6, q=0.5), 'poisson-thinning': dict(l=5, q=0.4),
    'tri-lognormal': dict(s1=0.4, s2=0.4, s3=0.4, r12=0.5, r13=0.3, r23=0.2), 'tri-clayton': dict(t=1), 'tri-fgm': dict(t12=0.5, t13=0.3, t23=0.2, t123=0),
    'tri-gamma': dict(a1=2, a2=2, a3=2, a0=1.5), 'tri-neg-multinomial': dict(k=3, p1=0.15, p2=0.15, p3=0.15),
    'tri-hypergeometric': dict(N1=6, N2=8, N3=5, N4=9, n=10),
})

X_, Y_, Z_, T_ = sp.symbols('x y z t', positive=True)


def mixed(expr, *v):        # the mixed partial derivative, as a fast numerical function
    return sp.lambdify(v, sp.diff(expr, *v), 'mpmath')


def num(f): return lambda *a: float(f(*a))


def ell_q(x, y, p):
    u, v = x / p['s1'], y / p['s2']
    return (u * u - 2 * p['r'] * u * v + v * v) / (1 - p['r'] ** 2)


def f_pearson2(x, y, p):
    q = ell_q(x, y, p)
    return 0.0 if q >= 1 else p['m'] / (math.pi * p['s1'] * p['s2'] * math.sqrt(1 - p['r'] ** 2)) * (1 - q) ** (p['m'] - 1)


def f_pearson7(x, y, p):    # a bivariate t with nu = 2m - 2 and scale matrix Sigma / nu
    nu = 2 * p['m'] - 2
    S = np.array([[p['s1'] ** 2, p['r'] * p['s1'] * p['s2']], [p['r'] * p['s1'] * p['s2'], p['s2'] ** 2]]) / nu
    return stats.multivariate_t([0, 0], S, df=nu).pdf([x, y])


def f_laplace2(x, y, p):
    return special.k0(math.sqrt(2 * ell_q(x, y, p))) / (math.pi * p['s1'] * p['s2'] * math.sqrt(1 - p['r'] ** 2))


def f_skewt(x, y, p):
    nu, r = p['nu'], p['r']
    q = (x * x - 2 * r * x * y + y * y) / (1 - r * r)
    t2 = stats.multivariate_t([0, 0], [[1, r], [r, 1]], df=nu).pdf([x, y])
    return 2 * t2 * stats.t.cdf((p['a1'] * x + p['a2'] * y) * math.sqrt((nu + 2) / (q + nu)), nu + 2)


# survival functions; the density is the mixed second derivative
_m, _th = sp.symbols('m theta', positive=True)
S_g3 = sp.exp(-(X_ ** _m + Y_ ** _m) ** (1 / _m))
d_g3 = sp.lambdify((X_, Y_, _m), sp.diff(S_g3, X_, Y_), 'mpmath')
b1_, b2_, s1_, s2_, dl_ = sp.symbols('b1 b2 s1 s2 dl', positive=True)
S_hw = sp.exp(-(((X_ / s1_) ** b1_) ** (1 / dl_) + ((Y_ / s2_) ** b2_) ** (1 / dl_)) ** dl_)
d_hw = sp.lambdify((X_, Y_, b1_, b2_, s1_, s2_, dl_), sp.diff(S_hw, X_, Y_), 'mpmath')
xr, yr = sp.symbols('xr yr', real=True)
F_bl = sp.exp(-(sp.exp(-_m * xr) + sp.exp(-_m * yr)) ** (1 / _m))
d_bl = sp.lambdify((xr, yr, _m), sp.diff(F_bl, xr, yr), 'mpmath')
_t = sp.Symbol('th', real=True)
F_bm = sp.exp(-sp.exp(-xr) - sp.exp(-yr) + _t / (sp.exp(xr) + sp.exp(yr)))
d_bm = sp.lambdify((xr, yr, _t), sp.diff(F_bm, xr, yr), 'mpmath')


def f_olkin(x, y, p):
    a, b, c = p['a'], p['b'], p['c']
    lB = special.gammaln(a) + special.gammaln(b) + special.gammaln(c) - special.gammaln(a + b + c)
    return math.exp((a - 1) * math.log(x) + (b - 1) * math.log(y) + (b + c - 1) * math.log(1 - x) + (a + c - 1) * math.log(1 - y)
                    - (a + b + c) * math.log(1 - x * y) - lB)


def as_k(t):     # 1 / integral of e^{-x}/(1 + t x), via the exponential integral E1
    return 1.0 if t == 0 else t / (math.exp(1 / t) * special.exp1(1 / t))


def nc_k(c): return 1 / (math.sqrt(2 * math.pi) * integrate.quad(lambda x: math.exp(-x * x / 2) / math.sqrt(1 + c * x * x), -np.inf, np.inf, epsabs=1e-14)[0])


CONT.update({
    'pearson2': (f_pearson2, lambda p: [(0, 0), (0.3 * p['s1'], -0.2 * p['s2']), (-0.5 * p['s1'], -0.4 * p['s2'])]),
    'pearson7': (f_pearson7, lambda p: [(0, 0), (1, -0.5), (-2.5, 3)]),
    'laplace2': (f_laplace2, lambda p: [(0.05, 0.02), (1, -0.5), (-2.5, 3)]),
    'skew-t': (f_skewt, lambda p: [(0, 0), (1, -0.5), (-1.5, 2.5), (4, 3)]),
    'gumbel-exp2': (lambda x, y, p: math.exp(-x - y) * (1 + p['t'] * (2 * math.exp(-x) - 1) * (2 * math.exp(-y) - 1)), lambda p: [(0.1, 0.2), (1, 1), (3, 0.5)]),
    'gumbel-exp3': (lambda x, y, p: float(d_g3(x, y, p['m'])), lambda p: [(0.1, 0.2), (1, 1), (3, 0.5)]),
    'hougaard-weibull': (lambda x, y, p: float(d_hw(x, y, p['b1'], p['b2'], p['s1'], p['s2'], p['dl'])), lambda p: [(0.3, 0.4), (1, 1), (1.8, 0.6)]),
    'lomax2': (lambda x, y, p: p['a'] * (p['a'] + 1) / (p['t1'] * p['t2']) * (1 + x / p['t1'] + y / p['t2']) ** (-p['a'] - 2), lambda p: [(0.1, 0.2), (1, 1), (3, 0.5)]),
    'olkin-liu': (f_olkin, lambda p: [(0.2, 0.3), (0.5, 0.5), (0.9, 0.15), (0.8, 0.85)]),
    'arnold-strauss': (lambda x, y, p: as_k(p['t']) * math.exp(-x - y - p['t'] * x * y), lambda p: [(0.1, 0.2), (1, 1), (3, 0.5)]),
    'normal-conditionals': (lambda x, y, p: nc_k(p['c']) * math.exp(-(x * x + y * y + p['c'] * x * x * y * y) / 2), lambda p: [(0, 0), (1, -0.5), (-2, 0.3)]),
    'fgm-normal': (lambda x, y, p: stats.norm.pdf(x) * stats.norm.pdf(y) * (1 + p['t'] * (2 * stats.norm.cdf(x) - 1) * (2 * stats.norm.cdf(y) - 1)), lambda p: [(0, 0), (1, -0.5), (-2, 1.3)]),
    'bev-logistic': (lambda x, y, p: float(d_bl(x, y, p['m'])), lambda p: [(0, 0), (1, 2), (-1, 0.5), (4, 3)]),
    'bev-mixed': (lambda x, y, p: float(d_bm(x, y, p['t'])), lambda p: [(0, 0), (1, 2), (-1, 0.5), (4, 3)]),
})
for did in ['pearson2', 'pearson7', 'laplace2', 'skew-t', 'gumbel-exp2', 'gumbel-exp3', 'hougaard-weibull', 'lomax2', 'olkin-liu',
            'arnold-strauss', 'normal-conditionals', 'fgm-normal', 'bev-logistic', 'bev-mixed']:
    f, pts = CONT[did]
    for p in allsets(did):
        for pt in pts(p):
            add('pdf', did, p, pt, f(pt[0], pt[1], p))

# copulas: C written out, c = d2C/du dv by sympy
U_, V_ = sp.symbols('u v', positive=True)
_q = sp.Symbol('q', positive=True)
xu, yv = -sp.log(U_), -sp.log(V_)
CEXPR = {
    'joe': (1 - ((1 - U_) ** _th + (1 - V_) ** _th - (1 - U_) ** _th * (1 - V_) ** _th) ** (1 / _th), ('t',)),
    'galambos': (U_ * V_ * sp.exp((xu ** -_th + yv ** -_th) ** (-1 / _th)), ('t',)),
    'husler-reiss': (sp.exp(-xu * (sp.erf((1 / _th + _th / 2 * sp.log(xu / yv)) / sp.sqrt(2)) + 1) / 2
                            - yv * (sp.erf((1 / _th + _th / 2 * sp.log(yv / xu)) / sp.sqrt(2)) + 1) / 2), ('l',)),
    'gumbel-barnett': (U_ * V_ * sp.exp(-_th * sp.log(U_) * sp.log(V_)), ('t',)),
    'clayton-survival': (U_ + V_ - 1 + ((1 - U_) ** -_th + (1 - V_) ** -_th - 1) ** (-1 / _th), ('t',)),
    'gumbel-survival': (U_ + V_ - 1 + sp.exp(-((-sp.log(1 - U_)) ** _th + (-sp.log(1 - V_)) ** _th) ** (1 / _th)), ('t',)),
    'huang-kotz': (U_ * V_ * (1 + _t * (1 - U_ ** _q) * (1 - V_ ** _q)), ('t', 'q')),
}
CFUN = {}
for did, (expr, keys) in CEXPR.items():
    syms = (_t, _q) if did == 'huang-kotz' else (_th,)
    Cf = sp.lambdify((U_, V_) + syms, expr, 'mpmath')
    cf = sp.lambdify((U_, V_) + syms, sp.diff(expr, U_, V_), 'mpmath')
    CFUN[did] = (lambda Cf, keys: lambda u, v, p: float(Cf(u, v, *[p[k] for k in keys])))(Cf, keys), \
                (lambda cf, keys: lambda u, v, p: float(cf(u, v, *[p[k] for k in keys])))(cf, keys)
    for p in allsets(did):
        C, c = CFUN[did]
        for u, v in COP_PTS:
            add('pdf', did, p, (u, v), c(u, v, p))
            add('cdf', did, p, (u, v), C(u, v, p))

# Kendall's tau = 4 E[C(U, V)] - 1 and Spearman's rho = 12 ∫∫C - 3, by integrating numerically
for did in ['joe', 'gumbel-barnett']:
    C, c = CFUN[did]
    for p in allsets(did):
        add('tau', did, p, (), 4 * dbl(lambda u, v: C(u, v, p) * c(u, v, p)) - 1)
for did in ['galambos', 'husler-reiss', 'gumbel-barnett', 'huang-kotz']:
    C, c = CFUN[did]
    for p in allsets(did):
        add('rhoS', did, p, (), 12 * dbl(lambda u, v: C(u, v, p)) - 3)
for did, key in [('gumbel-exp3', 'm'), ('bev-logistic', 'm')]:
    for p in allsets(did):
        add('tau', did, p, (), GumbelCopula(theta=p[key]).tau())
for p in allsets('hougaard-weibull'):
    add('tau', 'hougaard-weibull', p, (), GumbelCopula(theta=1 / p['dl']).tau())
for p in allsets('bev-mixed'):     # its copula: C(u, v) = exp(-(x + y) + θxy/(x + y)), x = -ln u, y = -ln v
    Cm = sp.exp(-(xu + yv) + _t * xu * yv / (xu + yv))
    Cf, cf = sp.lambdify((U_, V_), Cm.subs(_t, p['t']), 'mpmath'), sp.lambdify((U_, V_), sp.diff(Cm.subs(_t, p['t']), U_, V_), 'mpmath')
    add('tau', 'bev-mixed', p, (), 4 * dbl(lambda u, v: float(Cf(u, v)) * float(cf(u, v))) - 1)
for did in ['clayton-survival']:
    for p in allsets(did):
        add('tau', did, p, (), ClaytonCopula(theta=p['t']).tau())

# discrete laws
DISC.update({
    'dirichlet-multinomial': (lambda x, y, p: stats.dirichlet_multinomial.pmf([x, y, p['n'] - x - y], [p['a1'], p['a2'], p['a3']], p['n']),
                              lambda p: [(0, 0), (2, 3), (p['n'] - 1, 1), (1, p['n'] - 2)]),
    'zip2': (lambda x, y, p: (1 - p['w']) * pmf_bpois(x, y, p) + (p['w'] if x == y == 0 else 0), lambda p: [(0, 0), (1, 0), (2, 3), (4, 1)]),
    'diag-inflated': (lambda x, y, p: (1 - p['w']) * pmf_bpois(x, y, p) + (p['w'] * stats.poisson.pmf(x, p['th']) if x == y else 0),
                      lambda p: [(0, 0), (2, 2), (3, 1), (1, 4)]),
    'binomial-thinning': (lambda x, y, p: stats.binom.pmf(x, p['n'], p['p']) * stats.binom.pmf(y, x, p['q']), lambda p: [(0, 0), (3, 1), (p['n'], 2), (4, 4)]),
    'poisson-thinning': (lambda x, y, p: stats.poisson.pmf(x, p['l']) * stats.binom.pmf(y, x, p['q']), lambda p: [(0, 0), (3, 1), (6, 2), (4, 4)]),
})
for did in ['dirichlet-multinomial', 'zip2', 'diag-inflated', 'binomial-thinning', 'poisson-thinning']:
    f, pts = DISC[did]
    for p in allsets(did):
        for pt in pts(p):
            add('pmf', did, p, pt, f(pt[0], pt[1], p))

# trivariate laws
for p in allsets('tri-lognormal'):
    for pt in [(1, 1, 1), (0.6, 1.4, 0.9), (2, 0.7, 1.2)]:
        add('pdf3', 'tri-lognormal', p, pt, stats.multivariate_normal(np.zeros(3), sig3(p)).pdf(np.log(pt)) / (pt[0] * pt[1] * pt[2]))
W_ = sp.Symbol('w', positive=True)
C3 = (U_ ** -_th + V_ ** -_th + W_ ** -_th - 2) ** (-1 / _th)
c3 = sp.lambdify((U_, V_, W_, _th), sp.diff(C3, U_, V_, W_), 'mpmath')
for p in allsets('tri-clayton'):
    for pt in [(0.2, 0.3, 0.4), (0.5, 0.5, 0.5), (0.9, 0.15, 0.6)]:
        add('pdf3', 'tri-clayton', p, pt, float(c3(*pt, p['t'])))
for p in allsets('tri-fgm'):
    for pt in [(0.2, 0.3, 0.4), (0.5, 0.1, 0.9), (0.9, 0.15, 0.6)]:
        a, b, c = [1 - 2 * v for v in pt]
        add('pdf3', 'tri-fgm', p, pt, 1 + p['t12'] * a * b + p['t13'] * a * c + p['t23'] * b * c + p['t123'] * a * b * c)
for p in allsets('tri-gamma'):
    for pt in [(1, 2, 1.5), (3, 2.5, 4), (0.5, 5, 2)]:
        g = lambda t: stats.gamma.pdf(t, p['a0']) * stats.gamma.pdf(pt[0] - t, p['a1']) * stats.gamma.pdf(pt[1] - t, p['a2']) * stats.gamma.pdf(pt[2] - t, p['a3'])
        add('pdf3', 'tri-gamma', p, pt, integrate.quad(g, 0, min(pt), epsabs=1e-15, epsrel=1e-13, limit=200)[0])
for p in allsets('tri-neg-multinomial'):
    p0 = 1 - p['p1'] - p['p2'] - p['p3']
    for pt in [(0, 0, 0), (1, 2, 0), (3, 1, 2)]:     # written as a product of negative binomial and multinomial parts
        s = sum(pt)
        nb = stats.nbinom.pmf(s, p['k'], p0)
        mult = stats.multinomial.pmf(list(pt), s, [p['p1'] / (1 - p0), p['p2'] / (1 - p0), p['p3'] / (1 - p0)]) if s else 1.0
        add('pmf3', 'tri-neg-multinomial', p, pt, nb * mult)
for p in allsets('tri-hypergeometric'):
    for pt in [(2, 3, 2), (1, 4, 1), (0, 5, 3)]:
        add('pmf3', 'tri-hypergeometric', p, pt, stats.multivariate_hypergeom.pmf(list(pt) + [p['n'] - sum(pt)], [p['N1'], p['N2'], p['N3'], p['N4']], p['n']))

# probabilities of regions for some of the phase 2 laws
for p in allsets('lomax2'):      # P(X > a, Y > b) = (1 + a/θ1 + b/θ2)^(-a)
    a, b = 0.5, 1.2
    addprob('lomax2', p, {'type': 'rect', 'a': a, 'b': 1e9, 'c': b, 'd': 1e9}, (1 + a / p['t1'] + b / p['t2']) ** (-p['a']))
for p in allsets('gumbel-exp3'):
    a, b = 0.4, 0.9
    addprob('gumbel-exp3', p, {'type': 'rect', 'a': a, 'b': 1e9, 'c': b, 'd': 1e9}, math.exp(-(a ** p['m'] + b ** p['m']) ** (1 / p['m'])))
for p in allsets('bev-logistic'):   # P(X <= a, Y <= b) = F(a, b)
    a, b = 1.0, 0.3
    addprob('bev-logistic', p, {'type': 'rect', 'a': -1e9, 'b': a, 'c': -1e9, 'd': b}, math.exp(-(math.exp(-p['m'] * a) + math.exp(-p['m'] * b)) ** (1 / p['m'])))
for p in allsets('bev-mixed'):
    a, b = 1.0, 0.3
    addprob('bev-mixed', p, {'type': 'rect', 'a': -1e9, 'b': a, 'c': -1e9, 'd': b}, math.exp(-math.exp(-a) - math.exp(-b) + p['t'] / (math.exp(a) + math.exp(b))))
for p in allsets('arnold-strauss'):
    f = CONT['arnold-strauss'][0]
    addprob('arnold-strauss', p, {'type': 'sum', 't': 1.5}, integrate.dblquad(lambda y, x: f(x, y, p), 0, 1.5, 0, lambda x: 1.5 - x, epsabs=1e-12)[0])
for p in allsets('pearson2'):     # a rectangle well inside the ellipse, where the density is smooth
    f = CONT['pearson2'][0]
    a, b, c, d = -0.3 * p['s1'], 0.2 * p['s1'], -0.2 * p['s2'], 0.3 * p['s2']
    addprob('pearson2', p, {'type': 'rect', 'a': a, 'b': b, 'c': c, 'd': d}, integrate.dblquad(lambda y, x: f(x, y, p), a, b, c, d, epsabs=1e-12, epsrel=1e-11)[0])
for did in ['joe', 'galambos', 'huang-kotz']:
    C = CFUN[did][0]
    for p in allsets(did):
        a, b, c, d = 0.2, 0.7, 0.1, 0.6
        addprob(did, p, {'type': 'rect', 'a': a, 'b': b, 'c': c, 'd': d}, C(b, d, p) - C(a, d, p) - C(b, c, p) + C(a, c, p))
for p in allsets('dirichlet-multinomial'):
    f = DISC['dirichlet-multinomial'][0]
    n = p['n']
    addprob('dirichlet-multinomial', p, {'type': 'xley'}, sum(f(x, y, p) for x in range(n + 1) for y in range(x, n + 1 - x)))
for p in allsets('zip2'):
    f = DISC['zip2'][0]
    addprob('zip2', p, {'type': 'sum', 't': 3}, sum(f(x, y, p) for x in range(4) for y in range(4 - x)))

# Fitting: bivariate normal MLE and Mardia's measures on a fixed data set
rs = np.random.default_rng(20261217)
xy = rs.multivariate_normal([10, 20], [[4, 2.4], [2.4, 9]], size=40)
xy[:5] += np.array([[6, -1], [-5, 7], [4, 4], [-3, -6], [7, 0]])     # a few awkward points so the tests have work to do
xy = np.round(xy, 2)
X, Y = xy[:, 0], xy[:, 1]
n = len(X)
Z = xy - xy.mean(axis=0)
Smle = Z.T @ Z / n
G = Z @ np.linalg.inv(Smle) @ Z.T
b1 = float((G ** 3).sum() / n ** 2)
b2 = float((np.diag(G) ** 2).sum() / n)
skew = n * b1 / 6
kz = (b2 - 8) / math.sqrt(64 / n)
fit = {'x': X.tolist(), 'y': Y.tolist(), 'm1': X.mean(), 'm2': Y.mean(), 's1': X.std(), 's2': Y.std(),
       'r': float(np.corrcoef(X, Y)[0, 1]), 'b1': b1, 'b2': b2, 'skewStat': skew, 'pSkew': float(stats.chi2.sf(skew, 4)),
       'kurtZ': kz, 'pKurt': float(2 * stats.norm.sf(abs(kz)))}
cnt = np.random.default_rng(7)
z0, z1, z2 = cnt.poisson(1.5, 60), cnt.poisson(2, 60), cnt.poisson(1, 60)
cx, cy = (z0 + z1).tolist(), (z0 + z2).tolist()
cov = float(np.cov(cx, cy, ddof=1)[0, 1])
pois_fit = {'x': cx, 'y': cy, 'l12': cov, 'l1': float(np.mean(cx)) - cov, 'l2': float(np.mean(cy)) - cov}

json.dump({'note': 'Written by tools/atlas_reference.py; do not edit by hand.', 'sets': SETS, 'cases': cases,
           'probs': probs, 'fitNormal': fit, 'fitPoisson2': pois_fit},
          open(OUT, 'w'), indent=0, sort_keys=True)
print('%d point values, %d probabilities, written to %s' % (len(cases), len(probs), OUT))
