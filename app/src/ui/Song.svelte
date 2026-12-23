<script lang="ts">
  import { app, close, edit, undo } from '../state.svelte.ts';
  import Effects from './Effects.svelte';
  import Mix from './Mix.svelte';
  import Reasons from './Reasons.svelte';
  import Snapshots from './Snapshots.svelte';
  import Space from './Space.svelte';
  import Switch from './Switch.svelte';
  import Transport from './Transport.svelte';

  let tab = $state<'space' | 'mix' | 'effects'>('space');

  // Two fingers tapped together, anywhere, undo the last change.
  const fingers = new Map<number, { x: number; y: number }>();
  let most = 0;
  let moved = false;
  let started = 0;

  function down(e: PointerEvent) {
    if (e.pointerType !== 'touch') {
      most = 0;
      return;
    }
    if (!fingers.size) {
      started = e.timeStamp;
      most = 0;
      moved = false;
    }
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    most = Math.max(most, fingers.size);
  }

  function move(e: PointerEvent) {
    const from = fingers.get(e.pointerId);
    if (from && Math.hypot(e.clientX - from.x, e.clientY - from.y) > 12) moved = true;
  }

  function up(e: PointerEvent) {
    if (!fingers.delete(e.pointerId)) return;
    if (e.type === 'pointercancel') moved = true;
    if (!fingers.size && most === 2 && !moved && e.timeStamp - started < 350) undo();
  }

  // The first finger of a two-finger tap must not also press what is under it.
  function click(e: MouseEvent) {
    if (most < 2 || !e.detail) return;
    e.stopPropagation();
    e.preventDefault();
  }
</script>

{#if app.project}
  <div
    class="song"
    role="presentation"
    onpointerdowncapture={down}
    onpointermovecapture={move}
    onpointerupcapture={up}
    onpointercancelcapture={up}
    onclickcapture={click}
  >
    <header class="top">
      <button aria-label="Back to songs" disabled={!!app.busy} onclick={close}>‹</button>
      <input
        class="name"
        aria-label="Song name"
        value={app.project.name}
        onchange={(e) => edit((p) => (p.name = e.currentTarget.value.trim() || p.name))}
      />
      <Switch />
    </header>
    <Snapshots />

    <main>
      {#if app.side === 'stereo'}<p class="muted note">Playing Stereo. Placements are heard in Space.</p>{/if}
      {#if tab === 'space'}<Space />{:else if tab === 'mix'}<Mix />{:else}<Effects />{/if}
    </main>

    <footer>
      <Reasons />
      <Transport />
      <nav aria-label="Screens">
        <button aria-current={tab === 'space'} onclick={() => (tab = 'space')}>Space</button>
        <button aria-current={tab === 'mix'} onclick={() => (tab = 'mix')}>Mix</button>
        <button aria-current={tab === 'effects'} onclick={() => (tab = 'effects')}>Effects</button>
      </nav>
    </footer>
  </div>
{/if}

<style>
  .song {
    display: contents;
  }
  .top {
    align-items: flex-start;
  }
  .name {
    flex: 1;
    min-width: 0;
  }
  .note {
    margin: 0 0 6px;
  }
</style>
