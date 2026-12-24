<script lang="ts">
  import { hasLane, letGo, shown as readingOf, steer } from '../steer.svelte.ts';
  import AutoMode from './AutoMode.svelte';
  import { EFFECTS, isInsert, isSend, MAX_DELAYS, MAX_FANS, MAX_SLOWS, MAX_TRIOS, MAX_TUNES, ordered, swapSides, type Effect, type FxType } from '../effects.ts';
  import { addable, addEffect, app, delaysFull, edit, fansFull, freezeSound, slowsFull, triosFull, tunesFull, unfreezeSound } from '../state.svelte.ts';
  import { inserts, isFrozen } from '../project.ts';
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
  import ObjectList from './ObjectList.svelte';
  import PluginFrame from './PluginFrame.svelte';

  let dragging = $state<FxType | null>(null);
  let list = $state<HTMLElement>();

  const sounds = $derived(app.project?.sounds ?? []);
  const index = $derived(Math.min(app.selected, sounds.length - 1));
  const sound = $derived(sounds[index]);
  const full = $derived(!!app.project && delaysFull(app.project));
  const fanned = $derived(!!app.project && fansFull(app.project));
  const crowded = $derived(!!app.project && triosFull(app.project));
  const jammed = $derived(!!app.project && slowsFull(app.project));
  const choir = $derived(!!app.project && tunesFull(app.project));
  const missing = $derived(sound ? addable(app.project!, sound) : []);

  function change(f: (effects: Effect[]) => Effect[] | void, key = '') {
    edit((p) => {
      const s = p.sounds[index]!;
      const next = f(s.effects);
      if (next) s.effects = next;
    }, key);
  }

  const set = (type: FxType, k: number, value: number) =>
    steer(sound!.id, `fx.${type}.${k}`, value, `fx:${index}:${type}:${k}`);

  /** Moves an insert to the given place among the inserts. */
  function move(type: FxType, to: number) {
    const inserts = sound!.effects.filter((e) => isInsert(e.type));
    const from = inserts.findIndex((e) => e.type === type);
    const at = Math.max(0, Math.min(inserts.length - 1, to));
    if (from < 0 || from === at) return;
    change((effects) => {
      const next = effects.filter((e) => e.type !== type);
      next.splice(at, 0, effects.find((e) => e.type === type)!);
      return ordered(next);
    }, `order:${index}:${type}`);
  }

  function drag(event: PointerEvent) {
    if (!dragging || !list) return;
    // The card goes above every card whose middle the finger has passed.
    const middles = [...list.querySelectorAll<HTMLElement>('[data-insert]')]
      .filter((card) => card.dataset.insert !== dragging)
      .map((card) => card.getBoundingClientRect())
      .map((box) => box.top + box.height / 2);
    move(dragging, middles.filter((y) => event.clientY > y).length);
  }

  function keys(event: KeyboardEvent, type: FxType) {
    const step = event.key === 'ArrowUp' ? -1 : event.key === 'ArrowDown' ? 1 : 0;
    if (!step) return;
    event.preventDefault();
    move(type, sound!.effects.findIndex((e) => e.type === type) + step);
  }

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
  const moved = (type: FxType, k: number) => hasLane(app.project!, sound!.id, `fx.${type}.${k}`);

  /** The control's value, or where its lane has it at this moment. */
  const reading = (type: FxType, k: number) => readingOf(app.project!, sound!.id, `fx.${type}.${k}`, app.transport.frame);
</script>

{#if app.project && sound}
  <div class="rack">
    <ObjectList />

    <div class="chain">
      <div class="top">
        <h1>{sound.name}</h1>
        <AutoMode />
        {#if frozen}
          <p role="status">{sound.name} is frozen: it plays a render of its effects, made at export quality.</p>
          <button onclick={() => unfreezeSound(index)}>Unfreeze</button>
        {:else if inserts(sound).length}
          <button class="freeze" disabled={!!app.freezing} onclick={() => freezeSound(index)}>
            {app.freezing === sound.name ? `Freezing ${sound.name}` : `Freeze ${sound.name}`}
          </button>
        {/if}
      </div>

      <div class="cards" bind:this={list}>
        {#each sound.effects as effect (effect.type)}
          {const name = $derived(EFFECTS[effect.type].name)}
          <section class={['card', { off: !effect.on }]} aria-label={name} data-insert={isInsert(effect.type) ? effect.type : undefined}>
            {#if isInsert(effect.type)}
              <button
                class="grip"
                aria-label="Move {name}: drag, or use the arrow keys"
                disabled={fixed(effect.type)}
                onpointerdown={(e) => {
                  dragging = effect.type;
                  e.currentTarget.setPointerCapture(e.pointerId);
                }}
                onpointermove={drag}
                onpointerup={() => (dragging = null)}
                onpointercancel={() => (dragging = null)}
                onkeydown={(e) => keys(e, effect.type)}>≡</button
              >
            {:else}
              <span class="send">{isSend(effect.type) ? 'send' : 'place'}</span>
            {/if}
            <button class="open" aria-label="Open {name}" onclick={() => (app.face = effect.type)}>{name}</button>
            <button aria-label="{name} on" aria-pressed={effect.on} disabled={fixed(effect.type)} onclick={() => toggle(effect.type)}
              >{effect.on ? 'On' : 'Off'}</button
            >
            <button
              aria-label="Remove {name}"
              disabled={fixed(effect.type)}
              onclick={() => change((effects) => effects.filter((e) => e.type !== effect.type))}>✕</button
            >
          </section>
        {/each}
      </div>

      {#if missing.length}
        <select
          class="add"
          aria-label="Add effect"
          value=""
          onchange={(e) => {
            const type = e.currentTarget.value as FxType;
            e.currentTarget.value = '';
            if (type) addEffect(index, type);
          }}
        >
          <option value="">Add effect to {sound.name}</option>
          {#each missing as type}<option value={type}>{EFFECTS[type].name}</option>{/each}
        </select>
      {/if}
      {#if full && !sound.effects.some((e) => e.type === 'delay')}
        <p>All {MAX_DELAYS} of Èkó are in use. Remove one from another sound to add it here.</p>
      {/if}
      {#if fanned && !sound.effects.some((e) => e.type === 'owambe')}
        <p>All {MAX_FANS} of Owambe are in use. Remove one from another sound to add it here.</p>
      {/if}
      {#if crowded && !sound.effects.some((e) => e.type === 'keke')}
        <p>All {MAX_TRIOS} of Keke are in use. Remove one from another sound to add it here.</p>
      {/if}
      {#if jammed && !sound.effects.some((e) => e.type === 'goslow')}
        <p>All {MAX_SLOWS} of Go Slow are in use. Remove one from another sound to add it here.</p>
      {/if}
      {#if choir && !sound.effects.some((e) => e.type === 'oriki')}
        <p>All {MAX_TUNES} of Oriki are in use. Remove one from another sound to add it here.</p>
      {/if}
    </div>
  </div>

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
    display: grid;
    grid-template-columns: 158px minmax(0, 1fr);
    height: 100%;
  }
  .chain {
    display: flex;
    flex-direction: column;
    gap: 8px;
    min-height: 0;
    padding: 8px 14px;
    overflow-y: auto;
  }
  .chain > :global(*) {
    flex: none;
  }
  .top {
    display: flex;
    align-items: center;
    gap: 12px;
    min-height: 40px;
  }
  .top h1 {
    flex: 1;
    font-size: 20px;
  }
  .top p,
  .chain > p {
    margin: 0;
    font-size: 14px;
    color: var(--muted);
  }
  /* One column, so that dragging up and down is the whole of reordering. */
  .cards {
    display: grid;
    grid-template-columns: minmax(0, 460px);
    gap: 6px;
  }
  .card {
    padding: 4px 10px;
    display: flex;
    gap: 6px;
    align-items: center;
    background: linear-gradient(#2f2922, #211c17);
    box-shadow: inset 0 1px 0 #5a5044, 0 2px 5px #000;
  }
  .open {
    flex: 1;
    justify-content: flex-start;
    height: 40px;
    font-size: 19px;
  }
  .off .open {
    color: var(--muted);
  }
  .grip {
    padding: 0;
    touch-action: none;
    cursor: grab;
  }
  .send {
    width: 40px;
    font-size: 12px;
    text-align: center;
    color: var(--muted);
  }
  .add {
    max-width: 320px;
  }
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
