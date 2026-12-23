<script lang="ts">
  // What every plugin face has along its top: the way back, the object it is on, A|B, Freeze
  // and On. The face itself goes underneath.
  import type { Snippet } from 'svelte';
  import Mark from './Mark.svelte';

  let { title, number, name, colour, side, frozen, on, onback, onswap, onfreeze, onon, children }: {
    title: string;
    number: number;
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
    onon: () => void;
    children: Snippet;
  } = $props();
</script>

<section class="face" aria-label="{title} on {name}">
  <header>
    <button class="back" aria-label="Back to the rack" onclick={onback}><Mark width={28} /></button>
    <span class="number" style:background={colour}>{number}</span>
    <span class="name">{name}</span>
    <h1>{title}</h1>
    <button aria-label="Compare settings A and B, now {side}" disabled={frozen} onclick={onswap}>
      <span class={['ab', { lit: side === 'A' }]}>A</span>&nbsp;|&nbsp;<span class={['ab', { lit: side === 'B' }]}>B</span>
    </button>
    {#if onfreeze}<button aria-pressed={frozen} onclick={onfreeze}>{frozen ? 'Unfreeze' : 'Freeze'}</button>{/if}
    <button aria-label="{title} on" aria-pressed={on} disabled={frozen} onclick={onon}>{on ? 'On' : 'Off'}</button>
  </header>
  <div class="body">{@render children()}</div>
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
</style>
