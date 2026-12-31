<script lang="ts">
  import { hasCable, hasLane, letGo, shown as readingOf, steer } from '../steer.svelte.ts';
  import AutoMode from './AutoMode.svelte';
  import { EFFECTS, isInsert, MAX_DELAYS, MAX_FANS, MAX_INSERTS, MAX_SLOWS, MAX_TRIOS, MAX_TUNES, swapSides, type Effect, type FxType } from '../effects.ts';
  import { addable, addEffect, addSpace, app, edit, freezeSound, openGiveWay, openGlue, openSpace, unfreezeSound } from '../state.svelte.ts';
  import { inserts, isFrozen, spaceOf, type SpaceSlot } from '../project.ts';
  import InsertsDialog from './console/InsertsDialog.svelte';
  import PatchBay from './PatchBay.svelte';
  import SongRoom from './SongRoom.svelte';
  import TileArt from './TileArt.svelte';
  import { CATEGORIES, CATEGORY, RECORDING, TILES, type Category, type Tile } from './tiles.ts';
  import Contour from './faces/Contour.svelte';
  import Eko from './faces/Eko.svelte';
  import GiveWay from './faces/GiveWay.svelte';
  import GiveWayFrame from './faces/GiveWayFrame.svelte';
  import Mainland from './faces/Mainland.svelte';
  import Danfo from './faces/Danfo.svelte';
  import Suya from './faces/Suya.svelte';
  import Oriki from './faces/Oriki.svelte';
  import Palmwine from './faces/Palmwine.svelte';
  import Gangan from './faces/Gangan.svelte';
  import Owambe from './faces/Owambe.svelte';
  import Keke from './faces/Keke.svelte';
  import Festac from './faces/Festac.svelte';
  import GoSlow from './faces/GoSlow.svelte';
  import Lagoon from './faces/Lagoon.svelte';
  import Space from './faces/Space.svelte';
  import Knob from './Knob.svelte';
  import { fromPreset, PRESETS, presetOf } from '../presets.ts';
  import PluginFrame from './PluginFrame.svelte';

  /** A group or a space return in hand, in place of a sound. */
  let bus = $state<{ group: string } | { space: SpaceSlot } | null>(null);
  let chain = $state(false);
  let rooms = $state(false);
  let refusal = $state('');
  let all = $state(false);
  let category = $state<Category | null>(null);
  let search = $state('');
  const looking = $derived(search.trim().toLowerCase());

  const sounds = $derived(app.project?.sounds ?? []);
  const index = $derived(Math.min(app.selected, sounds.length - 1));
  const sound = $derived(sounds[index]);
  const group = $derived(bus && 'group' in bus ? app.project?.groups.find((g) => g.id === (bus as { group: string }).group) : undefined);
  const slot = $derived(bus && 'space' in bus ? bus.space : null);
  const missing = $derived(sound ? addable(app.project!, sound) : []);

  const onTarget = $derived.by((): string[] => {
    if (group) return [group.glue ? 'mainland' : '', group.giveWay ? 'giveway' : ''].filter(Boolean);
    if (slot !== null) return spaceOf(app.project!, slot) ? ['harmattan'] : [];
    return sound?.effects.map((e) => e.type) ?? [];
  });
  const targetName = $derived(group?.name ?? (slot !== null ? `Space ${slot + 1}` : (sound?.name ?? '')));
  // A plugin the sound already has is always shown.
  // Looking for one finds it wherever it is kept, the recording effects included.
  const tiles = $derived(
    TILES.filter((t) =>
      looking
        ? `${t.name} ${t.kind} ${CATEGORY[t.type]}`.toLowerCase().includes(looking)
        : category
          ? CATEGORY[t.type] === category
          : all || t.type === 'limiter' || !RECORDING.includes(t.type) || onTarget.includes(t.type),
    ),
  );
  const targetKey = $derived(group ? `g:${group.id}` : slot !== null ? `r:${slot}` : `s:${index}`);

  function aim(key: string) {
    const [kind, which] = [key.slice(0, 1), key.slice(2)];
    refusal = '';
    bus = kind === 'g' ? { group: which } : kind === 'r' ? { space: Number(which) as SpaceSlot } : null;
    if (kind === 's') app.selected = Number(which);
  }

  /** Why the sound in hand cannot take a plugin. */
  function why(type: FxType): string {
    const name = EFFECTS[type].name;
    if (type === 'mainland') return `${name} holds a group together. Choose a group above to add it.`;
    if (isInsert(type) && isFrozen(app.project!, sound!)) return `${sound!.name} is frozen. Unfreeze it to add ${name}.`;
    if (isInsert(type) && inserts(sound!).length >= MAX_INSERTS) return `${sound!.name} has ${MAX_INSERTS} plugins in line already.`;
    const most: Partial<Record<FxType, number>> = {
      delay: MAX_DELAYS, owambe: MAX_FANS, keke: MAX_TRIOS, goslow: MAX_SLOWS, oriki: MAX_TUNES,
    };
    return `All ${most[type]} of ${name} are in use. Remove one from another sound to add it here.`;
  }

  /** Opens the plugin where it is, or adds it to what is in hand and opens it. */
  function tap(type: Tile) {
    refusal = '';
    if (type === 'limiter') {
      app.limiter = true;
      app.screen = 'master';
      return;
    }
    const name = EFFECTS[type].name;
    if (group) {
      if (type === 'mainland') openGlue(group.id);
      else if (type === 'giveway') openGiveWay({ group: group.id });
      else refusal = `A group is a fader over its sounds, which stay apart. It takes Bus compressor and Ducking, not ${name}.`;
    } else if (slot !== null) {
      if (type !== 'harmattan') refusal = `A space return takes Directional reverb, not ${name}.`;
      else {
        if (!spaceOf(app.project!, slot)) addSpace(slot);
        openSpace(slot);
      }
    } else if (onTarget.includes(type)) {
      app.face = type;
    } else if (!missing.includes(type)) {
      refusal = why(type);
    } else {
      addEffect(index, type);
      app.face = type;
    }
  }

  function change(f: (effects: Effect[]) => Effect[] | void, key = '') {
    edit((p) => {
      const s = p.sounds[index]!;
      const next = f(s.effects);
      if (next) s.effects = next;
    }, key);
  }

  // A refusal goes by itself, so that it does not sit over the tiles.
  $effect(() => {
    if (!refusal) return;
    const wait = setTimeout(() => (refusal = ''), 5000);
    return () => clearTimeout(wait);
  });

  const set = (type: FxType, k: number, value: number) =>
    steer(sound!.id, `fx.${type}.${k}`, value, `fx:${index}:${type}:${k}`);

  const shown = $derived(sound?.effects.find((e) => e.type === app.face));
  const frozen = $derived(!!sound && isFrozen(app.project!, sound));
  // A frozen sound's inserts are in its audio, so they cannot be changed until it is unfrozen.
  const fixed = (type: FxType) => frozen && isInsert(type);

  // An undo can take away the effect whose face is up.
  $effect(() => {
    if (app.face && !shown) app.face = null;
  });

  const toggle = (type: FxType) =>
    change((effects) => {
      const e = effects.find((x) => x.type === type)!;
      e.on = !e.on;
    });

  /** Whether a lane is moving this control. */
  const moved = (type: FxType, k: number) =>
    hasLane(app.project!, sound!.id, `fx.${type}.${k}`) || hasCable(app.project!, sound!.id, `fx.${type}.${k}`);

  /** The control's value, or where its lane has it at this moment. */
  const reading = (type: FxType, k: number) => readingOf(app.project!, sound!.id, `fx.${type}.${k}`, app.transport.frame);
</script>

{#if app.project && sound}
  <div class="rack">
    <header>
      <h1>Rack</h1>
      <select aria-label="Add to" value={targetKey} onchange={(e) => aim(e.currentTarget.value)}>
        <optgroup label="Objects">
          {#each sounds as each, i (each.id)}<option value="s:{i}">{i + 1} {each.name}</option>{/each}
        </optgroup>
        {#if app.project.groups.length}
          <optgroup label="Groups">
            {#each app.project.groups as each (each.id)}<option value="g:{each.id}">{each.name}</option>{/each}
          </optgroup>
        {/if}
        <optgroup label="Returns">
          <option value="r:0">Space 1</option>
          <option value="r:1">Space 2</option>
        </optgroup>
      </select>
      {#if bus}
        <p class="on">{onTarget.length ? onTarget.map((t) => EFFECTS[t as FxType].name).join(', ') : 'Nothing yet'}</p>
      {:else}
        <button class="on" aria-label="Effects on {sound.name}" onclick={() => (chain = true)}>
          {sound.effects.length ? sound.effects.map((e) => EFFECTS[e.type].name).join(', ') : 'Nothing yet'}
        </button>
      {/if}
      <button onclick={() => (app.bay = true)}>Patch bay</button>
      <AutoMode />
      <button onclick={() => (app.screen = 'master')}>Tone</button>
      <button onclick={() => (app.screen = 'motion')}>Movement</button>
      <button onclick={() => (rooms = true)}>Room</button>
    </header>

    <div class="filters" role="group" aria-label="Kinds of effect">
      <button aria-pressed={!category && !looking} onclick={() => ((category = null), (search = ''))}>All</button>
      {#each CATEGORIES as each}
        <button aria-pressed={category === each && !looking} onclick={() => ((category = each), (search = ''))}>{each}</button>
      {/each}
      <input type="search" aria-label="Search effects" placeholder="Search" bind:value={search} />
    </div>

    <div class="tiles">
      {#each tiles as tile (tile.type)}
        {const here = $derived(tile.type !== 'limiter' && onTarget.includes(tile.type))}
        <button
          class={['tile', tile.type, { here }]}
          aria-label="{tile.type === 'limiter' || here ? 'Open' : 'Add'} {tile.name}"
          onclick={() => tap(tile.type)}
        >
          <TileArt type={tile.type} />
          <span class="title">{tile.name}</span>
          <span class="kind">{tile.kind}</span>
        </button>
      {/each}
      {#if !category && !looking}
        <button class="tile more" aria-pressed={all} onclick={() => (all = !all)}>
          <span class="title">{all ? 'Fewer' : 'More'}</span>
          <span class="kind">Recording effects</span>
        </button>
      {:else if !tiles.length}
        <p class="none">Nothing called that.</p>
      {/if}
    </div>
    {#if refusal}<p class="refusal" role="status">{refusal}</p>{/if}
    {#if app.bay}<PatchBay onclose={() => (app.bay = false)} />{/if}
  </div>

  {#if chain}<InsertsDialog {index} onclose={() => (chain = false)} />{/if}
  {#if rooms}<SongRoom onclose={() => (rooms = false)} />{/if}

  {#if app.glue !== null}
    <Mainland group={app.glue} onback={() => (app.glue = null)} />
  {:else if app.giveWay !== null}
    <GiveWayFrame target={app.giveWay} onback={() => (app.giveWay = null)} />
  {:else if app.space !== null}
    <Space slot={app.space} onback={() => (app.space = null)} />
  {:else if shown?.type === 'harmattan'}
    <Space {index} onback={() => (app.face = null)} />
  {:else if shown}
    {const info = $derived(EFFECTS[shown.type])}
    {const still = $derived(fixed(shown.type))}
    {const presets = $derived(PRESETS[shown.type])}
    <PluginFrame
      title={info.name}
      number={index + 1}
      name={sound.name}
      colour={sound.colour}
      side={shown.side ?? 'A'}
      frozen={still}
      on={shown.on}
      onback={() => (app.face = null)}
      onwire={() => ((app.face = null), (app.bay = true))}
      onswap={() => change((effects) => swapSides(effects.find((e) => e.type === shown.type)!))}
      onfreeze={isInsert(shown.type) ? () => (frozen ? unfreezeSound(index) : freezeSound(index)) : undefined}
      onon={() => toggle(shown.type)}
      bare={['danfo', 'lagoon', 'delay', 'giveway', 'suya', 'palmwine', 'gangan', 'owambe', 'keke', 'festac', 'goslow', 'oriki'].includes(shown.type)}
      presets={presets && {
        names: presets.map((each) => each.name),
        ...presetOf(shown),
        choose: (name: string) =>
          change((effects) => {
            const e = effects.find((x) => x.type === shown.type)!;
            e.p = fromPreset(e, presets.find((each) => each.name === name)!);
            e.preset = name;
          }),
      }}
    >
      {#if shown.type === 'contour'}
        <Contour settings={shown} {index} {still} />
      {:else if shown.type === 'festac'}
        <Festac settings={shown} {index} {still} />
      {:else if shown.type === 'goslow'}
        <GoSlow settings={shown} {index} {still} />
      {:else if shown.type === 'oriki'}
        <Oriki settings={shown} {index} {still} />
      {:else if shown.type === 'keke'}
        <Keke settings={shown} {index} {still} />
      {:else if shown.type === 'owambe'}
        <Owambe settings={shown} {index} {still} />
      {:else if shown.type === 'gangan'}
        <Gangan settings={shown} {index} {still} />
      {:else if shown.type === 'palmwine'}
        <Palmwine settings={shown} {index} {still} />
      {:else if shown.type === 'suya'}
        <Suya settings={shown} {index} {still} />
      {:else if shown.type === 'danfo'}
        <Danfo settings={shown} {index} {still} />
      {:else if shown.type === 'lagoon'}
        <Lagoon settings={shown} {index} {still} />
      {:else if shown.type === 'delay'}
        <Eko settings={shown} {index} {still} />
      {:else if shown.type === 'giveway'}
        <GiveWay
          settings={shown}
          {index}
          members={[index]}
          {still}
          onlead={(id) => change((effects) => void (effects.find((e) => e.type === 'giveway')!.lead = id))}
        />
      {:else}
      <div class="knobs">
        {#each info.controls as control, k}
          {#if control.choices}
            <div class="choices" role="group" aria-label={control.label}>
              <span>{control.label}</span>
              {#each control.choices as choice}
                <button
                  aria-pressed={(shown.p[k] ?? control.initial) === choice.value}
                  disabled={still}
                  onclick={() => set(shown.type, k, choice.value)}>{choice.label}</button
                >
              {/each}
            </div>
          {:else}
            <Knob
              {control}
              value={moved(shown.type, k) ? reading(shown.type, k) : (shown.p[k] ?? control.initial)}
              disabled={still}
              moved={moved(shown.type, k)}
              onchange={(v) => set(shown.type, k, v)}
              onrelease={() => letGo(sound!.id, `fx.${shown.type}.${k}`)}
            />
          {/if}
        {/each}
      </div>
      {#if shown.type === 'reverb'}
        <p class="muted">The room itself is one for the whole song. Set it on the Master screen.</p>
      {/if}
      {/if}
    </PluginFrame>
  {/if}
{:else}
  <p class="empty">This song has no sounds. Add some in the Console.</p>
{/if}

<style>
  .rack {
    position: relative;
    display: grid;
    grid-template-rows: auto auto minmax(0, 1fr);
    height: 100%;
  }
  header {
    z-index: 1;
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 5px 12px;
    background: linear-gradient(#3a332a, #241f19);
    box-shadow: 0 3px 6px #0009;
  }
  header h1 {
    margin: 0;
    font-size: 20px;
  }
  header select {
    max-width: 150px;
    padding: 0 6px;
  }
  header .on {
    flex: 1;
    min-width: 0;
    margin: 0;
    padding: 0 6px;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
    text-align: left;
    font-size: 15px;
    color: var(--muted);
  }
  header button.on {
    display: block;
    background: none;
    box-shadow: none;
  }
  .tiles {
    display: grid;
    /* Five to a row on a phone, so that each name stays inside its tile, and each tile tall
       enough for its drawing to stand clear above the name: the rest is a swipe away. */
    grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
    grid-auto-rows: minmax(76px, 1fr);
    overflow-y: auto;
    gap: 6px 9px;
    min-height: 0;
    padding: 4px 14px 8px;
  }
  .filters {
    display: flex;
    gap: 4px;
    padding: 6px 14px 0;
  }
  .filters button {
    padding: 0 9px;
    font-size: 14px;
    white-space: nowrap;
  }
  .filters button[aria-pressed='true'] {
    color: var(--amber);
    background: #2b2110;
    box-shadow: inset 0 0 0 1px var(--amber);
  }
  .filters input {
    flex: 1;
    min-width: 80px;
    height: 44px;
  }
  .none {
    color: var(--muted);
  }
  .more {
    display: flex;
    flex-direction: column;
    justify-content: center;
    align-items: center;
    text-align: center;
  }
  .more .title,
  .more .kind {
    position: static;
  }
  .tile {
    container-type: inline-size;
    position: relative;
    min-width: 0;
    min-height: 0;
    padding: 0;
    overflow: hidden;
    border-radius: 6px;
    text-align: left;
    background: var(--face);
    color: var(--ink);
    box-shadow: inset 0 1px 0 #ffffff59, inset 0 -2px 4px #0007, 0 3px 6px #000;
  }
  /* A lit lamp: the plugin is on what is in hand. */
  .here::after {
    content: '';
    position: absolute;
    top: 6px;
    left: 6px;
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: #ffb000;
    box-shadow: 0 0 0 2px #1a120a, 0 0 6px #ffb000;
  }
  .title,
  .kind {
    position: absolute;
    left: 10px;
    white-space: nowrap;
  }
  .title {
    bottom: 24px;
    /* The longest names still fit a narrow tile. */
    font-size: clamp(14px, 9cqi, 21px);
    font-weight: 700;
    line-height: 22px;
  }
  .kind {
    bottom: 5px;
    font-size: 14px;
    font-weight: 600;
    color: var(--kind, var(--ink));
  }
  .lagoon .title,
  .palmwine .title,
  .festac .title,
  .gangan .title,
  .oriki .title,
  .harmattan .title,
  .owambe .title,
  .delay .title {
    font-family: 'Yeseva One', 'Barlow Condensed', sans-serif;
    font-weight: 400;
  }
  .danfo .title,
  .keke .title,
  .goslow .title {
    font-family: 'Barlow Condensed', sans-serif;
    font-weight: 400;
  }
  .refusal {
    position: absolute;
    left: 14px;
    right: 14px;
    bottom: 10px;
    margin: 0;
    padding: 10px 14px;
    pointer-events: none;
    border-radius: 6px;
    background: #14110e;
    box-shadow: 0 0 0 1px #5a5044, 0 4px 12px #000;
    font-size: 15px;
  }
  .danfo { --face: #f4b50c; --ink: #8f1b12; --kind: #17130e; }
  .lagoon { --face: #33604f; --ink: #f6ecd2; }
  .mainland { --face: #a94e15; --ink: #fff6e2; }
  .contour { --face: #1c1610; --ink: #ffd48a; }
  .palmwine { --face: #e4d6b6; --ink: #5b2413; }
  .suya { --face: #1b1816; --ink: #ff8a2b; }
  .festac { --face: #b3ab9d; --ink: #2b1d0e; }
  .gangan { --face: #9c4a24; --ink: #fff0d6; }
  .oriki { --face: #6b1a2a; --ink: #f3e3bd; }
  .keke { --face: #2c6a29; --ink: #ffd23a; }
  .harmattan { --face: #c99a5e; --ink: #2b1d0e; }
  .delay { --face: #6b2433; --ink: #fbe3c8; }
  .goslow { --face: #33312e; --ink: #f3eadb; }
  .owambe { --face: #0f5a45; --ink: #ffdc8a; }
  .giveway { --face: #e6e1d6; --ink: #b01f16; }
  .limiter { --face: #0c0a08; --ink: #ffb000; }
  .knobs {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    align-items: center;
    gap: 14px 24px;
    max-width: 760px;
  }
  .choices {
    display: flex;
    flex-direction: column;
    gap: 4px;
    min-width: 112px;
    text-align: center;
    font-size: 14px;
    font-weight: 600;
  }
  .empty {
    padding: 0 16px;
  }
</style>
