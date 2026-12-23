"""Turns SADIE II head measurements into one even grid of directions for every head.

The measurements sit on rings of height up to 15 degrees apart. Using the nearest one is audible as
a jump when a sound moves up or down, and mixing neighbours as they are cancels treble because they
arrive at slightly different times. So size and time are handled apart: sizes are averaged as power and
made into minimum-phase filters, which have no pre-echo, and the time between the ears is averaged
and put back as a delay.

Each head is then made the same on both sides. Real heads are lopsided, by up to 3 dB straight ahead in
this set, which would pull every centred voice to one side for anyone but their owner.

Usage: python3 prepare_heads.py <folder with *_48K_24bit_256tap_FIR_SOFA.sofa> <output folder>
Writes directions.f32 (x front, y left, z up) and head-<name>.s16 ([direction][left, right][256]).
"""
import glob
import json
import os
import sys

import h5py
import numpy as np
from scipy.spatial import ConvexHull

COUNT, TAPS, SIZE, UP = 3000, 256, 512, 16
LEAD = 8   # room for the ripple of a delay that is not a whole number of samples


def grid(count):
    i = np.arange(count) + 0.5
    z = 1 - 2 * i / count
    turn = np.pi * (1 + 5 ** 0.5) * i
    r = np.sqrt(1 - z * z)
    points = np.c_[r * np.cos(turn), r * np.sin(turn), z]
    # Straight ahead, behind, left, right, above and below are where errors are noticed first.
    for axis in np.vstack([np.eye(3), -np.eye(3)]):
        points[np.argmax(points @ axis)] = axis
    side = points[points[:, 1] > 1e-6]
    return np.vstack([points[np.abs(points[:, 1]) <= 1e-6], side, side * [1, -1, 1]])


def lag(s):
    """How much later the left ear is than the right, in samples.

    Taken where the two ears match best below 1.5 kHz, which is what the brain goes by. First arrivals
    are no use for this: the far ear often has several, from both ways round the head.
    """
    low = 1 / (1 + (np.fft.rfftfreq(SIZE, 1 / 48000) / 1500) ** 12)
    match = np.fft.irfft(s[:, 0] * np.conj(s[:, 1]) * low, SIZE * UP)
    reach = 45 * UP   # 0.94 ms, more than any head needs
    return (np.argmax(np.concatenate([match[:, -reach:], match[:, :reach]], 1), 1) - reach) / UP


def minimum_phase(size):
    """The filter with this size at each frequency whose energy comes as early as it can."""
    n = 2 * (size.shape[-1] - 1)
    c = np.fft.irfft(np.log(np.maximum(size, 1e-5)), n)
    c[..., 1:n // 2] *= 2
    c[..., n // 2 + 1:] = 0
    return np.exp(np.fft.rfft(c, n))


def triangles(measured, wanted):
    faces = ConvexHull(measured).simplices
    inverse = np.linalg.inv(measured[faces].transpose(0, 2, 1))
    best, weight = [], []
    for a in range(0, len(wanted), 200):
        g = np.einsum("tij,qj->qti", inverse, wanted[a:a + 200])
        k = np.argmax(g.min(2), 1)
        best.append(k)
        weight.append(np.maximum(g[np.arange(len(k)), k], 0))
    weight = np.concatenate(weight)
    return faces[np.concatenate(best)], weight / weight.sum(1, keepdims=True)


def prepare(path, wanted):
    with h5py.File(path, "r") as h:
        x = h["Data.IR"][()].astype(float)
        p = h["SourcePosition"][()]
        assert h["Data.SamplingRate"][0] == 48000
    a, e = np.radians(p[:, 0]), np.radians(p[:, 1])
    measured = np.c_[np.cos(e) * np.cos(a), np.cos(e) * np.sin(a), np.sin(e)]
    spectra = np.fft.rfft(x, SIZE)
    late = lag(spectra)
    # One bad reading is outvoted by the directions around it.
    late = np.median(late[np.argsort(-(measured @ measured.T), 1)[:, :7]], 1)

    corner, w = triangles(measured, wanted)
    power = np.einsum("qv,qvef->qef", w, np.abs(spectra[corner]) ** 2)
    late = np.einsum("qv,qv->q", w, late[corner])
    # The other ear at the mirrored direction is a second measurement of the same thing.
    mirror = np.argmax(wanted @ (wanted * [1, -1, 1]).T, 1)
    power = (power + power[mirror][:, ::-1]) / 2
    late = (late - late[mirror]) / 2

    y = minimum_phase(np.sqrt(power))
    # The filters lag each other a little already, so only the rest is added.
    late = late - lag(y)
    delay = LEAD + np.c_[np.maximum(late, 0), np.maximum(-late, 0)]
    f = np.fft.rfftfreq(SIZE)
    y = np.fft.irfft(y * np.exp(-2j * np.pi * f * delay[..., None]), SIZE)
    lost = (y[..., TAPS:] ** 2).sum() / (y ** 2).sum()
    y = y[..., :TAPS]
    y[..., -16:] *= np.cos(np.linspace(0, np.pi / 2, 16)) ** 2
    # Every head gets the same energy averaged over all directions, so changing head keeps the loudness.
    y /= np.sqrt((y ** 2).sum(-1).mean())
    return y, lost


def main():
    source, out = sys.argv[1:3]
    os.makedirs(out, exist_ok=True)
    wanted = grid(COUNT)
    wanted.astype("<f4").tofile(os.path.join(out, "directions.f32"))
    info = {"rate": 48000, "taps": TAPS, "directions": len(wanted), "lead": LEAD, "heads": {}}
    for path in sorted(glob.glob(os.path.join(source, "*_48K_24bit_256tap_FIR_SOFA.sofa"))):
        name = os.path.basename(path).split("_")[0]
        y, lost = prepare(path, wanted)
        scale = np.abs(y).max() / 32767
        np.round(y / scale).astype("<i2").tofile(os.path.join(out, f"head-{name}.s16"))
        info["heads"][name] = {"scale": float(scale)}
        db = lambda v: np.round(10 * np.log10((y[np.argmax(wanted @ np.array(v, float))] ** 2).sum(-1)), 1)
        print(name, "front", db([1, 0, 0]), "left", db([0, 1, 0]), "right", db([0, -1, 0]), "up", db([0, 0, 1]),
              f"energy past the end {10 * np.log10(lost):.0f} dB")
    with open(os.path.join(out, "heads.json"), "w") as f:
        json.dump(info, f, indent=2)


main()
