"""Turns two measured responses of the OpenAIR library into what the engine needs of them.

The sources are four-channel Soundfield B-format (FuMa: W 3 dB down, X, Y, Z). The direct sound is
taken out, its spectrum is used to take the loudspeaker's and microphone's colour off the rest, and
its level and the measured distance fix how loud the room is against a sound a metre away. Kept:
the first 80 ms after the direct sound as they are (ACN order, SN3D), and for each octave the decay
time and the energy of everything after that, from which the engine makes a tail that the two ears
hear as they hear a diffuse field. The octaves' decay and clarity of each source are written too,
for the engine's tests and for the app to show.

Usage: python3 prepare_rooms.py <minster1_bformat_48k.wav> <rir_jack_lyons_lp2_96k.wav>
Writes ../../engine/space/measured_rooms.h.
"""
import os
import struct
import sys

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
RATE = 48000
EARLY = 3840                      # 80 ms
CENTRES = [63 * 2 ** b for b in range(9)]
# name, metres from source to microphone
ROOMS = [("kYorkMinster", 23.69), ("kJackLyons", 10.0)]


def read(path):
    data = open(path, "rb").read()
    at, fmt, samples = 12, None, None
    while at + 8 <= len(data):
        tag, size = data[at:at + 4], struct.unpack("<I", data[at + 4:at + 8])[0]
        body = data[at + 8:at + 8 + size]
        if tag == b"fmt ":
            fmt = struct.unpack("<HHIIHH", body[:16])
        elif tag == b"data":
            samples = body
        at += 8 + size + (size & 1)
    _, channels, rate, _, _, bits = fmt
    raw = np.frombuffer(samples, np.uint8)
    width = bits // 8
    raw = raw[: len(raw) // (width * channels) * width * channels].reshape(-1, width)
    wide = np.zeros((len(raw), 4), np.uint8)
    wide[:, 4 - width:] = raw
    x = wide.view("<i4").reshape(-1, channels).astype(np.float64) / 2 ** 31
    if rate == 2 * RATE:
        # Down to 48 kHz by cutting the upper half of the spectrum.
        n = len(x) + len(x) % 2
        spectrum = np.fft.rfft(x, n, axis=0)
        x = np.fft.irfft(spectrum[: n // 4 + 1], n // 2, axis=0) / 2
    elif rate != RATE:
        raise SystemExit(f"{path}: {rate} Hz")
    w, fx, fy, fz = x.T
    return np.stack([w * np.sqrt(2), fy, fz, fx])


def weights(n, centre, top):
    """The octave round `centre` as tests/room_measure.h cuts it; the last takes all above."""
    f = np.fft.rfftfreq(n, 1 / RATE)
    away = np.abs(np.log2(np.maximum(f, 1e-3) / centre))
    if top:
        away = np.where(f > centre, 0, away)
    return np.where(away <= 0.4, 1.0, np.where(away >= 0.5, 0.0, 0.5 + 0.5 * np.cos((away - 0.4) / 0.1 * np.pi)))


def octave(x, centre):
    n = 1 << int(np.ceil(np.log2(x.shape[-1] + 4800)))
    return np.fft.irfft(np.fft.rfft(x, n) * weights(n, centre, False), n)[..., : x.shape[-1]]


def prepare(path, distance):
    x = read(path)
    w = x[0]
    peak = int(np.argmax(np.abs(w) > 0.5 * np.abs(w).max()))
    peak += int(np.argmax(np.abs(w[peak:peak + 96])))
    zero = max(peak - 48, 0)
    x = x[:, zero:]
    direct = x[:, :48 + 120].copy()
    direct[:, -48:] *= 0.5 + 0.5 * np.cos(np.linspace(0, np.pi, 48))
    rest = x.copy()
    rest[:, :48 + 120] -= direct
    # The colour of the direct sound, in octaves, within 12 dB of its middle.
    n = 8192
    spectrum = np.abs(np.fft.rfft(direct[0], n)) ** 2
    energies = []
    for c in CENTRES:
        g = weights(n, max(c, 250), False) ** 2
        energies.append(np.sum(spectrum * g) / np.sum(g))
    middle = np.mean(energies[3:6])
    colour = [np.clip(np.sqrt(e / middle), 0.25, 4.0) for e in energies]
    f = np.fft.rfftfreq(1 << 19, 1 / RATE)
    inverse = 1 / np.interp(np.log2(np.maximum(f, 20)), np.log2(CENTRES), colour)
    flat = np.fft.irfft(np.fft.rfft(rest, 1 << 19) * inverse, 1 << 19)[:, : rest.shape[1]]
    # A flat source a metre away would have given energy 1 in every octave's share of a click.
    scale = 1 / (np.sqrt(middle) * distance)
    early = flat[:, :EARLY] * scale
    early[:, -240:] *= 0.5 + 0.5 * np.cos(np.linspace(0, np.pi, 240))
    seconds, late, clarity = [], [], []
    for b, c in enumerate(CENTRES):
        band = octave(flat[0], c) * scale
        energy = band ** 2
        # Noise: the last tenth; the decay is fitted above it and carried on below.
        noise = np.mean(energy[-len(energy) // 10:])
        above = np.convolve(energy, np.ones(2400) / 2400, "same")
        end = 480 + int(np.argmax(above[480:] < 4 * noise)) if np.any(above[480:] < 4 * noise) else len(energy)
        left = np.cumsum(np.maximum(energy[:end] - noise, 0)[::-1])[::-1]
        db = 10 * np.log10(left / left[480] + 1e-20)
        a, z = int(np.argmax(db < -5)), int(np.argmax(db < -30))
        slope = np.polyfit(np.arange(a, z) / RATE, db[a:z], 1)[0]
        t = -60 / slope
        # At the top the noise swamps the tail and the fit is meaningless: air only shortens it.
        if b and t > 1.5 * seconds[-1]:
            t = 0.6 * seconds[-1]
        width = ((c * np.sqrt(2) if b < 8 else RATE / 2) - (c / np.sqrt(2) if b else 0)) / (RATE / 2)
        within = np.sum(weights(1 << 16, c, False) ** 2) * 2 / (1 << 16)
        after = left[EARLY] if EARLY < end else 0
        seconds.append(t)
        late.append(after / within)
        # With the direct sound put back, as a click at the measured distance is.
        clarity.append(10 * np.log10((left[0] - after + within / distance ** 2) / after))
    return early, seconds, late, clarity


def main():
    out = ["#pragma once",
           "// Made by third_party/openair/prepare_rooms.py from OpenAIR measurements (CC BY 4.0; see",
           "// third_party/openair/NOTICE.md). Do not edit.",
           "#include <cstdint>", "", "namespace rooms {", "",
           "struct Measured {",
           "  float seconds[9];   // the decay time of each octave from 63 Hz",
           "  float late[9];      // energy after 80 ms, against a click a metre away",
           "  float clarity[9];   // C80 of the source recording, dB",
           "  float scale;        // turns `early` into the units above",
           "  float metres;       // from the source to the microphone",
           f"  int16_t early[4][{EARLY}];   // ACN, SN3D",
           "};", ""]
    for (name, distance), path in zip(ROOMS, sys.argv[1:]):
        early, seconds, late, clarity = prepare(path, distance)
        top = np.abs(early).max()
        ints = np.round(early / top * 32767).astype(int)
        out.append(f"inline constexpr Measured {name} = {{")
        for values in (seconds, late, clarity):
            out.append("    {" + ", ".join(f"{float(v):.8f}f" for v in values) + "},")
        out.append(f"    {top / 32767:.12f}f,")
        out.append(f"    {float(distance):.2f}f,")
        out.append("    {")
        for channel in ints:
            out.append("        {")
            for i in range(0, EARLY, 20):
                out.append("            " + ", ".join(map(str, channel[i:i + 20])) + ",")
            out.append("        },")
        out.append("    }};")
        out.append("")
        print(name, "T", [round(v, 2) for v in seconds], "C80", [round(v, 1) for v in clarity], "late", [float(f"{v:.3g}") for v in late])
    out.append("}  // namespace rooms")
    open(os.path.join(HERE, "../../engine/space/measured_rooms.h"), "w").write("\n".join(out) + "\n")


main()
