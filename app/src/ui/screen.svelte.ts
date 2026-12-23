// Every screen is drawn for a phone held sideways, 915 by 412, and scaled as a whole to the
// window. A window of another shape gives the spare width or height to the flexible panel.

const WIDTH = 915;
const HEIGHT = 412;

export const screen = $state({ scale: 1, width: WIDTH, height: HEIGHT, upright: false });

const touch = () => matchMedia('(pointer: coarse)').matches;

function measure() {
  const { innerWidth: width, innerHeight: height } = window;
  // Only a phone or tablet can be turned. A tall window on a desk just shows the screen smaller.
  screen.upright = height > width && touch();
  screen.scale = Math.min(width / WIDTH, height / HEIGHT);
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
