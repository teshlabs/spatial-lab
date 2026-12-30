<script lang="ts">
  import { backable } from '../back.ts';
  // What every plugin face has along its top: the way back, the object it is on, A|B, Freeze
  // and On. The face itself goes underneath.
  import type { Snippet } from 'svelte';
  import Mark from './Mark.svelte';

  let { title, number, name, colour, side, frozen, on, onback, onswap, onfreeze, onwire, onon, presets, bare = false, way = 'Back to the rack', children }: {
    title: string;
    number: number | string;
    name: string;
    colour: string;
    /** Which of the two settings is in use. */
    side: 'A' | 'B';
    frozen: boolean;
    on: boolean;
    onback: () => void;
    onswap: () => void;
    /** Missing where the plugin cannot be frozen, as for a send into the room. */
    onfreeze?: () => void;
    /** Takes the plugin's controls to the patch bay. */
    onwire?: () => void;
    onon: () => void;
    /**
     * The plugin's presets, which of them the settings are (or were last), and whether they
     * have been changed since. A face with presets draws its own title.
     */
    presets?: { names: string[]; at: string | undefined; changed: boolean; choose: (name: string) => void };
    /** The face paints right to the edges. */
    bare?: boolean;
    /** Where the way back leads, for those who cannot see the screen. */
    way?: string;
    children: Snippet;
  } = $props();

  function step(by: number) {
    const { names, at, choose } = presets!;
    const from = names.indexOf(at ?? '');
    choose(names[from < 0 ? (by > 0 ? 0 : names.length - 1) : (from + by + names.length) % names.length]!);
  }
</script>

<section class="face" aria-label="{title} on {name}">
  <header>
    <button class="back" aria-label={way} {@attach backable(onback)} onclick={onback}><Mark width={28} /></button>
    <span class="number" style:background={colour}>{number}</span>
    <span class="name">{name}</span>
    {#if presets}
      <h1 class="unseen">{title}</h1>
      <div class="presets">
        <button aria-label="Previous preset" disabled={frozen} onclick={() => step(-1)}>‹</button>
        <select
          aria-label="Preset"
          disabled={frozen}
          value={presets.changed ? '' : presets.at}
          onchange={(e) => presets.choose(e.currentTarget.value)}
        >
          {#if presets.changed}<option value="">{presets.at ?? 'Your own'}, changed</option>{/if}
          {#if !presets.changed && presets.at && !presets.names.includes(presets.at)}<option>{presets.at}</option>{/if}
          {#each presets.names as each}<option value={each}>{each}</option>{/each}
        </select>
        <button aria-label="Next preset" disabled={frozen} onclick={() => step(1)}>›</button>
      </div>
    {:else}
      <h1>{title}</h1>
    {/if}
    <button aria-label="Compare settings A and B, now {side}" disabled={frozen} onclick={onswap}>
      <span class={['ab', { lit: side === 'A' }]}>A</span>&nbsp;|&nbsp;<span class={['ab', { lit: side === 'B' }]}>B</span>
    </button>
    {#if onwire}<button onclick={onwire}>Wire</button>{/if}
    {#if onfreeze}<button aria-pressed={frozen} onclick={onfreeze}>{frozen ? 'Unfreeze' : 'Freeze'}</button>{/if}
    <button aria-label="{title} on" aria-pressed={on} disabled={frozen} onclick={onon}>{on ? 'On' : 'Off'}</button>
  </header>
  <div class={['body', { flush: presets, bare }]}>{@render children()}</div>
</section>

<style>
  .face {
    position: fixed;
    inset: 0;
    z-index: 6;
    display: flex;
    flex-direction: column;
    background: var(--panel) url('../assets/baked/brushed.webp') center / cover;
  }
  header {
    display: flex;
    flex: none;
    align-items: center;
    gap: 8px;
    height: 48px;
    padding: 0 12px;
    background: linear-gradient(#3a332b, #26211b 55%, #1d1915);
    box-shadow: inset 0 1px 0 #5a5044, 0 2px 5px #000;
  }
  .back {
    width: 52px;
    padding: 0;
  }
  .number {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 24px;
    height: 24px;
    font-weight: 700;
    color: #17100a;
    border-radius: 4px;
  }
  .name {
    max-width: 180px;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
    font-weight: 600;
  }
  h1 {
    flex: 1;
    font-size: 20px;
    text-align: center;
    color: #ffc46b;
  }
  header button {
    min-width: 56px;
  }
  .unseen {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
  }
  .presets {
    display: flex;
    flex: 1;
    justify-content: center;
    gap: 6px;
    min-width: 0;
  }
  .presets button {
    flex: none;
    min-width: 44px;
  }
  .presets select {
    width: 190px;
    min-width: 0;
    height: 40px;
    font-weight: 600;
    text-align: center;
    text-align-last: center;
    color: #ffc46b;
    background: #14100c;
    border: 1px solid #000;
    border-radius: 7px;
    appearance: none;
  }
  .ab {
    opacity: 0.5;
  }
  .ab.lit {
    color: #ffc46b;
    opacity: 1;
  }
  .body {
    flex: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 10px;
    min-height: 0;
    padding: 8px 24px;
    overflow-y: auto;
  }
  .body.flush {
    align-items: stretch;
    justify-content: flex-start;
    gap: 6px;
    padding: 5px 11px 5px;
  }
  .body.bare {
    padding: 0;
    overflow: hidden;
  }
</style>
