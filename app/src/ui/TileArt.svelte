<script lang="ts">
  // The mark on each rack tile.
  import type { Tile } from './tiles.ts';

  let { type }: { type: Tile } = $props();

  // Heights, in dots, of Last Bus Stop's row of meters.
  const METERS = [2, 4, 6, 4, 2, 2, 3, 5, 5, 6, 5, 3, 2, 4];
</script>

<svg aria-hidden="true" viewBox="0 0 190 78" preserveAspectRatio="xMaxYMid meet">
  {#if type === 'danfo'}
    <path d="M0 13H190M0 23H190" stroke="#17130e" stroke-width="6" />
    <circle cx="160" cy="46" r="20" fill="#f7dfa4" stroke="#17130e" stroke-width="4" />
    <path d="M160 46l9-13" stroke="#b3261a" stroke-width="3" />
  {:else if type === 'lagoon'}
    <circle cx="156" cy="40" r="25" fill="#c2a564" />
    <circle cx="156" cy="40" r="21" fill="#e5741f" />
    <circle cx="156" cy="40" r="9" fill="#ffe7a8" />
  {:else if type === 'mainland'}
    <circle cx="158" cy="26" r="12" fill="#ffe3a6" />
    <path d="M96 44Q130 60 190 44M108 48V70M126 53V70M144 52V70M162 48V70M180 45V70" stroke="#1a0c05" stroke-width="5" fill="none" />
  {:else if type === 'contour'}
    <path d="M92 60Q104 34 124 42T158 28T190 34" stroke="#ffb000" stroke-width="3.5" fill="none" />
    <circle cx="124" cy="42" r="6" fill="#c9cf7a" />
    <circle cx="158" cy="28" r="6" fill="#e37a5b" />
  {:else if type === 'palmwine'}
    <rect x="112" y="12" width="68" height="54" rx="27" fill="#1a0904" />
    <rect x="124" y="20" width="17" height="40" rx="8" fill="#ff9a3d" />
    <rect x="150" y="20" width="17" height="40" rx="8" fill="#ff9a3d" />
  {:else if type === 'suya'}
    <path d="M96 28H186M96 52H186" stroke="#d8c9a8" stroke-width="2.5" />
    {#each [104, 124, 144, 164] as x}
      <rect {x} y="20" width="16" height="16" rx="5" fill="#a5562a" />
      <rect {x} y="44" width="16" height="16" rx="5" fill="#a5562a" />
    {/each}
  {:else if type === 'festac'}
    {#each [128, 168] as cx}
      <circle {cx} cy="38" r="22" fill="#4a2c1a" stroke="#efe9dc" stroke-width="4" />
      <circle {cx} cy="38" r="7" fill="#efe9dc" />
    {/each}
  {:else if type === 'gangan'}
    <path d="M126 12Q142 38 126 66H184Q168 38 184 12Z" fill="#6c3114" />
    <path d="M134 12Q148 38 134 66M155 12V66M176 12Q162 38 176 66" stroke="#f3dcae" stroke-width="2.5" fill="none" />
    <ellipse cx="155" cy="12" rx="29" ry="6" fill="#f6e4bf" />
  {:else if type === 'oriki'}
    <path d="M96 50h20q4 0 4-10t6-10h20q4 0 4 12t6 12h28" stroke="#ffcf6e" stroke-width="4" fill="none" />
  {:else if type === 'gate'}
    <path d="M96 62H122V20H166V62H190" stroke="#cfe6f5" stroke-width="4" fill="none" />
  {:else if type === 'deesser'}
    <path d="M96 40Q112 12 128 40T160 40" stroke="#e6dcff" stroke-width="4" fill="none" />
    <path d="M164 30l4 20 4-24 4 30 4-18 4 10" stroke="#ffb000" stroke-width="2.5" fill="none" />
  {:else if type === 'keke'}
    {#each [112, 142, 172] as cx}
      <circle {cx} cy="40" r="15" fill="#c9c2b4" stroke="#171514" stroke-width="7" />
    {/each}
  {:else if type === 'harmattan'}
    <circle cx="154" cy="39" r="27" fill="#241407" />
    <path d="M154 24Q170 30 170 42T154 64T138 42T154 24" fill="#ffb24a" fill-opacity="0.7" />
  {:else if type === 'delay'}
    <circle cx="154" cy="39" r="27" fill="#1a0906" />
    {#each [[154, 30, 6], [166, 35, 5.3], [163, 52, 4.6], [143, 55, 3.9], [133, 32, 3.2]] as [cx, cy, r]}
      <circle {cx} {cy} {r} fill="#ffb000" />
    {/each}
  {:else if type === 'goslow'}
    {#each [[100, 18, '#9cc46a'], [122, 40, '#ffc21a'], [144, 18, '#e0503a'], [166, 40, '#c7a3cf']] as [x, y, fill]}
      <rect {x} {y} width="15" height="24" rx="4" fill={String(fill)} />
    {/each}
  {:else if type === 'owambe'}
    {#each [[40, '#3f8a5a'], [31, '#8d3f8f'], [22, '#d23a6a'], [13, '#ffb000']] as [r, stroke]}
      <path d="M{150 - Number(r)} 64A{r} {r} 0 0 1 {150 + Number(r)} 64" stroke={String(stroke)} stroke-width="8" fill="none" />
    {/each}
  {:else if type === 'giveway'}
    <path d="M128 14H180L154 62Z" fill="#17130f" stroke="#c2261c" stroke-width="8" stroke-linejoin="round" />
    <circle cx="154" cy="28" r="5" fill="#ffb000" />
  {:else if type === 'limiter'}
    {#each METERS as high, i}
      {#each { length: high } as _, j}
        <circle cx={96 + 7 * i} cy={60 - 7 * j} r="2.3" fill="#ffb000" />
      {/each}
    {/each}
  {/if}
</svg>

<style>
  svg {
    position: absolute;
    right: 4px;
    top: 4px;
    width: 62%;
    /* Above the two lines of text, however long the name. */
    height: max(24px, calc(100% - 48px));
    overflow: visible;
    pointer-events: none;
  }
</style>
