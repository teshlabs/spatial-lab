<script lang="ts">
  // What can be done with a sound, opened on it: a double tap, a long press or a right click.
  import { RATE } from '../audio/engine.ts';
  import { copy } from '../copy.ts';
  import { EFFECTS } from '../effects.ts';
  import { describe, fromXyz } from '../motion.ts';
  import { MOVES, movePath, ride, startOf, type Move } from '../moves.ts';
  import { fresh, PLACES_EXACT } from '../places.ts';
  import { laneOf, setPoints } from '../session/view.ts';
  import { app, edit, toggle } from '../state.svelte.ts';
  import { hint, letGo, shown, steer, whereAt } from '../steer.svelte.ts';

  let { index, x, y, onclose }: { index: number; x: number; y: number; onclose: () => void } = $props();

  const sound = $derived(app.project!.sounds[index]!);
  const spot = $derived(fromXyz(...whereAt(app.project!, sound, app.transport.frame)));
  const level = $derived(shown(app.project!, sound.id, 'gain', app.transport.frame));
  const beats = $derived(app.project!.tempo.beats);
  let bars = $state(2);
  let tab = $state<'place' | 'move'>('place');
  /** How long a move takes, in seconds: whole bars at the song's tempo. */
  const length = $derived((bars * beats * 60) / (app.project!.tempo.bpm ?? 120));

  const RIDES = [
    ['in', 'Fade in', -36, 0],
    ['out', 'Fade out', 0, -60],
    ['swell', 'Swell', -12, 0],
  ] as const;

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

  function move(kind: Move) {
    const path = movePath(kind, spot, app.transport.frame / RATE, length);
    edit((p) => Object.assign(p.sounds[index]!, startOf(path), { motion: path, through: false }));
    hint(`${sound.name}: ${MOVES.find(([id]) => id === kind)![1].toLowerCase()} over ${bars === 1 ? '1 bar' : `${bars} bars`}. Undo takes it back.`);
    onclose();
  }

  function fade(name: string, from: number, to: number) {
    const start = Math.round(app.transport.frame);
    const own = sound.gainDb;
    edit((p) => {
      const lane = copy(laneOf(p, sound.id, 'gain')?.points ?? []);
      setPoints(p, sound.id, 'gain', ride(lane, own, own + from, own + to, start, start + Math.round(length * RATE)));
    });
    hint(`${sound.name}: ${name.toLowerCase()} written from here.`);
    onclose();
  }

  /** Puts the sound exactly there, 1 m out. A recorded movement is taken off. */
  function put(azimuth: number, elevation: number) {
    edit((p) => Object.assign(p.sounds[index]!, { azimuth, elevation, distance: 1, motion: null }));
    onclose();
  }

  /** Latch: what is moved while the song plays stays written until it stops. */
  function write() {
    const on = app.auto === 'read';
    app.auto = on ? 'latch' : 'read';
    if (on && !app.transport.playing) toggle();
    if (on) hint('Writing: drag the sound, or move its volume, while the song plays.');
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
  <div class="side">
    <h3><i style:background={sound.colour}></i>{sound.name}</h3>
    <p>{describe(spot)}</p>
    <p>{sound.effects.length ? sound.effects.map((e) => EFFECTS[e.type].name + (e.on ? '' : ' (off)')).join(', ') : 'No effects'}</p>
    <label class="level">
      Volume <output>{level.toFixed(1)} dB</output>
      <input
        type="range"
        min="-60"
        max="12"
        step="0.1"
        value={level}
        oninput={(e) => steer(sound.id, 'gain', +e.currentTarget.value, `level:${index}`, 1000)}
        onchange={() => letGo(sound.id, 'gain')}
      />
    </label>
    <button class={{ writes: app.auto !== 'read' }} onclick={write}>{app.auto === 'read' ? 'Record moves and volume' : 'Stop writing'}</button>
    <div class="two">
      <button aria-pressed={sound.solo} onclick={() => edit((p) => (p.sounds[index]!.solo = !p.sounds[index]!.solo))}>Solo</button>
      <button aria-pressed={sound.mute} onclick={() => edit((p) => (p.sounds[index]!.mute = !p.sounds[index]!.mute))}>Mute</button>
      <button onclick={() => go('rack')}>Effects</button>
      <button onclick={() => go('motion')}>Motion</button>
    </div>
  </div>
  <div class="side">
    <div class="tabs" role="group" aria-label="What to do">
      <button aria-pressed={tab === 'place'} onclick={() => (tab = 'place')}>Place</button>
      <button aria-pressed={tab === 'move'} onclick={() => (tab = 'move')}>Move and fade</button>
    </div>
    {#if tab === 'place'}
      <h4>Put it exactly</h4>
      <div class="three">
        {#each PLACES_EXACT as [name, azimuth, elevation] (name)}
          <button aria-pressed={!sound.motion && spot.azimuth === azimuth && spot.elevation === elevation} onclick={() => put(azimuth, elevation)}>{name}</button>
        {/each}
      </div>
      <button
        aria-pressed={sound.mode === 'dry'}
        onclick={() => {
          edit((p) => Object.assign(p.sounds[index]!, { ...fresh(p.sounds[index]!), mode: 'dry' }));
          onclose();
        }}>As in the stereo file (no 3D)</button
      >
      <button
        onclick={() => {
          edit((p) => Object.assign(p.sounds[index]!, fresh(p.sounds[index]!)));
          onclose();
        }}>Reset to how it loaded</button
      >
    {:else}
      <div class="bars" role="group" aria-label="Length of a move">
        {#each [1, 2, 4, 8] as n}
          <button aria-pressed={bars === n} onclick={() => (bars = n)}>{n} {n === 1 ? 'bar' : 'bars'}</button>
        {/each}
      </div>
      <h4>Pan from the playhead</h4>
      <div class="two">
        {#each MOVES as [id, name]}
          <button onclick={() => move(id)}>{name}</button>
        {/each}
      </div>
      <h4>Volume from the playhead</h4>
      <div class="three">
        {#each RIDES as [id, name, from, to] (id)}
          <button onclick={() => fade(name, from, to)}>{name}</button>
        {/each}
      </div>
      <button
        disabled={!sound.motion}
        onclick={() => {
          edit((p) => (p.sounds[index]!.motion = null));
          onclose();
        }}>Stop moving</button
      >
    {/if}
  </div>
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
    display: grid;
    grid-template-columns: 190px 270px;
    gap: 10px;
    max-width: calc(100% - 8px);
    max-height: calc(100% - 8px);
    overflow-y: auto;
    padding: 8px;
    background: var(--panel);
    border: 1px solid var(--line);
    border-radius: 6px;
    box-shadow: 0 6px 20px #000c;
  }
  .side {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  h3 {
    display: flex;
    align-items: center;
    gap: 6px;
    margin: 0;
  }
  h4 {
    margin: 2px 0 0;
    font-size: 13px;
    font-weight: 600;
    color: var(--muted);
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
  .level {
    display: grid;
    grid-template-columns: 1fr auto;
    font-size: 13px;
  }
  .level input {
    grid-column: 1 / -1;
    width: 100%;
  }
  .two,
  .three,
  .bars,
  .tabs {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 4px;
  }
  .three {
    grid-template-columns: repeat(3, 1fr);
  }
  .bars {
    grid-template-columns: repeat(4, 1fr);
  }
  .writes {
    color: #fff3dd;
    background: #8b2f22;
  }
</style>
