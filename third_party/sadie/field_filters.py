"""Filters that take the 16-channel sound field to two ears, from the same heads as the direct filters.

The room, the echoes and any sound beyond the voice pool go through the field, so it has to start at
the same sample and sound like the same head. For each frequency the filters are the least-squares fit
to the measured directions, which are spread evenly enough that the fit is a weighted sum over them.
Above 2 kHz third order cannot follow the phase, which would cost treble, so only the size is matched
there and the phase carries on from the bin below (Schorkhuber, Zaunschirm and Holdrich, "Binaural
rendering of Ambisonic signals via magnitude least squares", DAGA 2018).

Usage: python3 field_filters.py
Reads head-<name>.s16 beside this file and writes field-<name>.f32: [left, right][16 channels, ACN
order, SN3D scale][256 taps] as 32-bit floats.
"""
import json
import os

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
TAPS, SIZE, RATE, MATCH_PHASE_UP_TO = 256, 512, 48000, 2000
# Samples of delay the carried phase assumes: about the middle of the two ears' arrival times. Less
# leaves more of the response before time zero, where it has to be thrown away.
PHASE_DELAY = 16


def channels(d):
    """The 16 gains the engine encodes a direction with (engine/space/encode.h)."""
    x, y, z = d[:, 0], d[:, 1], d[:, 2]
    a, b, c, e = np.sqrt([3, 5 / 8, 15, 3 / 8])
    return np.stack([
        np.ones_like(x), y, z, x,
        a * x * y, a * y * z, 0.5 * (3 * z * z - 1), a * x * z, 0.5 * a * (x * x - y * y),
        b * y * (3 * x * x - y * y), c * x * y * z, e * y * (5 * z * z - 1), 0.5 * z * (5 * z * z - 3),
        e * x * (5 * z * z - 1), 0.5 * c * z * (x * x - y * y), b * x * (x * x - 3 * y * y)], 1)


def fit(h, y):
    """h is [direction, ear, tap]. Returns [ear, channel, tap]."""
    measured = np.fft.rfft(h, SIZE)
    order = np.repeat([0, 1, 2, 3], [1, 3, 5, 7])
    solve = np.linalg.pinv(y)                       # least squares over all directions
    step = np.exp(-2j * np.pi * PHASE_DELAY / SIZE)
    out = np.zeros((2, len(order), SIZE // 2 + 1), complex)
    for ear in range(2):
        before = None
        for k in range(SIZE // 2 + 1):
            target = measured[:, ear, k]
            if k * RATE / SIZE > MATCH_PHASE_UP_TO:
                target = np.abs(target) * np.exp(1j * np.angle(before * step))
            out[ear, :, k] = solve @ target
            before = y @ out[ear, :, k]
    taps = np.fft.irfft(out, SIZE)
    lost = (taps[..., TAPS:] ** 2).sum() / (taps ** 2).sum()
    taps = taps[..., :TAPS]
    taps[..., -16:] *= np.cos(np.linspace(0, np.pi / 2, 16)) ** 2
    return taps, lost


def main():
    directions = np.fromfile(os.path.join(HERE, "directions.f32"), "<f4").reshape(-1, 3).astype(float)
    with open(os.path.join(HERE, "heads.json")) as f:
        info = json.load(f)
    y = channels(directions)
    for name, head in info["heads"].items():
        h = np.fromfile(os.path.join(HERE, f"head-{name}.s16"), "<i2").reshape(-1, 2, TAPS) * head["scale"]
        taps, lost = fit(h, y)
        taps.astype("<f4").tofile(os.path.join(HERE, f"field-{name}.f32"))
        # How far the field is from the direct filters, over all directions, in bands an octave wide.
        got = np.fft.rfft(np.einsum("dc,ect->det", y, taps), SIZE)
        want = np.fft.rfft(h, SIZE)
        freq = np.fft.rfftfreq(SIZE, 1 / RATE)
        bands = []
        for lo in (125, 250, 500, 1000, 2000, 4000, 8000):
            use = (freq >= lo) & (freq < 2 * lo)
            power = lambda s: (np.abs(s[..., use]) ** 2).sum(-1)
            error = 10 * np.log10(power(got) / power(want))
            bands.append(f"{lo} Hz {np.median(np.abs(error)):.1f}/{10 * np.log10(power(got).sum() / power(want).sum()):+.1f}")
        print(f"{name}: thrown away {10 * np.log10(lost):.0f} dB; median error / diffuse-field dB: {', '.join(bands)}")


main()
