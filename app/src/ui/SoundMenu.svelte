<script lang="ts">
  // What can be done with a sound, opened on it: a double tap, a long press or a right click.
  import { describe, fromXyz } from '../motion.ts';
  import { EFFECTS } from '../effects.ts';
  import { app, edit } from '../state.svelte.ts';
  import { whereAt } from '../steer.svelte.ts';

  let { index, x, y, onclose }: { index: number; x: number; y: number; onclose: () => void } = $props();

  const sound = $derived(app.project!.sounds[index]!);
  const where = $derived(describe(fromXyz(...whereAt(app.project!, sound, app.transport.frame))));
  const modeName = { dry: 'Dry', near: 'Near', room: 'Room', far: 'Far' };

  let box = $state<HTMLDivElement>();
  let across = $state(0);
  let tall = $state(0);
  // Kept inside the plan it opened on.
  const left = $derived(Math.max(4, Math.min(x + 8, (box?.offsetParent?.clientWidth ?? 9999) - across - 4)));
  const top = $derived(Math.max(4, Math.min(y - 20, (box?.offsetParent?.clientHeight ?? 9999) - tall - 4)));

  function go(screen: 'rack' | 'motion') {
    app.selected = index;
    app.screen = screen;
    onclose();
  }
</script>

<svelte:window onkeydown={(e) => e.key === 'Escape' && onclose()} />

<div class="behind" role="presentation" onpointerdown={onclose}></div>
<div
  class="menu"
  role="dialog"
  aria-label="{sound.name} options"
  bind:this={box}
  bind:offsetWidth={across}
  bind:offsetHeight={tall}
  style:left="{left}px"
  style:top="{top}px"
>
  <h3><i style:background={sound.colour}></i>{sound.name}</h3>
  <p>{where} · {modeName[sound.mode]} · {sound.gainDb.toFixed(1)} dB</p>
  <p>{sound.effects.length ? sound.effects.map((e) => EFFECTS[e.type].name + (e.on ? '' : ' (off)')).join(', ') : 'No effects'}</p>
  <div class="two">
    <button aria-pressed={sound.solo} onclick={() => edit((p) => (p.sounds[index]!.solo = !p.sounds[index]!.solo))}>Solo</button>
    <button aria-pressed={sound.mute} onclick={() => edit((p) => (p.sounds[index]!.mute = !p.sounds[index]!.mute))}>Mute</button>
    <button onclick={() => go('rack')}>Effects</button>
    <button onclick={() => go('motion')}>Motion</button>
  </div>
  <button
    onclick={() => {
      edit((p) => Object.assign(p.sounds[index]!, { azimuth: 0, elevation: 0, distance: 1, motion: null }));
      onclose();
    }}>Put in front</button
  >
</div>

<style>
  .behind {
    position: absolute;
    inset: 0;
    z-index: 4;
  }
  .menu {
    position: absolute;
    z-index: 5;
    display: flex;
    flex-direction: column;
    gap: 4px;
    width: 200px;
    max-height: calc(100% - 8px);
    overflow-y: auto;
    padding: 8px;
    background: var(--panel);
    border: 1px solid var(--line);
    border-radius: 6px;
    box-shadow: 0 6px 20px #000c;
  }
  h3 {
    display: flex;
    align-items: center;
    gap: 6px;
    margin: 0;
  }
  i {
    width: 10px;
    height: 10px;
    border-radius: 50%;
  }
  p {
    margin: 0;
    font-size: 13px;
    color: var(--muted);
  }
  .two {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 4px;
  }
</style>
