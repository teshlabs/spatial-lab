<script lang="ts">
  // The ticks and numbers printed round a large knob, over its 270 degrees of travel.
  let { x, y, from, to, words, names }: {
    x: number;
    y: number;
    /** The radii the ticks run between, and where the numbers sit. */
    from: number;
    to: number;
    words: number;
    /** One for each tick; empty for a tick without a number. */
    names: readonly string[];
  } = $props();

  const at = (r: number, i: number) => {
    const a = ((-135 + (i * 270) / (names.length - 1)) * Math.PI) / 180;
    return [x + r * Math.sin(a), y - r * Math.cos(a)] as const;
  };
</script>

<svg aria-hidden="true">
  {#each names as name, i}
    <path d="M{at(from, i).join(' ')}L{at(to, i).join(' ')}" />
    {#if name}<text x={at(words, i)[0]} y={at(words, i)[1]}>{name}</text>{/if}
  {/each}
</svg>

<style>
  svg {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    overflow: visible;
    pointer-events: none;
  }
  path {
    stroke: var(--mark);
    stroke-width: 1.6;
  }
  text {
    fill: var(--mark);
    font-size: 12px;
    font-weight: 600;
    text-anchor: middle;
    dominant-baseline: middle;
  }
</style>
