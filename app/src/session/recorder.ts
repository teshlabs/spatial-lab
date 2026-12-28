// Records from the microphone or a connected instrument as the input delivers it, with none of the
// call processing a browser adds by default.
import workletUrl from '../audio/capture.worklet.ts?worker&url';

export interface Recorded {
  wav: File;
  /** Seconds from a sound at the input to its sample in the file, as far as the system says. */
  latency: number;
}

export interface Recorder {
  /** The highest sample since last asked, 0 to 1. */
  peak(): number;
  stop(): Promise<Recorded | null>;
}

export async function inputs(): Promise<{ id: string; name: string }[]> {
  const all = (await navigator.mediaDevices?.enumerateDevices()) ?? [];
  return all.filter((d) => d.kind === 'audioinput').map((d, i) => ({ id: d.deviceId, name: d.label || `Input ${i + 1}` }));
}

/** A float WAV of the blocks, mono unless the two sides differ anywhere. */
export function recordingWav(blocks: Float32Array<ArrayBufferLike>[][], rate: number, name: string): File | null {
  const frames = blocks.reduce((n, b) => n + b[0]!.length, 0);
  if (!frames) return null;
  const stereo = blocks.some((b) => b[1] && b[1].some((v, i) => v !== b[0]![i]));
  const channels = stereo ? 2 : 1;
  const bytes = frames * channels * 4;
  const out = new DataView(new ArrayBuffer(44 + bytes));
  const text = (at: number, s: string) => [...s].forEach((c, i) => out.setUint8(at + i, c.charCodeAt(0)));
  text(0, 'RIFF'), out.setUint32(4, 36 + bytes, true), text(8, 'WAVEfmt '), out.setUint32(16, 16, true);
  out.setUint16(20, 3, true), out.setUint16(22, channels, true), out.setUint32(24, rate, true);
  out.setUint32(28, rate * channels * 4, true), out.setUint16(32, channels * 4, true), out.setUint16(34, 32, true);
  text(36, 'data'), out.setUint32(40, bytes, true);
  let at = 44;
  for (const b of blocks) {
    for (let i = 0; i < b[0]!.length; i++) {
      for (let c = 0; c < channels; c++, at += 4) out.setFloat32(at, (b[c] ?? b[0]!)[i]!, true);
    }
  }
  return new File([out.buffer], name, { type: 'audio/wav' });
}

export async function startRecording(deviceId: string, name: string): Promise<Recorder> {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('this browser cannot record');
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { ...(deviceId ? { deviceId: { exact: deviceId } } : {}), echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 2 },
  });
  const context = new AudioContext({ sampleRate: 48000, latencyHint: 'interactive' });
  const release = () => {
    stream.getTracks().forEach((t) => t.stop());
    void context.close();
  };
  try {
    await context.audioWorklet.addModule(workletUrl);
    const node = new AudioWorkletNode(context, 'capture', { numberOfOutputs: 0 });
    const blocks: Float32Array[][] = [];
    let peak = 0;
    node.port.onmessage = (event: MessageEvent<Float32Array[]>) => {
      blocks.push(event.data);
      for (const x of event.data) for (const v of x) peak = Math.max(peak, Math.abs(v));
    };
    context.createMediaStreamSource(stream).connect(node);
    await context.resume();
    const settings = stream.getAudioTracks()[0]!.getSettings() as MediaTrackSettings & { latency?: number };
    return {
      peak: () => {
        const found = peak;
        peak = 0;
        return found;
      },
      stop: async () => {
        node.disconnect();
        release();
        const wav = recordingWav(blocks, context.sampleRate, name);
        return wav && { wav, latency: (settings.latency ?? 0) + (context.outputLatency || 0) };
      },
    };
  } catch (error) {
    release();
    throw error;
  }
}
