"""Choose statistically unusual Crash shares in the Default view."""

from collections import defaultdict
from dataclasses import dataclass
from math import exp, inf, lgamma, log, log1p

from crash_import.site_rows import CASUALTY_BIT, INVOLVED, PARKING_BIT, Location, SiteRows

FACTS = (
    "pedestrian",
    "cyclist",
    "motorcycle",
    "heavy-vehicle",
    "animal",
    "rear-end",
    "single-vehicle",
    "side-impact",
    "sideswipe",
    "head-on",
    "overnight",
    "morning",
    "afternoon",
    "evening",
    "casualty",
)
type Standout = tuple[str, int, int, float]


@dataclass(slots=True)
class _Test:
    location: int
    fact: int
    count: int
    total: int
    rest_share: float
    p_value: float


def build_standout(rows: SiteRows, ordered: list[Location]) -> dict[int, Standout]:
    municipalities: defaultdict[str, list[int]] = defaultdict(lambda: [0] * (len(FACTS) + 1))
    locations: list[list[int]] = []
    for location in ordered:
        counts = _fact_counts(rows.groups[location])
        locations.append(counts)
        municipality = municipalities[rows.names[location][0]]
        for i, count in enumerate(counts):
            municipality[i] += count

    tests: list[_Test] = []
    for index, (point, counts) in enumerate(zip(ordered, locations, strict=True)):
        total = counts[-1]
        municipality = municipalities[rows.names[point][0]]
        rest_total = municipality[-1] - total
        if total < 10 or rest_total < 1000:
            continue
        for fact, count in enumerate(counts[:-1]):
            rest_share = (municipality[fact] - count) / rest_total
            tests.append(
                _Test(index, fact, count, total, rest_share, _upper_tail(count, total, rest_share))
            )

    # Correct across all 15 tests at every eligible Location, before applying the effect size.
    cut = max(
        (
            p
            for rank, p in enumerate(sorted(t.p_value for t in tests), 1)
            if p <= 0.01 * rank / len(tests)
        ),
        default=0.0,
    )
    chosen: dict[int, Standout] = {}
    ratios: dict[int, float] = {}
    for test in tests:
        if test.p_value > cut or test.count < 5:
            continue
        here = test.count / test.total
        rest = test.rest_share
        if here < 1.5 * rest - 1e-12 and here - rest < 0.15 - 1e-12:
            continue
        ratio = here / rest if rest else inf
        if ratio > ratios.get(test.location, 0):
            ratios[test.location] = ratio
            chosen[test.location] = (FACTS[test.fact], test.count, test.total, round(rest, 5))
    return chosen


def _fact_counts(groups: dict[int, int]) -> list[int]:
    counts = [0] * (len(FACTS) + 1)
    for code, count in groups.items():
        if code & PARKING_BIT:
            continue
        counts[-1] += count
        for i in range(len(INVOLVED)):
            if code & (1 << (9 + i)):
                counts[i] += count
        crash_type = (code >> 5) & 7
        if crash_type < 5:
            counts[5 + crash_type] += count
        counts[10 + ((code >> 3) & 3)] += count
        if code & CASUALTY_BIT:
            counts[14] += count
    return counts


def _upper_tail(k: int, n: int, p: float) -> float:
    """P(X >= k) for X distributed as Binomial(n, p)."""
    if k == 0 or p >= 1:
        return 1.0
    if p == 0:
        return 0.0

    log_p, log_q = log(p), log1p(-p)
    log_factorial_n = lgamma(n + 1)
    mode = n * p
    tail = 0.0
    for x in range(k, n + 1):
        term = exp(
            log_factorial_n - lgamma(x + 1) - lgamma(n - x + 1) + x * log_p + (n - x) * log_q
        )
        tail += term
        if x > mode and term < tail * 1e-16:
            break
    return min(1.0, tail)
