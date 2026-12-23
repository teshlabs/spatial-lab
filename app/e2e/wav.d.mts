// The types of wav.mjs, for the unit tests that use it.
export function wav(options: {
  rate?: number;
  channels?: number;
  bits?: number;
  float?: boolean;
  frames: number;
  sample: (frame: number, channel: number) => number;
}): Buffer;
export function tone(hz: number, level?: number, rate?: number): (frame: number) => number;
export function file(name: string, buffer: Buffer): { name: string; mimeType: string; buffer: Buffer };
