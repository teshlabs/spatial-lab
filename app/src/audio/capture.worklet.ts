// Hands the microphone's samples to the page, a block at a time.
class Capture extends AudioWorkletProcessor {
  process(inputs: Float32Array[][]): boolean {
    const input = inputs[0];
    if (input?.length) this.port.postMessage(input.slice(0, 2).map((x) => x.slice()));
    return true;
  }
}

registerProcessor('capture', Capture);
