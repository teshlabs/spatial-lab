<script lang="ts">
  import { brief } from '../brief.ts';
  // The song laid out in time: its sounds down the side, their clips and one lane across, the
  // tools underneath and the selected sound to the right.
  import { isMoving } from '../steer.svelte.ts';
  import { RATE } from '../audio/engine.ts';
  import { songFrames, type Sound } from '../project.ts';
  import AutoMode from './AutoMode.svelte';
  import { laneChoices, laneName, trackRows } from '../session/lanes.ts';
  import { found } from '../find.ts';
  import { SNAPS, TIME_SNAPS, beatFrames, snapFrame, spanAt } from '../session/view.ts';
  import { clearPart, app, edit, openClip } from '../state.svelte.ts';
  import Film from './Film.svelte';
  import Overview from './Overview.svelte';
  import SelectedPanel from './SelectedPanel.svelte';
  import Timeline from './Timeline.svelte';

  const modeName = { dry: 'Dry', near: 'Near', room: 'Room', far: 'Far' };
  const toolName = { move: 'Move', cut: 'Cut', draw: 'Draw' } as const;

  let timelineWidth = $state(443);
  let filming = $state(false);

  const view = $derived(app.timeline);
  const project = $derived(app.project!);
  const sounds = $derived(project.sounds);
  const rows = $derived(
    trackRows(project, view, app.selected).filter((row) => row.kind === 'group' || !app.find.trim() || found(project, sounds[row.index]!, app.find)),
  );
  const perPx = $derived(view.perPx || Math.max(songFrames(project), 10 * RATE) / timelineWidth);
  const snap = $derived(project.tempo.bpm ? view.snap : view.timeSnap);
  const picked = $derived(
    sounds.flatMap((s, sound) => s.clips.filter((c) => c.id === view.clip).map((clip) => ({ sound, clip })))[0],
  );

  function where(s: Sound): string {
    if (s.frozen) return `${modeName[s.mode]}, frozen`;
    if (isMoving(s)) return `${modeName[s.mode]}, moving`;
    return s.width ? `${modeName[s.mode]}, ${s.width}° wide` : modeName[s.mode];
  }

  /** Picks a sound, or if it is the one picked already, opens and closes its lane. */
  function pick(index: number) {
    if (app.selected === index) view.lane = view.lane ? null : 'azimuth';
    app.selected = index;
  }

  function useTool(tool: typeof view.tool) {
    view.tool = tool;
    // Drawing needs a lane to draw on.
    if (tool === 'draw') view.lane ??= 'gain';
  }

  function nextSnap() {
    if (project.tempo.bpm) view.snap = SNAPS[(SNAPS.indexOf(view.snap) + 1) % SNAPS.length]!;
    else view.timeSnap = TIME_SNAPS[(TIME_SNAPS.indexOf(view.timeSnap) + 1) % TIME_SNAPS.length]!;
  }

  /** Marks four bars, or eight seconds, from the playhead to go round; pressed again, unmarks. */
  function part() {
    if (project.loop.to) return clearPart();
    const { bpm } = project.tempo;
    const here = bpm ? spanAt({ ...project.tempo, bpm }, app.transport.frame) : null;
    const long = here ? beatFrames(here.bpm) * here.beats * 4 : 8 * RATE;
    const end = songFrames(project);
    const from = Math.max(0, Math.min(snapFrame(project.tempo, snap, app.transport.frame), end - long));
    edit((p) => (p.loop = { on: true, from, to: Math.min(end, from + long) }));
  }

  function copyClip() {
    const { sound, clip } = picked!;
    const id = crypto.randomUUID();
    // Right after the clip it was copied from.
    edit((p) => p.sounds[sound]!.clips.push({ ...clip, id, start: clip.start + clip.length }));
    view.clip = id;
  }

  function deleteClip() {
    const { sound, clip } = picked!;
    edit((p) => (p.sounds[sound]!.clips = p.sounds[sound]!.clips.filter((c) => c.id !== clip.id)));
    view.clip = null;
  }

  const toggleGroup = (id: string) => (view.open = view.open.includes(id) ? view.open.filter((g) => g !== id) : [...view.open, id]);
</script>

{#snippet switches(name: string, mute: boolean, solo: boolean, set: (key: 'mute' | 'solo') => void)}
  <button class="mute" aria-label="Mute {name}" aria-pressed={mute} onclick={() => set('mute')}><span>M</span></button>
  <button class="solo" aria-label="Solo {name}" aria-pressed={solo} onclick={() => set('solo')}><span>S</span></button>
{/snippet}

<div class="session">
  <div class="heads">
    <div class="heading"><input type="search" aria-label="Find sounds" placeholder="Objects" bind:value={app.find} /><span>{sounds.length}</span></div>
    <div class="list">
      <ul aria-label="Objects" style:translate="0 {-view.top}px">
        {#each rows as row (row.kind === 'group' ? row.id : `${row.kind}:${sounds[row.index]!.id}`)}
          <li style:height="{view.row}px">
            {#if row.kind === 'sound'}
              {const s = $derived(sounds[row.index]!)}
              <span class="number" style:background={s.colour}>{row.index + 1}</span>
              <button class="name" aria-pressed={row.index === app.selected} onclick={() => pick(row.index)}>
                <b title={s.name}>{brief(s.name, 11)}</b><small>{where(s)}</small>
              </button>
              {@render switches(s.name, s.mute, s.solo, (key) => edit((p) => (p.sounds[row.index]![key] = !s[key])))}
            {:else if row.kind === 'group'}
              {const group = $derived(project.groups.find((g) => g.id === row.id)!)}
              <span class="number" style:background={sounds[row.members[0]!]!.colour}>G</span>
              <button class="name" aria-expanded={row.open} onclick={() => toggleGroup(row.id)}>
                <b>{group.name}</b><small>{row.members.length} objects{row.open ? ', open' : ''}</small>
              </button>
              {@render switches(group.name, group.mute, group.solo, (key) =>
                edit((p) => {
                  const g = p.groups.find((x) => x.id === row.id)!;
                  g[key] = !g[key];
                }),
              )}
            {:else}
              {const s = $derived(sounds[row.index]!)}
              <span class="number lane">~</span>
              <label class="name">
                <select aria-label="Lane of {s.name}" bind:value={() => view.lane!, (v) => (view.lane = v)}>
                  {#each laneChoices(s) as control}<option value={control}>{laneName(control)}</option>{/each}
                </select>
                <small>{s.name} lane</small>
              </label>
              <button class="close" aria-label="Close the lane" onclick={() => (view.lane = null)}><span>−</span></button>
            {/if}
          </li>
        {/each}
      </ul>
    </div>
  </div>

  <div class="time" bind:clientWidth={timelineWidth}>
    <Timeline />
    {#if filming}<Film onclose={() => (filming = false)} />{/if}
  </div>

  <div class="tools">
    {#each ['move', 'cut', 'draw'] as const as tool}
      <button aria-pressed={view.tool === tool} onclick={() => useTool(tool)}>{toolName[tool]}</button>
    {/each}
    <button class="snap" onclick={nextSnap}>Snap {snap}</button>
    <button aria-pressed={filming} onclick={() => (filming = !filming)}>Picture</button>
    <button aria-pressed={!!project.loop.to} onclick={part}>{project.loop.to ? '✕ Part' : 'Loop part'}</button>
    <AutoMode />
    {#if picked}
      <button aria-label="Edit clip" onclick={() => openClip(picked.sound, picked.clip.id)}>Edit</button>
      <button aria-label="Copy clip" onclick={copyClip}>Copy</button>
      <button aria-label="Delete clip" class="danger" onclick={deleteClip}>Delete</button>
    {/if}
    <Overview {perPx} {timelineWidth} />
  </div>

  <SelectedPanel />
</div>

<style>
  .session {
    display: grid;
    grid-template-columns: 196px minmax(0, 1fr) 244px;
    grid-template-rows: minmax(0, 1fr) 50px;
    width: 100%;
    height: 100%;
  }
  .heads {
    z-index: 1;
    display: flex;
    flex-direction: column;
    min-height: 0;
    background: #1f1b16;
    box-shadow: 3px 0 6px #0009;
  }
  .heading input {
    width: 130px;
    height: 34px;
    border: 0;
  }
  .heading {
    display: flex;
    justify-content: space-between;
    align-items: center;
    flex: none;
    height: 34px;
    padding: 0 8px;
    font-size: 14px;
    color: var(--muted);
    background: #17130f;
  }
  .list {
    flex: 1;
    min-height: 0;
    overflow: hidden;
  }
  ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }
  li {
    box-sizing: border-box;
    display: flex;
    align-items: center;
    border-bottom: 1px solid #0d0b09;
    box-shadow: inset 0 1px 0 #39322a;
  }
  li:has(.name[aria-pressed='true']) {
    background: linear-gradient(#4b3d2c, #382e22);
  }
  .number {
    align-self: stretch;
    display: flex;
    flex: none;
    align-items: center;
    justify-content: center;
    width: 24px;
    font-weight: 700;
    color: #17100a;
  }
  .number.lane {
    background: var(--amber);
  }
  .name {
    flex: 1;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    justify-content: center;
    align-self: stretch;
    min-width: 0;
    height: auto;
    min-height: 0;
    padding: 0 0 0 6px;
    text-align: left;
    background: none;
    border: 0;
    border-radius: 0;
    box-shadow: none;
  }
  button.name[aria-pressed='true'] {
    color: var(--text);
    background: none;
    box-shadow: none;
  }
  .name b,
  .name small {
    max-width: 100%;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }
  .name b {
    font-size: 15px;
    font-weight: 600;
    line-height: 17px;
  }
  .name small {
    font-size: 14px;
    line-height: 14px;
    color: var(--muted);
  }
  .name select {
    width: 100%;
    height: 24px;
    min-height: 0;
    padding: 0;
    font-size: 15px;
    font-weight: 600;
    background: none;
    border: 0;
    box-shadow: none;
  }
  /* A full-size target around a smaller button. */
  .mute,
  .solo,
  .close {
    flex: none;
    align-self: stretch;
    width: 44px;
    height: auto;
    min-height: 0;
    padding: 0;
    background: none;
    border: 0;
    box-shadow: none;
  }
  .mute span,
  .solo span,
  .close span {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 30px;
    height: 30px;
    font-size: 14px;
    font-weight: 700;
    color: var(--text);
    background: linear-gradient(#463e34, #2c2620);
    border-radius: 4px;
    box-shadow: inset 0 1px 0 #ffffff22, 0 1px 2px #000;
  }
  .mute[aria-pressed='true'] span {
    color: #1a0d06;
    background: #ff7a4f;
  }
  .solo[aria-pressed='true'] span {
    color: #1a0d06;
    background: var(--amber);
  }
  .mute[aria-pressed='true'],
  .solo[aria-pressed='true'] {
    background: none;
    box-shadow: none;
  }
  .time {
    display: grid;
    min-width: 0;
    min-height: 0;
  }
  .tools {
    grid-column: 1 / 3;
    display: flex;
    align-items: center;
    gap: 5px;
    padding: 0 8px;
    background: linear-gradient(#2c2620, #1a1612);
    box-shadow: inset 0 1px 0 #4a4238;
  }
  .tools button {
    flex: none;
    min-width: 50px;
    padding: 0 10px;
  }
  .tools .snap {
    min-width: 76px;
  }
  .session > :global(section) {
    grid-column: 3;
    grid-row: 1 / 3;
  }
  .heads {
    grid-column: 1;
    grid-row: 1;
  }
  .time {
    position: relative;
    min-height: 0;
    grid-column: 2;
    grid-row: 1;
  }
  /* On a small phone the tools for a picked clip need the room the padding took. */
  .tools {
    min-width: 0;
    overflow-x: auto;
    container-type: inline-size;
  }
  @container (max-width: 620px) {
    .tools button {
      min-width: 44px;
      padding: 0 6px;
    }
    .tools .snap {
      min-width: 60px;
    }
  }
</style>
