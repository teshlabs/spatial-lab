<script lang="ts">
  import { backable } from '../back.ts';
  // What can be done with a sound, opened on it: a double tap, a long press or a right click.
  import { RATE, ZONES, type Zone } from '../audio/engine.ts';
  import { copy } from '../copy.ts';
  import { EFFECTS } from '../effects.ts';
  import { describe, fromXyz } from '../motion.ts';
  import { MOVES, movePath, ride, startOf, type Move } from '../moves.ts';
  import { fresh, PLACES_EXACT } from '../places.ts';
  import { laneOf, setPoints, spanAt } from '../session/view.ts';
  import { SETUPS } from '../setups.ts';
  import { speakersOf } from '../speakers.ts';
  import { MOST_OBJECTS } from '../export/adm.ts';
  import { ENVIRONMENTS, type Environment } from '../environments.ts';
  import { pair } from '../group-move.ts';
  import { atBox, boxOf, isStandard } from '../project.ts';
  import { app, edit, toggle } from '../state.svelte.ts';
  import { hint, letGo, shown, steer, whereAt } from '../steer.svelte.ts';

  let { index, x, y, onclose }: { index: number; x: number; y: number; onclose: () => void } = $props();

  const sound = $derived(app.project!.sounds[index]!);
  const spot = $derived(fromXyz(...whereAt(app.project!, sound, app.transport.frame)));
  const level = $derived(shown(app.project!, sound.id, 'gain', app.transport.frame));
  // The tempo and bar where the playhead is.
  const here = $derived(spanAt({ ...app.project!.tempo, bpm: app.project!.tempo.bpm ?? 120 }, app.transport.frame));
  let bars = $state(2);
  let tab = $state<'place' | 'shape' | 'move' | 'speakers'>('place');
  const layout = $derived(app.project!.layout);
  const speakers = $derived(speakersOf(layout));
  const sends = $derived(sound.sends ?? {});
  const sent = $derived(speakers.filter((s) => s.at && sends[s.name]).map((s) => s.name));
  const standard = $derived(isStandard(app.project!));
  const place = $derived(boxOf(spot));
  const AXES = [['Left to right', 'left', 'right'], ['Back to front', 'back', 'front'], ['Height', 'below', 'above']] as const;
  const ZONE_NAMES: Record<Zone, string> = {
    all: 'All speakers', 'no-back': 'Not the back', 'no-sides': 'Not the sides', screen: 'Front only', surround: 'Surrounds only', 'no-heights': 'No height speakers',
  };
  const objects = $derived(app.project!.sounds.reduce((n, s) => n + (s.bed ? 0 : s.channels), 0));
  // The second room model's rooms take each sound's share; measured rooms and the car have no
  // reflections of their own to turn up or down.
  const room = $derived((ENVIRONMENTS as readonly Environment[]).find((e) => e.id === app.project!.environment));
  const shares = $derived(app.project!.rooms && room?.second && sound.mode !== 'dry'
    ? ([['early', 'Early reflections'], ['tail', 'Room tail']] as const).filter(([key]) => key === 'tail' || room.second!.model === 1)
    : []);
  const HEARD = { off: 'Off', near: 'Near', mid: 'Mid', far: 'Far' } as const;
  const percent = (v: number) => `${Math.round(Math.abs(v) * 100)}%`;

  /** Moves the sound along one side of the room. A recorded movement is taken off. */
  function along(axis: number, to: number) {
    const next: [number, number, number] = [...place];
    next[axis] = to;
    edit((p) => Object.assign(p.sounds[index]!, { ...atBox(...next), motion: null, sends: undefined }), `box:${index}`, 1000);
  }

  /** Sets part of the sound's shape, leaving it out of the song where it is the usual. */
  function shape(key: 'facing' | 'opening' | 'muffle', value: number, usual: number) {
    edit((p) => (p.sounds[index]![key] = value === usual ? undefined : value), `${key}:${index}`, 1000);
  }

  /** How long a move takes, in seconds: whole bars at the song's tempo. */
  const length = $derived((bars * here.beats * 60) / here.bpm);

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
    edit((p) => Object.assign(p.sounds[index]!, { azimuth, elevation, distance: 1, motion: null, sends: undefined }));
    onclose();
  }

  /** A speaker at nothing is taken off the list, and the last one gone places the sound again. */
  function send(name: string, percent: number) {
    edit((p) => {
      const s = p.sounds[index]!;
      const next = { ...s.sends, [name]: percent };
      if (!percent) delete next[name];
      s.sends = Object.keys(next).length ? next : undefined;
    });
  }

  /** A tap adds the speaker at full level, and a second tap takes it off. */
  function tap(name: string) {
    send(name, sends[name] ? 0 : 100);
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

<div class="behind" role="presentation" {@attach backable(onclose)} onpointerdown={onclose}></div>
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
    <p>{sent.length ? `From ${sent.join(', ')}` : describe(spot)}</p>
    <p>{sound.effects.length ? sound.effects.map((e) => EFFECTS[e.type].name + (e.on ? '' : ' (off)')).join(', ') : 'No effects'}</p>
    <label class="level">
      Volume <output>{level.toFixed(1)} dB</output>
      <input
        type="range"
        aria-label="Volume of {sound.name}"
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
      <button aria-pressed={tab === 'shape'} onclick={() => (tab = 'shape')}>Shape</button>
      <button aria-pressed={tab === 'move'} onclick={() => (tab = 'move')}>Move and fade</button>
      <button aria-pressed={tab === 'speakers'} onclick={() => (tab = 'speakers')}>Speakers</button>
    </div>
    {#if tab === 'place'}
      {#if standard}
        {#each AXES as [name, low, high], axis (name)}
          <label class="level">
            {name} <output>{Math.abs(place[axis]!) < 0.005 ? 'centre' : `${percent(place[axis]!)} ${place[axis]! < 0 ? low : high}`}</output>
            <input type="range" aria-label={name} min="-1" max="1" step="0.01" value={place[axis]} oninput={(e) => along(axis, +e.currentTarget.value)} />
          </label>
        {/each}
        <label class="level">
          Size <output>{percent(sound.size ?? 0)}</output>
          <input type="range" aria-label="Size" min="0" max="1" step="0.01" value={sound.size ?? 0} oninput={(e) => edit((p) => (p.sounds[index]!.size = +e.currentTarget.value || undefined), `size:${index}`, 1000)} />
        </label>
        <div class="two">
          <button aria-pressed={!!sound.snap} onclick={() => edit((p) => (p.sounds[index]!.snap = !p.sounds[index]!.snap || undefined))}>Snap to speaker</button>
          <select aria-label="Zones" value={sound.zones ?? 'all'} onchange={(e) => edit((p) => (p.sounds[index]!.zones = e.currentTarget.value === 'all' ? undefined : (e.currentTarget.value as Zone)))}>
            {#each ZONES as zone}<option value={zone}>{ZONE_NAMES[zone]}</option>{/each}
          </select>
        </div>
      {/if}
      {#if layout !== 'free'}
        <div class="two" role="group" aria-label="In an Atmos file">
          <button aria-pressed={!sound.bed} onclick={() => edit((p) => (p.sounds[index]!.bed = undefined))}>Object</button>
          <button aria-pressed={!!sound.bed} onclick={() => edit((p) => (p.sounds[index]!.bed = true))}>Bed</button>
        </div>
        <p>{Math.min(objects, MOST_OBJECTS)} of {MOST_OBJECTS} objects{objects > MOST_OBJECTS ? `; ${objects - MOST_OBJECTS} more go to the bed` : ''}</p>
      {/if}
      {#each shares as [key, name] (key)}
        <label class="level">
          {name} <output>{percent(sound[key] ?? 1)}</output>
          <input type="range" aria-label={name} min="0" max="2" step="0.05" value={sound[key] ?? 1} oninput={(e) => edit((p) => (p.sounds[index]![key] = +e.currentTarget.value === 1 ? undefined : +e.currentTarget.value), `${key}:${index}`, 1000)} />
        </label>
      {/each}
      {#if layout !== 'free'}
        <label class="level">Headphones, in an ADM file
          <select value={sound.binaural ?? 'mid'} onchange={(e) => edit((p) => (p.sounds[index]!.binaural = e.currentTarget.value === 'mid' ? undefined : (e.currentTarget.value as keyof typeof HEARD)), `binaural:${index}`, 1000)}>
            {#each Object.entries(HEARD) as [value, said] (value)}<option {value}>{said}</option>{/each}
          </select>
        </label>
      {/if}
      {#if app.project!.sounds.length > 1}
        <label class="level">Moves with
          <select aria-label="Moves with" value={sound.pair?.with ?? ''} onchange={(e) => edit((p) => pair(p, sound.id, e.currentTarget.value || null, sound.pair?.mirror ?? true))}>
            <option value="">No other sound</option>
            {#each app.project!.sounds as other (other.id)}{#if other.id !== sound.id}<option value={other.id}>{other.name}</option>{/if}{/each}
          </select>
        </label>
        {#if sound.pair}
          <div class="two" role="group" aria-label="How the pair moves">
            <button aria-pressed={sound.pair.mirror} onclick={() => edit((p) => pair(p, sound.id, sound.pair!.with, true))}>Mirrored</button>
            <button aria-pressed={!sound.pair.mirror} onclick={() => edit((p) => pair(p, sound.id, sound.pair!.with, false))}>Linked</button>
          </div>
        {/if}
      {/if}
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
    {:else if tab === 'shape'}
      {#if sound.mode === 'dry'}
        <p>A dry sound is not placed, so it has no shape in the room.</p>
      {:else}
        <label class="level">
          Faces <output>{!sound.facing ? 'you' : Math.abs(sound.facing) === 180 ? 'away' : `${Math.abs(sound.facing)}° ${sound.facing > 0 ? 'left' : 'right'} of you`}</output>
          <input type="range" aria-label="Faces" min="-180" max="180" step="5" value={sound.facing ?? 0} oninput={(e) => shape('facing', +e.currentTarget.value, 0)} />
        </label>
        <label class="level">
          Opening <output>{(sound.opening ?? 360) >= 360 ? 'all round' : `${sound.opening}°`}</output>
          <input type="range" aria-label="Opening" min="30" max="360" step="10" value={sound.opening ?? 360} oninput={(e) => shape('opening', +e.currentTarget.value, 360)} />
        </label>
        <p>Turned away from you it is quieter and duller, and a narrow opening puts less into the room.</p>
        <label class="level">
          Muffle <output>{percent(sound.muffle ?? 0)}</output>
          <input type="range" aria-label="Muffle" min="0" max="1" step="0.05" value={sound.muffle ?? 0} oninput={(e) => shape('muffle', +e.currentTarget.value, 0)} />
        </label>
        <button aria-pressed={!!sound.doppler} onclick={() => edit((p) => (p.sounds[index]!.doppler = !p.sounds[index]!.doppler || undefined))}>Doppler</button>
        <p>With Doppler, a sound arrives as late as its distance makes it, so one that moves changes pitch.</p>
      {/if}
    {:else if tab === 'speakers'}
      {#if speakers.length}
        <h4>Play it from chosen speakers, {SETUPS[layout].name}</h4>
        <div class="three">
          {#each speakers.filter((s) => s.at) as { name } (name)}
            <button aria-pressed={!!sends[name]} onclick={() => tap(name)}>
              {name}{sends[name] ? ` ${sends[name]}%` : ''}
            </button>
          {/each}
        </div>
        {#each sent as name (name)}
          <label class="level">
            Level in {name} <output>{sends[name]}%</output>
            <input type="range" aria-label="Level in {name}" min="5" max="100" step="5" value={sends[name]} onchange={(e) => send(name, +e.currentTarget.value)} />
          </label>
        {/each}
        {#if speakers.some((s) => !s.at)}
          <label class="level">
            Subwoofer <output>{sound.lfe ?? 0}%</output>
            <input type="range" aria-label="Subwoofer" min="0" max="100" step="5" value={sound.lfe ?? 0} onchange={(e) => edit((p) => (p.sounds[index]!.lfe = +e.currentTarget.value || undefined))} />
          </label>
        {/if}
        <button disabled={!sent.length} onclick={() => edit((p) => (p.sounds[index]!.sends = undefined))}>Back to its place in the room</button>
      {:else}
        <p>Choose a speaker setup to send sounds to speakers.</p>
        <div class="three">
          {#each ['stereo', '5.1', '7.1', '7.1.4', '9.1.6', '22.2'] as const as choice (choice)}
            <button onclick={() => edit((p) => (p.layout = choice))}>{SETUPS[choice].name}</button>
          {/each}
        </div>
      {/if}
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
    font-size: 14px;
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
    font-size: 14px;
    color: var(--muted);
  }
  .level {
    display: grid;
    grid-template-columns: 1fr auto;
    font-size: 14px;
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
  .tabs {
    grid-template-columns: repeat(4, auto);
  }
  .bars {
    grid-template-columns: repeat(4, 1fr);
  }
  .writes {
    color: #fff3dd;
    background: #8b2f22;
  }
</style>
