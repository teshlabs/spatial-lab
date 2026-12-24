// The app opens from the copy the service worker keeps, so a newer version has to be offered:
// left alone it takes over only after every page on the old one has closed, which a phone's
// browser may not do for days.

import { bridge } from './native/device.ts';

export const update = $state({ ready: false, others: false });

let waiting: ServiceWorker | null = null;
let asked = false;

/** The Android app fetches its own next version and says when it has it. */
export function watchApp(): void {
  const look = () => (update.ready ||= !!bridge()!.update?.());
  window.addEventListener('spatial-update', look);
  look();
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
  if (bridge()) return bridge()!.installUpdate();
  asked = true;
  update.others = false;
  waiting?.postMessage('take over');
}
