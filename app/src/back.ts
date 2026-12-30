// The Back button and the back gesture of a phone go one step back through the app, as they do in
// any Android app. MainActivity asks spatialBack(); only when nothing here has anything to leave,
// on the home screen, does it ask whether to close the app.

type Leave = () => void;

const layers: Leave[] = [];
let base: Leave | null = null;

/** While the element is on screen, Back calls `leave`; of several, the newest goes first. */
export function backable(leave: Leave): () => () => void {
  return () => {
    layers.push(leave);
    return () => void layers.splice(layers.lastIndexOf(leave), 1);
  };
}

/** What Back does when nothing lies over the screen: a step to the screen before. */
export function backBase(leave: Leave): () => () => void {
  return () => {
    base = leave;
    return () => void (base === leave && (base = null));
  };
}

/** Goes back one step. False when there is nowhere to go. */
export function goBack(): boolean {
  // A dialog stands above everything, and the last opened above the others.
  const dialog = [...document.querySelectorAll<HTMLDialogElement>('dialog[open]')].at(-1);
  if (dialog) {
    // As Escape does it, so that a dialog that asks before closing still asks.
    if (dialog.dispatchEvent(new Event('cancel', { cancelable: true }))) dialog.close();
    return true;
  }
  const leave = layers.at(-1) ?? base;
  leave?.();
  return !!leave;
}
