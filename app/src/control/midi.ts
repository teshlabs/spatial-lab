// What a controller said: a knob or fader moved, or a key or button pressed.

export interface Moved {
  /** Which control, for telling one from another: 'cc 1:7', 'note 1:60', 'osc /fader/1'. */
  source: string;
  /** 0 to 1. */
  value: number;
  /** A key or button rather than a knob: it acts when pressed. */
  press: boolean;
}

/** The control changes and note-ons in a run of MIDI bytes. Running status is followed. */
export function parseMidi(bytes: Uint8Array): Moved[] {
  const out: Moved[] = [];
  let status = 0;
  for (let at = 0; at < bytes.length; ) {
    const b = bytes[at]!;
    if (b >= 0xf8) {
      at++; // clock and the like come anywhere and mean nothing here
      continue;
    }
    if (b & 0x80) {
      status = b;
      at++;
      if (b >= 0xf0) status = 0; // system messages end running status; their data is skipped below
      continue;
    }
    if (!status) {
      at++;
      continue;
    }
    const kind = status & 0xf0;
    const channel = (status & 0x0f) + 1;
    const one = kind === 0xc0 || kind === 0xd0;
    if (!one && (at + 1 >= bytes.length || bytes[at + 1]! & 0x80)) {
      at++;
      continue;
    }
    const value = one ? 0 : bytes[at + 1]!;
    if (kind === 0xb0) out.push({ source: `cc ${channel}:${b}`, value: value / 127, press: false });
    else if (kind === 0x90 && value > 0) out.push({ source: `note ${channel}:${b}`, value: value / 127, press: true });
    at += one ? 1 : 2;
  }
  return out;
}
