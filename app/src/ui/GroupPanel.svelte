<script lang="ts">
  // Several sounds moved as one. Each slider works from where they were when it was first touched,
  // so bringing it back puts them back exactly.
  import { centre, scaled, spread, turned, type Vec } from '../group-move.ts';
  import { movementOf } from '../movement.ts';
  import { fromXyz, shift, toXyz, type MotionPoint } from '../motion.ts';
  import { copy } from '../copy.ts';
  import { app, edit, pickSeveral } from '../state.svelte.ts';
  import { whereAt } from '../steer.svelte.ts';

  const picked = $derived(app.project!.sounds.filter((s) => app.picked.includes(s.id)));
  // A sound that travels in Motion keeps to its movement.
  const movable = $derived(picked.filter((s) => !movementOf(app.project!.movements, s.id)));

  let from: { id: string; at: Vec; path: MotionPoint[] | null }[] | null = null;
  let level = 0;
  let turn = $state(0);
  let width = $state(100);
  let size = $state(100);
  let gain = $state(0);
  let gesture = 0;

  function place(change: (at: Vec[]) => Vec[]) {
    if (!from) {
      gesture++;
      from = movable.map((s) => ({ id: s.id, at: whereAt(app.project!, s, app.transport.frame), path: s.motion ? (copy(s.motion) as MotionPoint[]) : null }));
    }
    const to = change(from.map((f) => f.at));
    edit((p) => {
      from!.forEach((f, i) => {
        const s = p.sounds.find((o) => o.id === f.id)!;
        const next = to[i]!;
        s.motion = f.path && shift(f.path, next[0] - f.at[0], next[1] - f.at[1], next[2] - f.at[2]);
        Object.assign(s, fromXyz(...next), { sends: undefined });
      });
    }, `group:${gesture}`, Infinity);
  }

  function louder(by: number) {
    edit((p) => p.sounds.forEach((s) => app.picked.includes(s.id) && (s.gainDb = Math.min(12, Math.max(-60, s.gainDb + by - level)))), `group-level:${gesture}`, Infinity);
    level = by;
  }

  function done() {
    from = null;
    gesture++;
    [turn, width, size, gain, level] = [0, 100, 100, 0, 0];
  }

  const all = (key: 'mute' | 'solo') => picked.length > 0 && picked.every((s) => s[key]);
  function toggle(key: 'mute' | 'solo') {
    const to = !all(key);
    edit((p) => p.sounds.forEach((s) => app.picked.includes(s.id) && (s[key] = to)));
  }

  const middle = $derived(movable.length ? fromXyz(...centre(movable.map(toXyz))) : null);
</script>

<header>
  <h2>{picked.length} {picked.length === 1 ? 'sound' : 'sounds'}</h2>
  <button onclick={() => pickSeveral(false)}>Done</button>
</header>
<p>Tap sounds to take them or leave them. Drag any one and they all move.</p>
{#if middle}<p>Centre at {middle.azimuth}°, {middle.elevation}°, {middle.distance.toFixed(2)} m</p>{/if}
<label>
  <span>Turn {turn}°</span>
  <input type="range" min="-180" max="180" aria-label="Turn the group" disabled={movable.length < 2} bind:value={turn} oninput={() => place((at) => turned(at, turn))} onchange={done} />
</label>
<label>
  <span>Spread {width}%</span>
  <input type="range" min="0" max="300" step="5" aria-label="Spread the group" disabled={movable.length < 2} bind:value={width} oninput={() => place((at) => spread(at, width / 100))} onchange={done} />
</label>
<label>
  <span>Scale {size}%</span>
  <input type="range" min="25" max="300" step="5" aria-label="Scale the group" disabled={movable.length < 2} bind:value={size} oninput={() => place((at) => scaled(at, size / 100))} onchange={done} />
</label>
<label>
  <span>Level {gain > 0 ? '+' : ''}{gain} dB</span>
  <input type="range" min="-24" max="12" step="0.5" aria-label="Level of the group" bind:value={gain} oninput={() => louder(gain)} onchange={done} />
</label>
<div class="two">
  <button aria-pressed={all('mute')} onclick={() => toggle('mute')}>Mute</button>
  <button aria-pressed={all('solo')} onclick={() => toggle('solo')}>Solo</button>
</div>

<style>
  header {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
  h2 {
    margin: 0;
  }
  p {
    margin: 0;
    font-size: 14px;
    color: var(--muted);
  }
  label {
    display: grid;
    font-size: 14px;
  }
  .two {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 8px;
  }
</style>
