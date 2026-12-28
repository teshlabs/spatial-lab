<script lang="ts">
  // A flat view beside the room, where a wide screen has space for it: from above for where a
  // sound is on the floor, from the front for how high it is. A drag changes only the two
  // directions the view shows.
  import { fromXyz, FARTHEST, NEAREST, toXyz } from '../motion.ts';
  import type { Vec } from '../stage/room.ts';

  interface Dot {
    index: number;
    at: Vec;
    colour: string;
  }

  let {
    from,
    dots,
    chosen,
    reach,
    ontake,
    onmove,
    ondrop,
  }: {
    from: 'above' | 'front';
    dots: Dot[];
    chosen: number;
    /** The metres from the listener to the edge. */
    reach: number;
    /** False where the sound cannot be moved by hand. */
    ontake: (index: number) => boolean;
    onmove: (index: number, at: Vec) => void;
    ondrop: (index: number) => void;
  } = $props();

  const NAMES = { above: 'From above', front: 'From the front' } as const;
  // Metres are drawn on a square of this many units, with the listener in the middle.
  const HALF = 100;
  const scale = $derived((HALF - 10) / reach);

  /** Ahead is up and left is left from above; up is up and left is left from the front. */
  const flat = ([ahead, left, up]: Vec): [number, number] => [-left * scale, -(from === 'above' ? ahead : up) * scale];

  let svg = $state<SVGSVGElement>();
  let held: { pointer: number; index: number; dx: number; dy: number; other: number } | null = null;

  function point(event: PointerEvent): [number, number] {
    const at = new DOMPoint(event.clientX, event.clientY).matrixTransform(svg!.getScreenCTM()!.inverse());
    return [at.x, at.y];
  }

  function down(event: PointerEvent, dot: Dot) {
    if (event.button > 0 || !ontake(dot.index)) return;
    svg!.setPointerCapture(event.pointerId);
    const [x, y] = point(event);
    const [sx, sy] = flat(dot.at);
    held = { pointer: event.pointerId, index: dot.index, dx: sx - x, dy: sy - y, other: from === 'above' ? dot.at[2] : dot.at[0] };
  }

  function move(event: PointerEvent) {
    if (held?.pointer !== event.pointerId) return;
    const [x, y] = point(event);
    const left = -(x + held.dx) / scale;
    const along = -(y + held.dy) / scale;
    const at: Vec = from === 'above' ? [along, left, held.other] : [held.other, left, along];
    // No nearer than the head allows and no farther than the engine takes.
    const spot = fromXyz(...at);
    const distance = Math.min(FARTHEST, Math.max(NEAREST, spot.distance));
    onmove(held.index, distance === spot.distance ? at : toXyz({ ...spot, distance }));
  }

  function up(event: PointerEvent) {
    if (held?.pointer !== event.pointerId) return;
    ondrop(held.index);
    held = null;
  }
</script>

<figure>
  <figcaption>{NAMES[from]}</figcaption>
  <svg
    bind:this={svg}
    viewBox="{-HALF} {-HALF} {2 * HALF} {2 * HALF}"
    role="application"
    aria-label="{NAMES[from]}. Drag a sound to place it."
    onpointermove={move}
    onpointerup={up}
    onpointercancel={up}
  >
    {#each [1 / 3, 2 / 3, 1] as ring}<circle class="ring" r={ring * reach * scale} />{/each}
    <line x1={-HALF} x2={HALF} y1="0" y2="0" />
    <line y1={-HALF} y2={HALF} x1="0" x2="0" />
    <circle class="head" r="6" />
    <text x={-HALF + 4} y="-4">Left</text>
    <text x={HALF - 4} y="-4" text-anchor="end">Right</text>
    <text x="4" y={-HALF + 12}>{from === 'above' ? 'Front' : 'Up'}</text>
    <text x="4" y={HALF - 5}>{from === 'above' ? 'Back' : 'Down'}</text>
    <!-- The one in hand is drawn last, so that it is on top. -->
    {#each [...dots].sort((a, b) => Number(a.index === chosen) - Number(b.index === chosen)) as dot (dot.index)}
      {const [x, y] = $derived(flat(dot.at))}
      <g
        class={{ dot: true, chosen: dot.index === chosen }}
        transform="translate({x} {y})"
        data-sound={dot.index}
        role="button"
        tabindex="-1"
        aria-label="Sound {dot.index + 1}"
        onpointerdown={(event) => down(event, dot)}
      >
        <!-- A finger's worth of dot to take hold of, around the one drawn. -->
        <circle class="reach" r="14" />
        <circle r="8" fill={dot.colour} />
        <text y="3.5" text-anchor="middle">{dot.index + 1}</text>
      </g>
    {/each}
  </svg>
</figure>

<style>
  figure {
    display: flex;
    flex-direction: column;
    min-height: 0;
    margin: 0;
    padding: 4px;
  }
  figcaption {
    font-size: 14px;
    color: var(--muted);
  }
  svg {
    flex: 1;
    min-height: 0;
    width: 100%;
    touch-action: none;
    background: #140e08;
    border: 1px solid var(--line);
    border-radius: 6px;
  }
  line,
  .ring {
    fill: none;
    stroke: #c9863a55;
    stroke-width: 0.7;
  }
  .head {
    fill: #8a6a45;
  }
  text {
    fill: #ffd79a;
    font-size: 14px;
    user-select: none;
  }
  .dot {
    cursor: grab;
  }
  .dot text {
    fill: #1a120a;
    font-weight: 700;
    pointer-events: none;
  }
  .reach {
    fill: transparent;
  }
  .chosen circle:not(.reach) {
    stroke: #fff4e0;
    stroke-width: 2.5;
  }
</style>
