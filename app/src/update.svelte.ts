// The app opens from the copy the service worker keeps, so a newer version has to be offered:
// left alone it takes over only after every page on the old one has closed, which a phone's
// browser may not do for days.

import { bridge } from './native/device.ts';
import { app, cancelRender, renderProgress } from './state.svelte.ts';

/** What the Android app says about its own next version. */
export interface AppUpdate {
  installed: string;
  /** The newer version published, or empty. */
  available: string;
  /** Bytes to download. */
  size: number;
  done: number;
  state: 'idle' | 'checking' | 'current' | 'ask' | 'downloading' | 'ready' | 'installing' | 'failed';
  /** Install was tapped and waits for what is under way. */
  waiting: boolean;
  message: string;
}

export const update = $state({ ready: false, others: false, app: null as AppUpdate | null });

let waiting: ServiceWorker | null = null;
let asked = false;

/** Anything an update must not cut short, as far as the page knows. The app itself sees playback. */
const working = () =>
  !!app.busy || app.holding > 0 || !!app.stems?.some((s) => s.done < 1 && !s.refused) || !!app.freezing ||
  !!app.encoding || (!!app.export && app.export.done < 1) || (!!app.more && app.more.done < 1) ||
  (app.recording && app.transport.playing) || app.capturing;

/** The Android app fetches its own next version: shows where that stands, and tells it when not to install. */
export function watchApp(): void {
  const native = bridge()!;
  const look = () => (update.app = JSON.parse(native.update()) as AppUpdate);
  window.addEventListener('spatial-update', look);
  look();
  window.addEventListener('spatial-cancel-render', cancelRender);
  $effect.root(() => {
    $effect(() => native.working(working()));
    $effect(() => {
      const now = renderProgress();
      native.rendering?.(now?.title ?? '', now?.percent ?? 0);
    });
  });
}

export function keepUpToDate(): void {
  const workers = navigator.serviceWorker;
  if (!workers) return;
  const offer = (worker: ServiceWorker | null) => {
    // With no worker in charge yet this is the first visit, and there is nothing to replace.
    if (!worker || !workers.controller) return;
    waiting = worker;
    update.ready = true;
  };
  void workers.register('sw.js').then((registration) => {
    offer(registration.waiting);
    registration.addEventListener('updatefound', () => {
      const worker = registration.installing;
      worker?.addEventListener('statechange', () => worker.state === 'installed' && offer(worker));
    });
    // An installed app can stay open for days without loading a page, which is when browsers look.
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') void registration.update().catch(() => {});
    });
  });
  workers.addEventListener('message', (event) => {
    if (event.data === 'other pages') update.others = true;
  });
  workers.addEventListener('controllerchange', () => asked && location.reload());
  workers.startMessages();
}

export function useUpdate(): void {
  asked = true;
  update.others = false;
  waiting?.postMessage('take over');
}
