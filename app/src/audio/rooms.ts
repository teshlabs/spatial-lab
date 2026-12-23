// Loaded rooms on their way into an engine: an impulse response kept with the song's
// recordings, read back channel by channel.
import type { RoomRef } from '../effects.ts';
import { audioFile } from '../storage/opfs.ts';
import type { Engine } from './engine.ts';

export async function readRoom(projectId: string, ref: RoomRef): Promise<Float32Array<ArrayBuffer>[]> {
  const stored = new Float32Array(await (await audioFile(projectId, ref.id)).arrayBuffer());
  return Array.from({ length: ref.channels }, (_, c) => {
    const out = new Float32Array(ref.frames);
    for (let i = 0; i < ref.frames; i++) out[i] = stored[i * ref.channels + c]!;
    return out;
  });
}

/** Puts a render's rooms into its engine all at once, for rendering away from the speaker. */
export async function loadRooms(engine: Engine, projectId: string, rooms: readonly (RoomRef | null)[]): Promise<void> {
  for (const [space, ref] of rooms.entries()) engine.setRoom(space, ref ? await readRoom(projectId, ref) : null);
}
