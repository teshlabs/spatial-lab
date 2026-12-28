// Every screen is drawn for a phone held sideways, 915 by 412, and scaled as a whole to the
// window. A window of another shape gives the spare width or height to the flexible panel.

const WIDTH = 915;
const HEIGHT = 412;
/** A control drawn at 44 px is never shrunk under 40: smaller screens are given less room instead. */
const SMALLEST = 40 / 44;

export const screen = $state({ scale: 1, width: WIDTH, height: HEIGHT, upright: false });

const touch = () => matchMedia('(pointer: coarse)').matches;

function measure() {
  const { innerWidth: width, innerHeight: height } = window;
  // Only a phone or tablet can be turned. A tall window on a desk just shows the screen smaller.
  screen.upright = height > width && touch();
  const fit = Math.min(width / WIDTH, height / HEIGHT);
  // A window on a desk is pointed at with a mouse, and may be shrunk as far as it likes.
  screen.scale = touch() ? Math.max(fit, Math.min(SMALLEST, width / 800)) : fit;
  screen.width = width / screen.scale;
  screen.height = height / screen.scale;
}

measure();
window.addEventListener('resize', measure);

/** Takes the whole screen and holds it sideways, where the browser allows it. Needs a tap. */
export async function goSideways(): Promise<void> {
  if (!touch()) return;
  try {
    if (!document.fullscreenElement) await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
    await (window.screen.orientation as ScreenOrientation & { lock(to: string): Promise<void> }).lock('landscape');
  } catch {
    // The phone can still be turned by hand.
  }
}
