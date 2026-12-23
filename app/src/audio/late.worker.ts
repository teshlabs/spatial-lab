// Runs the late part of the room's tail beside the audio thread. It is stopped by ending it.
import { instantiate } from './engine.ts';
import { LateServer } from './late.ts';

export interface LateStart {
  wasm: ArrayBuffer;
  /** The four filter sets the engine takes: direct left and right, ambient left and right. */
  filters: Float32Array[];
  memory: SharedArrayBuffer;
}

self.onmessage = (event: MessageEvent<LateStart>) => {
  const { wasm, filters, memory } = event.data;
  const server = new LateServer(instantiate(new WebAssembly.Module(wasm)), filters, memory);
  self.postMessage('ready');
  server.run();
};
