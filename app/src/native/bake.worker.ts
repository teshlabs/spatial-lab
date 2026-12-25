// Works out the timeline away from the screen, which it would hold up for seconds on a phone.
import type { FilterSet } from '../audio/filters.ts';
import { bake, type BakeJob } from './bake.ts';
import { toBase64 } from './device.ts';

onmessage = (event: MessageEvent<BakeJob & { id: number; filters: FilterSet }>) => {
  const { id, state, channels, length, filters, tilt } = event.data;
  postMessage({ id, records: toBase64(bake(state, channels, length, filters, tilt)) });
};
