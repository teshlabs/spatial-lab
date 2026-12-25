// Synthesises the demo's parts away from the screen.
import { DEMO_PARTS } from '../demo.ts';

onmessage = (event: MessageEvent<number>) => {
  const loop = DEMO_PARTS[event.data]!.render();
  postMessage(loop, { transfer: [loop.buffer] });
};
