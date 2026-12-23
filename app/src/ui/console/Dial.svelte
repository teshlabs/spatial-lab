<script lang="ts">
  // Where a sound is, seen from above. A tap opens the Stage on it; a drag round the dial
  // turns it about your head.
  import { RATE } from '../../audio/engine.ts';
  import { fromXyz, pathAt, turn, type MotionPoint } from '../../motion.ts';
  import { app, edit, player } from '../../state.svelte.ts';
  import { letGo, shown, steer } from '../../steer.svelte.ts';

  let { index }: { index: number } = $props();

  const sound = $derived(app.project!.sounds[index]!);
  // Where it is now: a sound with a movement is wherever that has taken it.
  const azimuth = $derived.by(() => {
    if (!sound.motion?.length) return Math.round(shown(app.project!, sound.id, 'azimuth', app.transport.frame));
    // Read so that the dial follows the song.
    void app.transport.frame;
    return fromXyz(...pathAt(sound.motion, player.heardFrame() / RATE, sound.through)).azimuth;
  });
  const angle = $derived((azimuth * Math.PI) / 180);

  let held: { pointer: number; x: number; y: number; turned: boolean } | null = null;

  function open() {
    app.selected = index;
    app.screen = 'stage';
  }

  function down(e: PointerEvent) {
    held = { pointer: e.pointerId, x: e.clientX, y: e.clientY, turned: false };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  }

  function move(e: PointerEvent) {
    if (held?.pointer !== e.pointerId) return;
    if (!held.turned && Math.hypot(e.clientX - held.x, e.clientY - held.y) < 6) return;
    held.turned = true;
    const box = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const x = e.clientX - (box.left + box.width / 2);
    const y = e.clientY - (box.top + box.height / 2);
    // Up is the front and positive angles are to the left.
    const to = Math.round((Math.atan2(-x, -y) * 180) / Math.PI) || 0;
    if (to === azimuth) return;
    if (!sound.motion?.length) return steer(sound.id, 'azimuth', to, `turn:${index}`, 1000);
    // A movement turns as a whole, and is what decides the place while it is there.
    const by = to - azimuth;
    edit((p) => {
      const s = p.sounds[index]!;
      s.motion = turn($state.snapshot(s.motion!) as MotionPoint[], by);
      s.azimuth = fromXyz(s.motion[0]!.x, s.motion[0]!.y, s.motion[0]!.z).azimuth;
    }, `turn:${index}`, 1000);
  }

  function up(e: PointerEvent) {
    if (held?.pointer !== e.pointerId) return;
    if (!held.turned && e.type === 'pointerup') open();
    held = null;
    letGo(sound.id, 'azimuth');
  }
</script>

<button
  aria-label="Place of {sound.name}, {azimuth} degrees"
  onpointerdown={down}
  onpointermove={move}
  onpointerup={up}
  onpointercancel={up}
  onkeydown={(e) => e.key === 'Enter' && open()}
>
  <svg aria-hidden="true" width="56" height="56" viewBox="0 0 56 56">
    <circle cx="28" cy="28" r="27" fill="#17130f" stroke="#4a4238" />
    <circle cx="28" cy="28" r="13" fill="none" stroke="#4a4238" />
    <circle cx="28" cy="30" r="5" fill="#f3eadb" />
    <path d="M25.5 27L28 21.500L30.500 27Z" fill="#f3eadb" />
    <circle cx={28 - 20 * Math.sin(angle)} cy={28 - 20 * Math.cos(angle)} r="6" fill={sound.colour} />
  </svg>
</button>

<style>
  button {
    min-width: 56px;
    min-height: 56px;
    height: 56px;
    padding: 0;
    background: none;
    border: 0;
    border-radius: 50%;
    box-shadow: none;
    touch-action: none;
  }
  svg {
    display: block;
    pointer-events: none;
  }
</style>
