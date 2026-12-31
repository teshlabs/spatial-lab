<script lang="ts">
  import { brief } from '../brief.ts';
  // The desk: a strip for each sound, group and return, side by side, and the headphones.
  import { onMount } from 'svelte';
  import { MODES, RETURN_LEVEL, SIGNALS, LEVEL_SLOTS, SPACE_LEVEL, type Mode, type Signal } from '../audio/engine.ts';
  import { levelText, OFF, toTravel } from '../console/fader.ts';
  import { SLOT_COLOURS } from '../console/slots.ts';
  import { membersOf, strips } from '../console/strips.ts';
  import { found } from '../find.ts';
  import { openDecision } from '../decisions.ts';
  import { EFFECTS } from '../effects.ts';
  import { sendsTo, SPACES, type Group, type Return, type Sound, type SpaceSlot } from '../project.ts';
  import { addSignal, addSounds, app, edit, openSpace, setMonitor, setReference, undo } from '../state.svelte.ts';
  import { hasLane, letGo, shown, steer } from '../steer.svelte.ts';
  import AutoMode from './AutoMode.svelte';
  import { Meters, PeakHold } from '../stage/meters.ts';
  import Dial from './console/Dial.svelte';
  import Fader from './console/Fader.svelte';
  import GroupDialog from './console/GroupDialog.svelte';
  import InsertsDialog from './console/InsertsDialog.svelte';
  import SoundDialog from './console/SoundDialog.svelte';
  import FileButton from './FileButton.svelte';
  import Reasons from './Reasons.svelte';
  import Switch from './Switch.svelte';
  import BedDialog from './BedDialog.svelte';
  import RecordDialog from './RecordDialog.svelte';
  import Templates from './Templates.svelte';
  import Transport from './Transport.svelte';

  /** Slots drawn on a strip; more effects than this are counted in the last. */
  const SHOWN = 4;
  /** Names that are wider than a strip, as they are written on one. */
  const SHORT: Partial<Record<keyof typeof EFFECTS, string>> = { harmattan: '3D reverb', suya: 'Saturator' };
  const modeName: Record<Mode, string> = { dry: 'Dry', near: 'Near', room: 'Room', far: 'Far' };

  // Narrowed, the desk shows only the sounds found, whatever group they are in.
  const list = $derived(
    !app.project ? []
    : app.find.trim()
      ? app.project.sounds.flatMap((s, index) => (found(app.project!, s, app.find) ? [{ key: s.id, kind: 'sound' as const, index }] : []))
      : strips(app.project, app.console.open),
  );
  let templating = $state(false);
  let bedding = $state(false);
  let capturing = $state(false);
  const open = $derived(app.project ? openDecision(app.project) : undefined);
  /** How many sounds send to the room (-1) or a space return. */
  const senders = (space: number) =>
    app.project?.sounds.filter((s) =>
      s.effects.some((e) => e.on && (space < 0 ? e.type === 'reverb' : e.type === 'harmattan' && sendsTo(e) === space)),
    ).length ?? 0;

  let inserts = $state<number | null>(null);
  let details = $state<number | null>(null);
  let grouped = $state<string | null>(null);
  let why = $state(false);

  function change(i: number, set: (s: Sound) => void, key = '') {
    edit((p) => set(p.sounds[i]!), key);
  }

  function changeGroup(id: string, set: (g: Group) => void, key = '') {
    edit((p) => set(p.groups.find((g) => g.id === id)!), key);
  }

  function changeReturn(i: number, set: (r: Return) => void, key = '') {
    edit((p) => set(p.returns[i]!), key);
  }

  function setMode(i: number, mode: Mode) {
    change(i, (s) => {
      s.mode = mode;
      s.room = 1;
    });
  }

  function fold(id: string) {
    const open = app.console.open;
    app.console.open = open.includes(id) ? open.filter((g) => g !== id) : [...open, id];
  }

  let root = $state<HTMLElement>();
  const meters = new Meters();
  const holds = new WeakMap<HTMLElement, PeakHold>();

  onMount(() => {
    let frame = 0;
    const draw = () => {
      frame = requestAnimationFrame(draw);
      if (!root || !app.project) return;
      meters.update(app.transport.levels, LEVEL_SLOTS, performance.now() / 1000);
      for (const bar of root.querySelectorAll<HTMLElement>('[data-meter]')) {
        const key = bar.dataset.meter!;
        let fill: number;
        if (key === 'out') {
          // What reaches the headphones, on the same scale as the other meters.
          const { db, dim } = app.monitor;
          const out = Math.max(...app.transport.ears) + (app.transport.playing ? db + (dim ? -20 : 0) : -200);
          fill = Math.min(1, Math.max(0, 1 + out / 48));
        } else if (key === 'return') fill = meters.fill(RETURN_LEVEL);
        else if (key.startsWith('space')) fill = meters.fill(SPACE_LEVEL + Number(key.slice(5)));
        // A group's meter is its loudest member's: its sounds are never added together.
        else fill = Math.max(0, ...key.split(',').map((i) => meters.fill(Number(i))));
        const clip = `inset(${((1 - fill) * 100).toFixed(1)}% 0 0 0)`;
        if (bar.style.clipPath !== clip) bar.style.clipPath = clip;
        let hold = holds.get(bar);
        if (!hold) holds.set(bar, (hold = new PeakHold()));
        const top = hold.update(fill, performance.now() / 1000);
        const mark = bar.nextElementSibling as HTMLElement;
        const at = `translateY(${((1 - top) * 100).toFixed(1)}%)`;
        if (mark.style.transform !== at) mark.style.transform = at;
        mark.classList.toggle('lit', top > 0);
      }
    };
    draw();
    return () => cancelAnimationFrame(frame);
  });
</script>

{#snippet channel(
  meter: string,
  fader: { db: number; label: string; ceiling?: number; driven?: boolean; set: (db: number) => void; release?: () => void },
)}
  <div class="travel">
    <Fader
      db={fader.db}
      label={fader.label}
      ceiling={fader.ceiling}
      driven={fader.driven}
      oninput={fader.set}
      onrelease={fader.release}
    />
    <div class="meter" aria-hidden="true"><i data-meter={meter}></i><b></b></div>
  </div>
{/snippet}

{#snippet plate(name: string, colour: string, db: number, press: (() => void) | null)}
  {#if press}
    <button class="plate" style:background={colour} onclick={press}>
      <b title={name}>{brief(name, 11)}</b><span>{levelText(db)}</span>
    </button>
  {:else}
    <div class="plate" style:background={colour}><b title={name}>{brief(name, 11)}</b><span>{levelText(db)}</span></div>
  {/if}
{/snippet}

{#if app.project}
  <div class="console" bind:this={root}>
    <ul class="bank" aria-label="Channels">
      {#each list as strip (strip.key)}
        {#if strip.kind === 'sound'}
          {const s = $derived(app.project!.sounds[strip.index]!)}
          {const names = $derived(s.effects.map((e) => e.type))}
          <li class="strip" data-testid="sound">
            <button class="slots" aria-label="Effects on {s.name}: {names.map((t) => EFFECTS[t].name).join(', ') || 'none'}" onclick={() => (inserts = strip.index)}>
              {#each { length: SHOWN }, k}
                {const type = $derived(names[k])}
                {#if type && k === SHOWN - 1 && names.length > SHOWN}
                  <span class="slot more">+{names.length - k}</span>
                {:else if type}
                  <span class={['slot', { off: !s.effects[k]!.on }]} style:background={SLOT_COLOURS[type][0]} style:color={SLOT_COLOURS[type][1]}>{SHORT[type] ?? EFFECTS[type].name}</span>
                {:else}
                  <span class="slot empty"></span>
                {/if}
              {/each}
            </button>
            <div class="place">
              <Dial index={strip.index} />
              {#if open?.soundId === s.id}
                <button class="why" aria-label="Why did you change {s.name}?" onclick={() => (why = true)}>?</button>
              {/if}
            </div>
            <select class="mode" aria-label="Mode of {s.name}" value={s.mode} onchange={(e) => setMode(strip.index, e.currentTarget.value as Mode)}>
              {#each MODES as mode}<option value={mode}>{modeName[mode]}</option>{/each}
            </select>
            {const db = $derived(shown(app.project!, s.id, 'gain', app.transport.frame))}
            {@render channel(`${strip.index}`, {
              db,
              label: `Level of ${s.name}`,
              driven: hasLane(app.project!, s.id, 'gain'),
              set: (db) => steer(s.id, 'gain', db, `level:${strip.index}`),
              release: () => letGo(s.id, 'gain'),
            })}
            <div class="ms">
              <button aria-label="Mute {s.name}" aria-pressed={s.mute} onclick={() => change(strip.index, (x) => (x.mute = !x.mute))}>M</button>
              <button aria-label="Solo {s.name}" aria-pressed={s.solo} onclick={() => change(strip.index, (x) => (x.solo = !x.solo))}>S</button>
            </div>
            {@render plate(s.name, s.colour, db, () => (details = strip.index))}
          </li>
        {:else if strip.kind === 'group'}
          {const g = $derived(strip.group)}
          {const unfolded = $derived(app.console.open.includes(g.id))}
          <li class="strip group" data-testid="group">
            <div class="slots"></div>
            <div class="place">
              <button class="count" aria-label="{g.name}: {strip.members.length} objects" aria-expanded={unfolded} onclick={() => fold(g.id)}>
                {strip.members.length}
              </button>
            </div>
            <div class="mode label">Group</div>
            {const db = $derived(shown(app.project!, g.id, 'gain', app.transport.frame))}
            {@render channel(membersOf(app.project!, g.id).join(), {
              db,
              label: `Level of ${g.name}`,
              driven: hasLane(app.project!, g.id, 'gain'),
              set: (db) => steer(g.id, 'gain', db, `level:${g.id}`),
              release: () => letGo(g.id, 'gain'),
            })}
            <div class="ms">
              <button aria-label="Mute {g.name}" aria-pressed={g.mute} onclick={() => changeGroup(g.id, (x) => (x.mute = !x.mute))}>M</button>
              <button aria-label="Solo {g.name}" aria-pressed={g.solo} onclick={() => changeGroup(g.id, (x) => (x.solo = !x.solo))}>S</button>
            </div>
            {@render plate(g.name, app.project.sounds[strip.members[0]!]!.colour, db, () => (grouped = g.id))}
          </li>
        {:else}
          {const r = $derived(app.project!.returns[strip.index]!)}
          {const space = $derived(SPACES.indexOf(r.id as (typeof SPACES)[number]))}
          {const inward = $derived(senders(space))}
          {const colours = $derived(SLOT_COLOURS[space < 0 ? 'reverb' : 'harmattan'])}
          <li class="strip" data-testid="return">
            <button
              class="slots"
              aria-label={space < 0 ? `Room of ${r.name}` : `Directional reverb of ${r.name}`}
              onclick={() => (space < 0 ? (app.screen = 'master') : openSpace(space as SpaceSlot))}
            >
              <span class="slot" style:background={colours[0]} style:color={colours[1]}>{space < 0 ? 'Reverb' : '3D reverb'}</span>
            </button>
            <div class="place"><div class="in" title="{inward} sending">{inward}<small>in</small></div></div>
            <div class="mode label">Return</div>
            {@render channel(space < 0 ? 'return' : `space${space}`, {
              db: r.gainDb,
              label: `Level of ${r.name}`,
              set: (db) => changeReturn(strip.index, (x) => (x.gainDb = db), `level:${r.id}`),
            })}
            <div class="ms">
              <button aria-label="Mute {r.name}" aria-pressed={r.mute} onclick={() => changeReturn(strip.index, (x) => (x.mute = !x.mute))}>M</button>
            </div>
            {@render plate(r.name, '#c89b5e', r.gainDb, null)}
          </li>
        {/if}
      {/each}
      <li class="add">
        <input type="search" aria-label="Find sounds" placeholder="Find" bind:value={app.find} />
        <button onclick={() => (templating = true)}>Templates</button>
        <button aria-pressed={!!(app.project!.bedBus?.eq?.on || app.project!.bedBus?.glue?.on)} onclick={() => (bedding = true)}>Bed</button>
        <FileButton label="Add sounds" multiple testid="add-sounds" onfiles={addSounds} />
        <button onclick={() => (capturing = true)}>Record a sound</button>
        <FileButton
          label={app.project.reference ? 'Replace stereo mix' : 'Add stereo mix'}
          testid="add-mix"
          onfiles={setReference}
        />
        <select
          aria-label="Add a test signal"
          value=""
          onchange={(e) => {
            if (e.currentTarget.value) void addSignal(e.currentTarget.value as Signal);
            e.currentTarget.value = '';
          }}
        >
          <option value="">Add test signal</option>
          {#each SIGNALS as signal}<option value={signal}>{signal}</option>{/each}
        </select>
        <p>
          {app.project.reference
            ? 'Stereo plays your stereo mix.'
            : 'Without a stereo mix, Stereo plays the sounds at these levels with nothing placed.'}
        </p>
      </li>
    </ul>

    <section class="strip phones" aria-label="Headphones">
      <div class="top">
        <button class="master" aria-label="Master: meters, tone and export" onclick={() => (app.screen = 'master')}>Master</button>
        <AutoMode />
      </div>
      <button class="limit" onclick={() => (app.limiter = true)}>Limiter</button>
      <div class="side"><Switch /></div>
      <div class="mark"><Transport /></div>
      {@render channel('out', {
        db: app.monitor.db,
        label: 'Headphone level',
        // Nothing above unity: there is nothing over full scale to give.
        ceiling: 0,
        set: (db) => setMonitor({ db }),
      })}
      <div class="ms">
        <button aria-pressed={app.monitor.dim} onclick={() => setMonitor({ dim: !app.monitor.dim })}>Dim</button>
        <button aria-pressed={app.monitor.mono} onclick={() => setMonitor({ mono: !app.monitor.mono })}>Mono</button>
        <button aria-label="Undo" disabled={!app.undoable} onclick={undo}>↶</button>
      </div>
      {@render plate('Headphones', '#ffb000', app.monitor.db, null)}
    </section>
  </div>

  {#if inserts !== null && app.project.sounds[inserts]}
    <InsertsDialog index={inserts} onclose={() => (inserts = null)} />
  {/if}
  {#if details !== null && app.project.sounds[details]}
    <SoundDialog index={details} onclose={() => (details = null)} />
  {/if}
  {#if grouped !== null}
    <GroupDialog id={grouped} onclose={() => (grouped = null)} />
  {/if}
  {#if capturing}<RecordDialog onclose={() => (capturing = false)} />{/if}
  {#if bedding}<BedDialog onclose={() => (bedding = false)} />{/if}
  {#if templating}<Templates onclose={() => (templating = false)} />{/if}
  {#if why}
    <dialog class="why" {@attach (d: HTMLDialogElement) => d.showModal()} onclose={() => (why = false)} aria-label="Reasons">
      <Reasons />
      <button class="primary" onclick={() => (why = false)}>Done</button>
    </dialog>
  {/if}
{/if}

<style>
  .console {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 144px;
    height: 100%;
  }
  .bank {
    display: flex;
    min-width: 0;
    margin: 0;
    padding: 0;
    overflow: auto hidden;
    list-style: none;
    scroll-snap-type: x proximity;
    background: #1a1612;
  }
  .strip {
    display: flex;
    flex: 0 0 92px;
    flex-direction: column;
    box-sizing: border-box;
    min-width: 0;
    min-height: 0;
    background: linear-gradient(90deg, #332d26, #26211b 40%, #211c17);
    border-right: 1px solid #0a0807;
    box-shadow: inset 1px 0 0 #4a4238;
    scroll-snap-align: start;
  }
  .group {
    background: linear-gradient(90deg, #3b3126, #2c241b 40%, #261f18);
  }
  .strip button,
  .strip select {
    min-width: 0;
  }
  /* The slots are one control, so that it is big enough to touch. */
  .slots {
    display: flex;
    flex: 0 1 107px;
    flex-direction: column;
    align-items: stretch;
    justify-content: flex-start;
    gap: 3px;
    height: 107px;
    min-height: 45px;
    padding: 4px 5px 0;
    overflow: hidden;
    background: none;
    border: 0;
    border-radius: 0;
    box-shadow: none;
  }
  .slot {
    flex: none;
    height: 23px;
    overflow: hidden;
    font-size: 14px;
    line-height: 23px;
    white-space: nowrap;
    text-align: center;
    border-radius: 3px;
    box-shadow: inset 0 1px 0 #ffffff2e, 0 1px 3px #000;
  }
  .slot.off {
    opacity: 0.45;
  }
  .slot.empty,
  .slot.more {
    background: #14110d;
    box-shadow: inset 0 1px 3px #000;
  }
  .place {
    position: relative;
    display: flex;
    flex: none;
    justify-content: center;
    height: 58px;
    padding-top: 2px;
  }
  .why {
    position: absolute;
    top: 0;
    right: -2px;
    width: 40px;
    height: 40px;
    padding: 0 0 14px 14px;
    color: var(--amber);
    background: radial-gradient(circle at 68% 32%, #14110d 11px, #ffb000 12px, transparent 13px);
    border: 0;
    box-shadow: none;
  }
  .count,
  .in {
    box-sizing: border-box;
    min-height: 56px;
    display: flex;
    align-items: center;
    justify-content: center;
    width: 56px;
    height: 56px;
    font-size: 20px;
    font-weight: 700;
    color: #ffc46b;
    background: #17130f;
    border: 1px solid #4a4238;
    border-radius: 50%;
    box-shadow: inset 0 2px 5px #000;
  }
  .count[aria-expanded='true'] {
    color: #1a1208;
    background: var(--amber);
  }
  .in {
    flex-direction: column;
    line-height: 18px;
  }
  .in small {
    font-size: 14px;
  }
  .mode {
    flex: none;
    height: 44px;
    min-height: 44px;
    margin: 0;
    padding: 0;
    font-size: 14px;
    text-align: center;
    text-align-last: center;
    color: #ffc46b;
    background: none;
    border: 0;
    box-shadow: none;
    appearance: none;
  }
  .mode option {
    background: #2a251e;
  }
  .label {
    line-height: 40px;
  }
  .travel {
    display: flex;
    flex: 1;
    justify-content: center;
    gap: 6px;
    min-height: 44px;
    padding: 2px 0 4px;
  }
  .meter {
    position: relative;
    width: 9px;
    margin: 4px 0;
    background: repeating-linear-gradient(#14110d 0 3px, transparent 3px 6px), #2b261f;
  }
  .meter i {
    display: block;
    height: 100%;
    background: repeating-linear-gradient(transparent 0 2px, #0000 2px 3px, transparent 3px),
      linear-gradient(#ff7a5c 0 4%, #ffb000 4% 16%, #c9cf7a 16%);
    mask: repeating-linear-gradient(#000 0 3px, transparent 3px 6px);
    clip-path: inset(100% 0 0 0);
  }
  /* The peak mark rides a box the height of the meter, so moving it costs no layout. */
  .meter b {
    position: absolute;
    inset: 0;
    opacity: 0;
    pointer-events: none;
  }
  .meter b::after {
    content: '';
    position: absolute;
    top: 0;
    left: 0;
    right: 0;
    height: 2px;
    background: var(--text);
  }
  .meter b:global(.lit) {
    opacity: 1;
  }
  .ms {
    display: flex;
    flex: none;
    justify-content: center;
    gap: 2px;
    padding-bottom: 2px;
  }
  .ms button {
    width: 44px;
    height: 44px;
    padding: 0;
    font-size: 14px;
    font-weight: 700;
  }
  .strip .plate {
    display: flex;
    flex: none;
    flex-direction: column;
    justify-content: center;
    height: 40px;
    padding: 0 2px;
    color: #17100a;
    text-align: center;
    border: 0;
    border-radius: 0;
    box-shadow: none;
  }
  .plate b {
    max-width: 100%;
    overflow: hidden;
    font-size: 15px;
    line-height: 19px;
    white-space: nowrap;
    text-overflow: ellipsis;
  }
  .plate span {
    font-size: 14px;
    line-height: 15px;
  }
  .add {
    display: flex;
    flex: 0 0 172px;
    flex-direction: column;
    gap: 6px;
    min-height: 0;
    padding: 8px 10px;
    overflow-y: auto;
  }
  .add > :global(*) {
    flex: none;
  }
  .add p {
    margin: 0;
    font-size: 14px;
    color: var(--muted);
  }
  .phones {
    border-left: 3px solid #0a0807;
  }
  .top {
    display: flex;
    flex: none;
    gap: 3px;
    height: 40px;
    margin: 3px 3px 2px;
  }
  .top :global(button) {
    flex: 1;
    min-width: 0;
    padding: 0;
    font-size: 14px;
  }
  .limit {
    flex: none;
    height: 44px;
    min-height: 44px;
    margin: 0 3px 3px;
    padding: 0;
    font-size: 14px;
    font-weight: 700;
    color: var(--amber);
    background: #14100c;
  }
  .side {
    display: flex;
    flex: none;
    justify-content: center;
  }
  .mark {
    --transport-cell: 44px;
    display: flex;
    flex: none;
    justify-content: center;
  }
  dialog.why {
    width: 320px;
  }
  dialog.why button {
    display: flex;
    margin: 8px 0 0 auto;
  }
</style>
