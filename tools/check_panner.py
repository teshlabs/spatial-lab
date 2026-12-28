#!/usr/bin/env python3
"""Holds engine/space/allocentric.h to the EBU ADM Renderer ("ear" on PyPI, the reference of
ITU-R BS.2127).

  tools/check_panner.py <build/panner_tool>   a dense grid of places and sizes on every layout ear
                                             supports; fails over 0.1 dB
  tools/check_panner.py --golden <file>       writes the smaller set engine/tests keeps
"""
import itertools
import random
import subprocess
import sys

import numpy as np
from ear.core import allocentric, bs2051, point_source
from ear.core.objectbased import allo_extent
from ear.core.objectbased.gain_calc import AlloChannelLockHandler

SIZES = [(0, 0, 0), (0.1, 0.1, 0.1), (0.3, 0.3, 0.3), (0.6, 0.6, 0.6), (1, 1, 1), (0.8, 0.1, 0.0), (0.0, 0.0, 0.5)]


class Lock:
    def __init__(self, reach):
        self.maxDistance = reach


def layouts():
    for name in ["0+2+0", "0+5+0", "2+5+0", "4+5+0", "4+5+1", "3+7+0", "4+9+0", "9+10+3", "0+7+0", "4+7+0"]:
        layout = bs2051.get_layout(name).without_lfe
        yield name, layout, allocentric.positions_for_layout(layout)


def rank(layout):
    az = np.array([c.polar_position.azimuth for c in layout.channels])
    el = np.array([c.polar_position.elevation for c in layout.channels])
    order = np.lexsort((az, np.abs(az), el, np.abs(el)))
    out = np.zeros(len(order), dtype=int)
    out[order] = np.arange(len(order))
    return out


def reference(layout, positions, position, size, reach, excluded):
    ex = allocentric.get_excluded(positions, excluded)
    at = np.array(position, dtype=float)
    if reach >= 0:
        at = AlloChannelLockHandler(layout).handle(at, Lock(reach), ex)
    kept = positions[~ex]
    if size == (0, 0, 0):
        gains = point_source.AllocentricPanner(kept).handle(at)
    else:
        gains = allo_extent.get_gains(kept, at, *size)
    full = np.zeros(len(positions))
    full[~ex] = np.nan_to_num(gains)
    return full


def cases(dense):
    rng = random.Random(2127)
    if dense:
        axis = [round(v, 4) for v in np.linspace(-1, 1, 9)]
        places = list(itertools.product(axis, axis, [-1, -0.5, 0, 0.25, 0.5, 0.75, 1]))
    else:
        places = list(itertools.product([-1, 0, 0.3, 1], [-1, -0.2, 0.6, 1], [0, 0.5, 1]))
    places += [tuple(round(rng.uniform(-1, 1), 4) for _ in range(3)) for _ in range(200 if dense else 15)]
    for name, layout, positions in layouts():
        n = len(positions)
        for k, place in enumerate(places):
            for s, size in enumerate(SIZES if dense else [SIZES[0], SIZES[1 + k % 6]]):
                yield name, layout, positions, place, size, -1.0, [False] * n
            # Snap and zones on a share of the places.
            if k % 7 == 0:
                for reach in (0.4, 3.0):
                    yield name, layout, positions, place, (0, 0, 0), reach, [False] * n
                excluded = [bool(p[1] < -0.5) for p in positions]
                yield name, layout, positions, place, (0, 0, 0), -1.0, excluded
                yield name, layout, positions, place, (0.3, 0.3, 0.3), -1.0, [bool(abs(p[0]) == 1 and p[1] == 0) for p in positions]


def line(layout, positions, place, size, reach, excluded):
    speakers = " ".join(f"{v:g}" for p in positions for v in p)
    ranks = " ".join(str(r) for r in rank(layout))
    mask = "".join("1" if e else "0" for e in excluded)
    return f"{len(positions)} {speakers} {ranks} {mask} {' '.join(map(str, place))} {' '.join(map(str, size))} {reach}"


def main():
    golden = len(sys.argv) == 3 and sys.argv[1] == "--golden"
    asked, expected, where = [], [], []
    for name, layout, positions, place, size, reach, excluded in cases(not golden):
        asked.append(line(layout, positions, place, size, reach, excluded))
        expected.append(reference(layout, positions, place, size, reach, excluded))
        where.append(f"{name} at {place} size {size} snap {reach}")
    if golden:
        with open(sys.argv[2], "w") as out:
            for question, gains in zip(asked, expected):
                out.write(question + " " + " ".join(f"{g:.5f}" for g in gains) + "\n")
        print(f"{len(asked)} cases")
        return 0
    got = subprocess.run([sys.argv[1]], input="\n".join(asked) + "\n", capture_output=True, text=True, check=True).stdout.splitlines()
    worst, at = 0.0, ""
    for answer, gains, what in zip(got, expected, where):
        ours = np.array([float(v) for v in answer.split()])
        # In dB where a speaker is heard at all; below -60 dB a difference is compared as a level.
        heard = (gains > 1e-3) | (ours > 1e-3)
        if heard.any():
            apart = np.max(np.abs(20 * np.log10(np.maximum(ours[heard], 1e-6) / np.maximum(gains[heard], 1e-6))))
            if apart > worst:
                worst, at = apart, what
    assert len(got) == len(asked)
    print(f"{len(asked)} places and sizes on {len(list(layouts()))} layouts: furthest from ear {worst:.5f} dB ({at})")
    return 0 if worst <= 0.1 else 1


if __name__ == "__main__":
    sys.exit(main())
