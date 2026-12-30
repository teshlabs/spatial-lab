<script lang="ts">
  import { backable } from '../back.ts';
  // TL-20. Cables from things that move by themselves to the controls of the song. Pull one from a
  // source's jack to a target's, or tap one and then the other; How much sets each.
  import { EFFECTS, type Control } from '../effects.ts';
  import { rangeOf } from '../automation.ts';
  import { emptyPatch, MAX_CABLES, SHAPES, type Patch, type SourceId } from '../patch.ts';
  import type { Sound } from '../project.ts';
  import { laneChoices, laneName } from '../session/lanes.ts';
  import { app, edit, player } from '../state.svelte.ts';
  import Knob from './Knob.svelte';
  import Plate from './Plate.svelte';

  let { onclose }: { onclose: () => void } = $props();

  const project = $derived(app.project!);
  const patch = $derived(project.patch ?? emptyPatch());
  const change = (f: (p: Patch) => void, key = '') => edit((p) => f((p.patch ??= emptyPatch())), key);

  let macros = $state(false);
  let picked = $state<SourceId | null>(null);
  let setting = $state<SourceId | null>(null);
  let adding = $state<string | null>(null);
  /** Targets brought up to be wired that no cable reaches yet. */
  let waiting = $state<string[]>([]);

  const COLOURS: Record<SourceId, string> = {
    slow: '#ffb000', quick: '#c9cf7a', follow: '#d98b4e', steps: '#c7a3cf', drift: '#8fc0a0', tilt: '#e37a5b',
    macro1: '#ffb000', macro2: '#8fc0a0', macro3: '#c7a3cf', macro4: '#e37a5b',
  };

  /** A length in beats as a part of a bar in four time, or as a note or bars elsewhere. */
  function length(beats: number): string {
    const bar = project.tempo.beats;
    if (beats >= bar) return `${beats / bar} bar`;
    if (beats < 1) return `1/${4 / beats}`;
    return bar === 4 ? `1/${4 / beats} bar` : `${beats} beats`;
  }
  const followedName = $derived(project.sounds.find((s) => s.id === patch.follow.sound)?.name);

  function source(id: SourceId): { name: string; detail: string } {
    if (id === 'slow') return { name: 'Slow wave', detail: `${length(patch.slow.beats)} ${patch.slow.shape}` };
    if (id === 'quick') return { name: 'Quick wave', detail: `${length(patch.quick.beats)} ${patch.quick.shape}` };
    if (id === 'follow') return { name: followedName ?? 'Follower', detail: followedName ? 'follows its loudness' : 'choose a sound' };
    if (id === 'steps') return { name: 'Steps', detail: '16 step pattern' };
    if (id === 'drift') return { name: 'Drift', detail: 'smooth random' };
    if (id === 'tilt') return { name: 'Tilt', detail: 'the phone itself' };
    const n = Number(id.slice(5));
    return { name: `Macro ${n}`, detail: `set by hand, ${Math.round((patch.macros[n - 1] ?? 0) * 100)}%` };
  }

  const shown = $derived<SourceId[]>(macros ? ['macro1', 'macro2', 'macro3', 'macro4'] : ['slow', 'quick', 'follow', 'steps', 'drift', 'tilt']);

  // ---- Targets ----

  const keyOf = (target: string, control: string) => `${target} ${control}`;

  const spaces = $derived(project.returns.filter((r) => r.space));

  function named(key: string): { name: string; detail: string; of: string } {
    const [target, control] = key.split(' ') as [string, string];
    const sound = project.sounds.find((s) => s.id === target);
    const of = sound?.name ?? project.returns.find((r) => r.id === target)?.name ?? '';
    if (!control.startsWith('fx.')) return { name: of, detail: laneName(control).toLowerCase(), of };
    const [, type, index] = control.split('.') as [string, keyof typeof EFFECTS, string];
    const label = EFFECTS[type].controls[Number(index)]!.label.toLowerCase();
    // Contour's controls come a band at a time.
    const band = type === 'contour' ? `band ${Math.floor(Number(index) / 11) + 1} ` : '';
    return { name: EFFECTS[type].name, detail: `${band}${label}`, of };
  }

  const exists = (key: string) => {
    const [target, control] = key.split(' ') as [string, string];
    const effect = control.startsWith('fx.') ? control.split('.')[1] : null;
    const sound = project.sounds.find((s) => s.id === target);
    if (sound) return !effect || sound.effects.some((e) => e.type === effect);
    return spaces.some((r) => r.id === target);
  };

  const targets = $derived(
    [...new Set([...patch.cables.map((c) => keyOf(c.target, c.control)), ...waiting])].filter(exists),
  );
  const cables = $derived(patch.cables.filter((c) => targets.includes(keyOf(c.target, c.control))));

  function controlsOf(id: string): string[] {
    const sound = project.sounds.find((s) => s.id === id) as Sound | undefined;
    if (sound) return ['gain', ...laneChoices(sound).filter((c) => c !== 'gain' && rangeOf(c))];
    return EFFECTS.harmattan.controls.flatMap((c, i) => (c.choices ? [] : [`fx.harmattan.${i}`]));
  }

  function connect(from: SourceId, key: string) {
    const [target, control] = key.split(' ') as [string, string];
    const at = patch.cables.findIndex((c) => c.from === from && c.target === target && c.control === control);
    if (at >= 0) return change((p) => p.cables.splice(at, 1));
    if (patch.cables.length >= MAX_CABLES) return;
    // Tilt is asked for on the tap, where a phone wants permission for it.
    if (from === 'tilt') askTilt();
    change((p) => p.cables.push({ from, target, control, amount: 0.5 }));
    waiting = waiting.filter((w) => w !== key);
  }

  function askTilt() {
    const events = window.DeviceOrientationEvent as unknown as { requestPermission?: () => Promise<string> } | undefined;
    void events?.requestPermission?.().catch(() => {});
  }

  // ---- Pulling a cable ----

  const ROW = 42, JACK_LEFT = 196, JACK_RIGHT = 26, RIGHT = 240;
  let width = $state(0);
  let pull = $state<{ pointer: number; from: SourceId; x: number; y: number; moved: boolean } | null>(null);
  let board = $state<HTMLElement>();

  const sourceAt = (i: number) => ({ x: JACK_LEFT, y: i * ROW + ROW / 2 });
  const targetAt = (i: number) => ({ x: width - RIGHT + JACK_RIGHT, y: i * ROW + ROW / 2 });
  const hang = (a: { x: number; y: number }, b: { x: number; y: number }) =>
    `M${a.x} ${a.y}C${a.x + 80} ${Math.max(a.y, b.y) + 40} ${b.x - 80} ${Math.max(a.y, b.y) + 40} ${b.x} ${b.y}`;

  const point = (e: PointerEvent) => {
    const box = board!.getBoundingClientRect();
    const scale = box.width / board!.offsetWidth;
    return { x: (e.clientX - box.left) / scale, y: (e.clientY - box.top) / scale };
  };

  function grab(e: PointerEvent & { currentTarget: HTMLElement }, from: SourceId) {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    pull = { pointer: e.pointerId, from, ...point(e), moved: false };
  }

  function move(e: PointerEvent) {
    if (!pull || e.pointerId !== pull.pointer) return;
    const at = point(e);
    pull = { ...pull, ...at, moved: pull.moved || Math.hypot(at.x - pull.x, at.y - pull.y) > 6 };
  }

  function drop(e: PointerEvent) {
    if (!pull || e.pointerId !== pull.pointer) return;
    const { from, moved } = pull;
    pull = null;
    if (e.type !== 'pointerup') return;
    const onto = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('[data-target]')?.dataset.target;
    if (moved && onto) connect(from, onto);
    else if (!moved) picked = picked === from ? null : from;
  }

  const percent: Control = { label: 'How much', min: -1, max: 1, step: 0.01, initial: 0.5, shown: 100, format: (v) => `${Math.round(v * 100)}%` };
  const macroControl = (n: number): Control => ({ ...percent, label: `Macro ${n}`, initial: 0 });

  const RATES = [0.25, 0.5, 1, 2, 4, 8, 16];

  // Tipping the phone plays through to whatever Tilt is wired to.
  $effect(() => {
    if (!patch.cables.some((c) => c.from === 'tilt')) return;
    const tipped = (e: DeviceOrientationEvent) => {
      // Sideways, the tip left and right is the phone's beta.
      if (e.beta !== null) player.tilt(Math.max(-1, Math.min(1, e.beta / 45)));
    };
    window.addEventListener('deviceorientation', tipped);
    return () => window.removeEventListener('deviceorientation', tipped);
  });
</script>

<div class="bay">
  <header>
    <h1>Patch bay</h1>
    <p role="status">
      {patch.cables.length >= MAX_CABLES ? `All ${MAX_CABLES} cables are in use` : picked ? `${source(picked).name}: now tap a target` : 'Pull a cable from a source to a target'}
    </p>
    <button disabled={!patch.cables.length} onclick={() => change((p) => (p.cables = []))}>Clear</button>
    <button aria-pressed={macros} onclick={() => ((macros = !macros), (picked = null))}>Macros</button>
    <button {@attach backable(onclose)} onclick={onclose}>Rack</button>
  </header>

  <div class="scroll">
    <div class="board" bind:this={board} bind:clientWidth={width} style:height="{Math.max(shown.length, targets.length + 1) * ROW}px">
      <ul class="sources" aria-label="Sources">
        {#each shown as id (id)}
          <li style:--colour={COLOURS[id]}>
            <button class="name" aria-label="Set {source(id).name}" onclick={() => (setting = id)}>
              <b>{source(id).name}</b><small>{source(id).detail}</small>
            </button>
            <button
              class="jack"
              aria-label="Cable from {source(id).name}"
              aria-pressed={picked === id}
              onpointerdown={(e) => grab(e, id)}
              onpointermove={move}
              onpointerup={drop}
              onpointercancel={drop}
              onkeydown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), (picked = picked === id ? null : id))}
            ></button>
          </li>
        {/each}
      </ul>

      <ul class="targets" aria-label="Targets">
        {#each targets as key (key)}
          {const wired = $derived(patch.cables.find((c) => keyOf(c.target, c.control) === key))}
          <li data-target={key} style:--colour={wired ? COLOURS[wired.from] : '#0a0806'}>
            <button class="jack" aria-label="Plug into {named(key).name} {named(key).detail}" onclick={() => picked && (connect(picked, key), (picked = null))}></button>
            <b title={named(key).of}>{named(key).name}</b><span>{named(key).detail}</span>
          </li>
        {/each}
        <li class="add"><button onclick={() => (adding = project.sounds[Math.min(app.selected, project.sounds.length - 1)]?.id ?? '')}>Add target</button></li>
      </ul>

      <svg aria-hidden="true">
        {#each cables as c}
          {const i = $derived(shown.indexOf(c.from))}
          {const j = $derived(targets.indexOf(keyOf(c.target, c.control)))}
          {#if i >= 0 && j >= 0}
            <path class="shadow" d={hang(sourceAt(i), targetAt(j))} />
            <path class="cable" stroke={COLOURS[c.from]} d={hang(sourceAt(i), targetAt(j))} />
          {/if}
        {/each}
        {#if pull?.moved}<path class="cable" stroke={COLOURS[pull.from]} d={hang(sourceAt(shown.indexOf(pull.from)), pull)} />{/if}
      </svg>
    </div>
  </div>

  <span class="plate"><Plate model="TL-20" /></span>

  <section class="amounts" aria-label="How much per cable">
    <h2>How much<small>per cable</small></h2>
    {#each patch.cables as c, k (`${c.from} ${c.target} ${c.control}`)}
      {const to = $derived(named(keyOf(c.target, c.control)))}
      <div class="amount" style:--colour={COLOURS[c.from]} title="{source(c.from).name} to {to.name} {to.detail}">
        <Knob control={{ ...percent, label: `${source(c.from).name} to ${to.name} ${to.detail}` }} value={c.amount} onchange={(v) => change((p) => (p.cables[k]!.amount = v), `cable:${k}`)} />
        <button aria-label="Unplug {source(c.from).name} from {to.name} {to.detail}" onclick={() => change((p) => p.cables.splice(k, 1))}>×</button>
      </div>
    {/each}
  </section>
</div>

{#if adding !== null}
  <dialog {@attach (d: HTMLDialogElement) => d.showModal()} onclose={() => (adding = null)} aria-label="Add a target">
    <label>
      Of
      <select aria-label="Of" bind:value={() => adding!, (v) => (adding = v)}>
        {#each project.sounds as s (s.id)}<option value={s.id}>{s.name}</option>{/each}
        {#each spaces as r (r.id)}<option value={r.id}>{r.name}</option>{/each}
      </select>
    </label>
    <ul>
      {#each controlsOf(adding) as control}
        {const key = $derived(keyOf(adding!, control))}
        <li>
          <button
            disabled={targets.includes(key)}
            onclick={() => {
              waiting.push(key);
              adding = null;
            }}>{control.startsWith('fx.') ? `${named(key).name} ${named(key).detail}` : laneName(control)}</button
          >
        </li>
      {/each}
    </ul>
    <button onclick={() => (adding = null)}>Cancel</button>
  </dialog>
{/if}

{#if setting}
  {const id = $derived(setting!)}
  <dialog {@attach (d: HTMLDialogElement) => d.showModal()} onclose={() => (setting = null)} aria-label={source(id).name}>
    <h2>{source(id).name}</h2>
    {#if id === 'slow' || id === 'quick'}
      <label>
        Goes round in
        <select aria-label="Goes round in" value={String(patch[id].beats)} onchange={(e) => change((p) => (p[id].beats = Number(e.currentTarget.value)))}>
          {#each RATES as beats}<option value={String(beats)}>{length(beats)}</option>{/each}
        </select>
      </label>
      <label>
        Shape
        <select aria-label="Shape" value={patch[id].shape} onchange={(e) => change((p) => (p[id].shape = e.currentTarget.value as Patch['slow']['shape']))}>
          {#each SHAPES as shape}<option value={shape}>{shape}</option>{/each}
        </select>
      </label>
    {:else if id === 'follow'}
      <label>
        Listens to
        <select aria-label="Listens to" value={patch.follow.sound ?? ''} onchange={(e) => change((p) => (p.follow.sound = e.currentTarget.value || null))}>
          <option value="">None</option>
          {#each project.sounds as s (s.id)}<option value={s.id}>{s.name}</option>{/each}
        </select>
      </label>
      <p>It hears the sound's recording, before any plugin, so no cable can feed itself.</p>
    {:else if id === 'steps'}
      <label>
        Each step
        <select aria-label="Each step" value={String(patch.steps.beats)} onchange={(e) => change((p) => (p.steps.beats = Number(e.currentTarget.value)))}>
          {#each [0.25, 0.5, 1, 2] as beats}<option value={String(beats)}>{length(beats)}</option>{/each}
        </select>
      </label>
      <div class="steps">
        {#each patch.steps.values as v, i}
          <input
            type="range"
            aria-label="Step {i + 1}"
            min="0"
            max="1"
            step="0.25"
            value={v}
            oninput={(e) => change((p) => (p.steps.values[i] = Number(e.currentTarget.value)), `step:${i}`)}
          />
        {/each}
      </div>
    {:else if id === 'drift'}
      <label>
        A new place every
        <select aria-label="A new place every" value={String(patch.drift.beats)} onchange={(e) => change((p) => (p.drift.beats = Number(e.currentTarget.value)))}>
          {#each [1, 2, 4, 8, 16] as beats}<option value={String(beats)}>{length(beats)}</option>{/each}
        </select>
      </label>
    {:else if id === 'tilt'}
      <p>Tipping the phone left and right moves what it is wired to while the song plays. An export hears the phone held level.</p>
    {:else}
      {const n = $derived(Number(id.slice(5)))}
      <Knob control={macroControl(n)} value={patch.macros[n - 1] ?? 0} onchange={(v) => change((p) => (p.macros[n - 1] = v), `macro:${n}`)} />
    {/if}
    <button class="primary" onclick={() => (setting = null)}>Done</button>
  </dialog>
{/if}

<style>
  .bay {
    position: absolute;
    inset: 0;
    z-index: 2;
    display: grid;
    grid-template-rows: auto minmax(0, 1fr) auto;
    background: #221d18;
  }
  header {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 4px 12px;
    background: linear-gradient(#3a332a, #241f19);
    box-shadow: 0 3px 6px #0009;
  }
  h1 {
    margin: 0;
    font-size: 20px;
    white-space: nowrap;
  }
  header p {
    flex: 1;
    min-width: 0;
    margin: 0;
    font-size: 14px;
    color: var(--muted);
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }
  .scroll {
    min-height: 0;
    overflow-y: auto;
    padding: 6px 12px 0;
  }
  .board {
    position: relative;
  }
  ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .sources,
  .targets {
    position: absolute;
    top: 0;
  }
  .sources {
    left: 0;
    width: 216px;
  }
  .targets {
    right: 0;
    width: 240px;
  }
  li {
    display: flex;
    align-items: center;
    gap: 6px;
    height: 42px;
  }
  .sources .name {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    justify-content: center;
    width: 172px;
    height: 38px;
    padding: 0 8px;
    text-align: left;
    background: #2c261f;
    border-left: 5px solid var(--colour);
    box-shadow: none;
    line-height: 17px;
  }
  .name b,
  .name small {
    max-width: 100%;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }
  .name small {
    font-size: 14px;
    color: var(--muted);
  }
  .jack {
    position: relative;
    z-index: 1;
    flex: none;
    width: 32px;
    height: 32px;
    min-width: 0;
    min-height: 0;
    padding: 0;
    border-radius: 50%;
    background: radial-gradient(circle, var(--colour) 0 30%, #15110d 32% 45%, #b9b2a5 47%);
    box-shadow: 0 2px 4px #000a;
    touch-action: none;
  }
  .jack[aria-pressed='true'] {
    box-shadow: 0 0 0 3px #fff3dd;
  }
  .targets li {
    padding: 0 8px 0 10px;
    background: #2c261f;
    background-clip: content-box;
  }
  .targets li b {
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }
  .targets li span {
    margin-left: auto;
    font-size: 14px;
    color: var(--muted);
    white-space: nowrap;
  }
  .targets .add {
    background: none;
  }
  svg {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    pointer-events: none;
    overflow: visible;
  }
  path {
    fill: none;
    stroke-linecap: round;
  }
  .cable {
    stroke-width: 7;
  }
  .shadow {
    stroke: #0008;
    stroke-width: 10;
    translate: 0 4px;
  }
  .plate {
    position: absolute;
    top: 52px;
    left: 50%;
    translate: -50% 0;
    pointer-events: none;
  }
  .amounts {
    --knob-size: 46px;
    display: flex;
    align-items: center;
    gap: 18px;
    min-height: 56px;
    margin: 4px 12px 6px;
    padding: 2px 12px;
    overflow-x: auto;
    background: #15110d;
    border-radius: 6px;
  }
  .amounts h2 {
    flex: none;
    margin: 0;
    font-size: 16px;
  }
  .amounts h2 small {
    display: block;
    font-size: 14px;
    font-weight: 500;
    color: var(--muted);
  }
  .amount {
    display: flex;
    flex: none;
    align-items: center;
    gap: 2px;
  }
  /* Each knob sits on its cable's colour with its value beside it, and is named to those who ask. */
  .amount :global(> :first-child) {
    flex-direction: row;
    align-items: center;
    gap: 2px;
    border-bottom: 3px solid var(--colour);
  }
  .amount :global(.label) {
    display: none;
  }
  .amount button {
    min-width: 28px;
    min-height: 34px;
    padding: 0;
  }
  dialog {
    width: min(420px, 94vw);
    max-height: 90vh;
  }
  dialog label {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    margin-bottom: 8px;
  }
  dialog ul {
    display: flex;
    flex-wrap: wrap;
    gap: 5px;
    max-height: 40vh;
    margin-bottom: 8px;
    overflow-y: auto;
  }
  dialog li {
    height: auto;
  }
  .steps {
    display: flex;
    justify-content: space-between;
    margin-bottom: 10px;
  }
  .steps input {
    writing-mode: vertical-lr;
    direction: rtl;
    width: 22px;
    height: 90px;
  }
</style>
