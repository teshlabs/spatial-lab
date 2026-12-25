// Encodes away from the screen, which a long song would otherwise hold up.
import { compressed } from './compressed.ts';

export interface EncodeRequest {
  wav: Blob;
  format: 'flac' | 'mp3';
}

export type EncodeReply = { type: 'progress'; done: number } | { type: 'done'; file: Blob } | { type: 'failed'; reason: string };

const reply = (message: EncodeReply) => self.postMessage(message);

self.onmessage = async (event: MessageEvent<EncodeRequest>) => {
  try {
    const { wav, format } = event.data;
    reply({ type: 'done', file: await compressed(wav, format, (done) => reply({ type: 'progress', done })) });
  } catch (error) {
    reply({ type: 'failed', reason: (error as Error).message });
  }
};
