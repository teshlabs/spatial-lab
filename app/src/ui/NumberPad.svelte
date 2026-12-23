<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import type { Control } from '../effects.ts';
  import { snap } from '../knob.ts';

  let { control, value, onchange, onclose }: {
    control: Control;
    value: number;
    onchange: (v: number) => void;
    onclose: () => void;
  } = $props();

  const by = untrack(() => control.shown ?? 1);
  let typed = $state('');
  let dialog: HTMLDialogElement;

  const shown = (v: number) => String(Number((v * by).toFixed(3)));

  function press(key: string) {
    if (key === '±') typed = typed.startsWith('-') ? typed.slice(1) : `-${typed}`;
    else if (key === '⌫') typed = typed.slice(0, -1);
    else if (key !== '.' || !typed.includes('.')) typed += key;
  }

  function set() {
    const number = Number(typed);
    if (typed && Number.isFinite(number)) onchange(snap(control, number / by));
    onclose();
  }

  function keys(e: KeyboardEvent) {
    if (/^[0-9.]$/.test(e.key)) press(e.key);
    else if (e.key === '-') press('±');
    else if (e.key === 'Backspace') press('⌫');
    else if (e.key === 'Enter') set();
    else return;
    e.preventDefault();
  }

  onMount(() => dialog.showModal());
</script>

<dialog bind:this={dialog} aria-label="Set {control.label}" onkeydown={keys} {onclose}>
  <div class="head">
    <span>{control.label}, {shown(control.min)} to {shown(control.max)}</span>
    <output>{typed || shown(value)}</output>
  </div>
  <div class="keys">
    {#each ['1', '2', '3', '4', '5', '6', '7', '8', '9', '±', '0', '.'] as key}
      <button onclick={() => press(key)}>{key}</button>
    {/each}
    <button aria-label="Delete a digit" onclick={() => press('⌫')}>⌫</button>
    <button onclick={onclose}>Cancel</button>
    <button class="primary" onclick={set}>OK</button>
  </div>
</dialog>

<style>
  /* In the top layer, so it is not scaled with the screen: sized for a finger as it is. */
  dialog {
    width: min(260px, 90vw);
    max-height: 96dvh;
    padding: 10px;
    color: var(--text);
    background: var(--panel);
    border: 1px solid var(--line);
    border-radius: 10px;
  }
  dialog::backdrop {
    background: #000a;
  }
  .head {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    gap: 8px;
    margin-bottom: 8px;
    font-size: 14px;
    color: var(--muted);
  }
  output {
    font-size: 24px;
    color: #ffc46b;
  }
  .keys {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 5px;
  }
  button {
    height: min(44px, 11dvh);
    min-height: 0;
    font-size: 18px;
  }
</style>
