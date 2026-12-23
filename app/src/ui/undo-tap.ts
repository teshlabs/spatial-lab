// Two fingers tapped together, anywhere, undo the last change.

export const undoTap = (undo: () => void) => (node: HTMLElement) => {
  const fingers = new Map<number, { x: number; y: number }>();
  let most = 0;
  let moved = false;
  let started = 0;

  function down(e: PointerEvent) {
    if (e.pointerType !== 'touch') {
      most = 0;
      return;
    }
    if (!fingers.size) {
      started = e.timeStamp;
      most = 0;
      moved = false;
    }
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    most = Math.max(most, fingers.size);
  }

  function move(e: PointerEvent) {
    const from = fingers.get(e.pointerId);
    if (from && Math.hypot(e.clientX - from.x, e.clientY - from.y) > 12) moved = true;
  }

  function up(e: PointerEvent) {
    if (!fingers.delete(e.pointerId)) return;
    if (e.type === 'pointercancel') moved = true;
    if (!fingers.size && most === 2 && !moved && e.timeStamp - started < 350) undo();
  }

  // The first finger of a two-finger tap must not also press what is under it.
  function click(e: MouseEvent) {
    if (most < 2 || !e.detail) return;
    e.stopPropagation();
    e.preventDefault();
  }

  const listeners = { pointerdown: down, pointermove: move, pointerup: up, pointercancel: up, click };
  for (const [type, listener] of Object.entries(listeners)) node.addEventListener(type, listener as EventListener, true);
  return () => {
    for (const [type, listener] of Object.entries(listeners)) node.removeEventListener(type, listener as EventListener, true);
  };
};
