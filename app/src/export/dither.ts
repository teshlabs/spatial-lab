// Triangular dither of one step of 24 bits either way, from the sample's place in the file, so
// that two renders of a song are the same bytes. engine/core/dither.h makes the same numbers.

function mix(x: number): number {
  x = Math.imul(x ^ (x >>> 16), 0x7feb352d);
  x = Math.imul(x ^ (x >>> 15), 0x846ca68b);
  return (x ^ (x >>> 16)) >>> 0;
}

/** What to add to a sample, in steps of the 24-bit scale, -1 to 1. */
export function dither(frame: number, channel: number): number {
  const key = (Math.imul(frame, 64) + channel) >>> 0;
  return (mix(Math.imul(key, 2) >>> 0) - mix((Math.imul(key, 2) + 1) >>> 0)) / 4294967296;
}
