// The curve on Palmwine's face: the engine's passive network solved for the level at each pitch.
// The parts are those of engine/effects/palmwine/palmwine.h.
const BOOST_CAPS = [2.2e-6, 1e-6, 470e-9, 330e-9];
const CUT_CAPS = [82e-9, 39e-9, 18e-9, 10e-9];
const PEAK_HZ = [3000, 4000, 5000, 8000, 10000, 12000, 16000];
const PEAK_CAPS = [15e-9, 15e-9, 10e-9, 10e-9, 6.8e-9, 6.8e-9, 3.3e-9];
const HIGH_CAPS = [240e-9, 150e-9, 75e-9];
const LOSS = 15.5;

type Z = [number, number];
const add = (...z: Z[]): Z => z.reduce((a, b) => [a[0] + b[0], a[1] + b[1]], [0, 0]);
const mul = (a: Z, b: Z): Z => [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]];
const over = (a: Z, b: Z): Z => {
  const d = b[0] * b[0] + b[1] * b[1];
  return [(a[0] * b[0] + a[1] * b[1]) / d, (a[1] * b[0] - a[0] * b[1]) / d];
};
const beside = (a: Z, b: Z): Z => over(mul(a, b), add(a, b));
const audio = (x: number) => (32 ** x - 1) / 31;

/** The level out over the level in, in dB, at each of `hz`, for Palmwine's numbers `p`. */
export function responseOf(p: number[], hz: number[]): number[] {
  const [lowBoost, lowCut, lowPitch, , highBoost, width, highPitch, highCut, cutAt] = p as [number, number, number, number, number, number, number, number, number];
  const low = Math.round(lowPitch), high = Math.round(highPitch), least = 1e-3;
  const peakC = PEAK_CAPS[high]!, peakL = 1 / ((2 * Math.PI * PEAK_HZ[high]!) ** 2 * peakC);
  return hz.map((f) => {
    const w = 2 * Math.PI * f;
    const cap = (c: number): Z => [0, -1 / (w * c)];
    const res = (r: number): Z => [r + least, 0];
    const top = res(12000 * (1 - highBoost / 10));
    const peak = beside(res(12000 * (highBoost / 10)), add(cap(peakC), [0, w * peakL], [390 + 390 * width, 0]));
    const cutSide = add(res(1000 * (1 - highCut / 10)), beside(res(1000 * (highCut / 10)), add(cap(HIGH_CAPS[Math.round(cutAt)]!), [91, 0])));
    const outSide = add(beside(res(110000 * audio(lowCut / 10)), cap(CUT_CAPS[low]!)), [11000, 0]);
    const both = beside(cutSide, outSide);
    const floor = beside(res(8200 * audio(lowBoost / 10)), cap(BOOST_CAPS[low]!));
    const i = over([1, 0], add(top, peak, both, floor));
    const out = add(mul(i, floor), mul(over(mul(i, both), outSide), [10000, 0]));
    return 20 * Math.log10(Math.hypot(...out) * LOSS);
  });
}
