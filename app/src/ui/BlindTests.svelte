<script lang="ts">
  import { backable } from '../back.ts';
  // Listening tests: set one up, hand the phone round, and see what the answers add up to. Names
  // stay hidden until the planned number of listeners have answered.
  import { onDestroy, onMount } from 'svelte';
  import { Looper } from '../blind/player.ts';
  import { renderTest } from '../blind/sounds.ts';
  import {
    answered, csv, finished, guessed, QUESTIONS, report, sitting, tally,
    type Answer, type BlindTest, type Question, type Said, type Trial, type Version,
  } from '../blind/test.ts';
  import { changeVersions, passage, rendererVersions } from '../blind/versions.ts';
  import { copy } from '../copy.ts';
  import { choiceOf, type Decision } from '../decisions.ts';
  import { describe } from '../notebook.ts';
  import { captureMix, type Project } from '../project.ts';
  import { addAnswers, addTest, app, player, removeTest, saveText, seconds } from '../state.svelte.ts';

  let { onclose }: { onclose: () => void } = $props();

  const project = $derived(app.project!);
  const listening = $derived(project.tests.filter((t) => !t.self));

  type View = { page: 'list' } | { page: 'new' } | { page: 'sitting'; id: string } | { page: 'results'; id: string };
  let view = $state<View>({ page: 'list' });

  // What can be put against what: the mix now, the kept mixes, and each logged change.
  const choices = $derived([
    { key: 'now', label: 'Mix as it is' },
    ...project.snapshots.flatMap((mix, i) => (mix ? [{ key: `s${i}`, label: `Snapshot ${'ABCD'[i]}` }] : [])),
  ]);
  const changes = $derived(
    project.decisions
      .flatMap((entry) => {
        const sound = project.sounds.find((s) => s.id === entry.soundId);
        if (!sound) return [];
        const did = describe(entry.before, entry.after ?? choiceOf(project, sound));
        return did === 'Left as it was' ? [] : [{ entry, label: `${sound.name}: ${did}` }];
      })
      .reverse(),
  );

  /** The test whose Delete has been tapped once: answers cannot be brought back. */
  let doomed = $state<string | null>(null);

  let what = $state<'change' | 'mixes'>('change');
  let change = $state('');
  let first = $state('now');
  let second = $state('');
  let wanted = $state(12);

  const comparable = $derived(what === 'change' ? changes.length > 0 : second !== '' && second !== first);

  function add(title: string, versions: [Version, Version], entry: string | null, sound?: string) {
    addTest({
      id: crypto.randomUUID(),
      title,
      created: new Date().toISOString(),
      ...passage(copy(project) as Project, app.transport.frame, sound),
      versions,
      self: false,
      planned: wanted,
      answers: [],
      entry,
    });
    view = { page: 'list' };
  }

  function create() {
    const song = copy(project) as Project;
    if (what === 'change') {
      const picked = changes.find((c) => c.entry.id === change) ?? changes[0]!;
      const sound = song.sounds.find((s) => s.id === picked.entry.soundId)!;
      const entry = copy(picked.entry) as Decision;
      return add(picked.label, changeVersions(song, entry, entry.after ?? choiceOf(song, sound)), entry.id, sound.id);
    }
    const version = (key: string): Version => ({
      label: choices.find((c) => c.key === key)!.label,
      mix: key === 'now' ? captureMix(song) : song.snapshots[Number(key.slice(1))]!,
      renderer: 'heads',
    });
    add(`${version(first).label} or ${version(second).label}`, [version(first), version(second)], null);
  }

  const renderers = () => add('Old renderer or new', rendererVersions(copy(project) as Project), null);

  // One listener's turn.
  let turn = $state<{
    listener: number;
    trials: Trial[];
    at: number;
    heard: 'x' | 'y' | null;
    both: Set<string>;
    said: Partial<Record<Question, Said>>;
    answers: Answer[];
    over: boolean;
  } | null>(null);
  let preparing = $state<number | null>(null);
  let looper: Looper | null = null;
  let audio: Awaited<ReturnType<typeof renderTest>> | null = null;

  const current = $derived(view.page === 'sitting' || view.page === 'results' ? project.tests.find((t) => t.id === (view as { id: string }).id) : undefined);

  function leave() {
    looper?.close();
    looper = null;
    audio = null;
    turn = null;
    view = { page: 'list' };
  }
  onDestroy(() => looper?.close());

  async function begin(test: BlindTest) {
    player.pause();
    app.transport.playing = false;
    view = { page: 'sitting', id: test.id };
    preparing = 0;
    try {
      audio = await renderTest(copy(project) as Project, copy(test) as BlindTest, (done) => (preparing = done));
      if (view.page !== 'sitting') return;
      const listener = answered(test) + 1;
      turn = { listener, trials: sitting(test, listener), at: -1, heard: null, both: new Set(), said: {}, answers: [], over: false };
    } catch (error) {
      app.problems.push(`not ready to compare: ${(error as Error).message}`);
      leave();
    } finally {
      preparing = null;
    }
  }

  function trial(at: number) {
    const t = turn!;
    looper?.close();
    looper = new Looper([audio![t.trials[at]!.x], audio![t.trials[at]!.y]]);
    Object.assign(t, { at, heard: null, both: new Set(), said: {} });
  }

  function hear(which: 'x' | 'y') {
    turn!.heard = which;
    turn!.both = new Set([...turn!.both, which]);
    looper!.hear(which === 'x' ? 0 : 1);
  }

  const complete = $derived(!!turn && turn.both.size === 2 && QUESTIONS.every((q) => turn!.said[q.key]));

  function next() {
    const t = turn!;
    t.answers.push({ ...t.trials[t.at]!, listener: t.listener, ...(t.said as Record<Question, Said>) });
    if (t.at + 1 < t.trials.length) return trial(t.at + 1);
    looper?.close();
    looper = null;
    // Kept only once the sitting is whole, so a listener who gives up leaves nothing half done.
    addAnswers((view as { id: string }).id, copy(t.answers) as Answer[]);
    t.over = true;
  }

  const percent = (v: number) => `${Math.round(100 * v)}%`;

  const results = $derived.by(() => {
    if (!current || !finished(current)) return null;
    const rows = QUESTIONS.map((q) => {
      const t = tally(current, q.key);
      const picked = t.first + t.second;
      const share = picked ? `${percent(t.second / picked)} (${percent(t.interval[0])} to ${percent(t.interval[1])})` : 'none picked';
      return { ask: q.ask, ...t, share, ...guessed(current, q.key) };
    });
    return { a: current.versions[0].label, b: current.versions[1].label, rows };
  });
  const length = (t: BlindTest) => `${seconds(t.from)} to ${seconds(t.to)}`;

  function save(test: BlindTest, kind: 'json' | 'csv') {
    const kept = copy(test) as BlindTest;
    const name = `${project.name} blind test.${kind}`;
    if (kind === 'json') saveText(JSON.stringify(report(kept), null, 2), 'application/json', name);
    else saveText(csv(kept), 'text/csv', name);
  }

  let box: HTMLElement;
  onMount(() => box.focus());
</script>

<div
  class="tests"
  role="dialog"
  aria-modal="true"
  aria-label="Blind test"
  tabindex="-1"
  bind:this={box}
  {@attach backable(() => (view.page === 'list' ? onclose() : leave()))}
>
  {#if view.page === 'list'}
    <header>
      <h2>Blind test</h2>
      <button onclick={() => (view = { page: 'new' })}>New test</button>
      <button onclick={renderers}>Old or new renderer</button>
      <button class="primary" onclick={onclose}>Done</button>
    </header>
    <ul aria-label="Tests">
      {#each listening as test (test.id)}
        <li>
          <span class="title"><b>{test.title}</b><small>{answered(test)} of {test.planned} listeners, {length(test)}</small></span>
          {#if finished(test)}
            <button class="primary" onclick={() => (view = { page: 'results', id: test.id })}>Results</button>
          {:else}
            <button class="primary" onclick={() => begin(test)}>Next listener</button>
            <button onclick={() => (view = { page: 'results', id: test.id })}>So far</button>
          {/if}
          <button
            aria-label="Delete {test.title}"
            class={{ sure: doomed === test.id }}
            onclick={() => (doomed === test.id ? removeTest(test.id) : (doomed = test.id))}
            >{doomed === test.id ? 'Delete answers?' : 'Delete'}</button
          >
        </li>
      {:else}
        <li class="empty">No tests yet. Each one compares two versions of ten seconds of the song, matched in loudness.</li>
      {/each}
    </ul>
  {:else if view.page === 'new'}
    <header>
      <h2>New test</h2>
      <button onclick={leave}>Back</button>
      <button class="primary" disabled={!comparable} onclick={create}>Make it</button>
    </header>
    <div class="form">
      <div class="row" role="group" aria-label="What to compare">
        <button aria-pressed={what === 'change'} onclick={() => (what = 'change')}>A logged change</button>
        <button aria-pressed={what === 'mixes'} onclick={() => (what = 'mixes')}>Two mixes</button>
      </div>
      {#if what === 'change'}
        {#if changes.length}
          <label>
            Before and after
            <select bind:value={change}>
              {#each changes as c, i}<option value={i ? c.entry.id : ''}>{c.label}</option>{/each}
            </select>
          </label>
        {:else}
          <p>Nothing has been changed yet.</p>
        {/if}
      {:else}
        <div class="row">
          <label>
            One
            <select bind:value={first}>
              {#each choices as c}<option value={c.key}>{c.label}</option>{/each}
            </select>
          </label>
          <label>
            The other
            <select bind:value={second}>
              <option value="">Choose</option>
              {#each choices as c}<option value={c.key}>{c.label}</option>{/each}
            </select>
          </label>
        </div>
        {#if choices.length < 2}<p>Keep a snapshot on the Master screen to have a second mix.</p>{/if}
      {/if}
      <label class="few">
        Listeners
        <select bind:value={wanted}>
          {#each [8, 12, 16, 24] as n}<option value={n}>{n}</option>{/each}
        </select>
      </label>
    </div>
  {:else if view.page === 'sitting'}
    {#if preparing !== null}
      <p class="mid" role="status">Getting both versions ready… {percent(preparing)}</p>
    {:else if turn?.over}
      <div class="mid">
        <p>Thank you. Hand the phone back.</p>
        <button class="primary" onclick={leave}>Done</button>
      </div>
    {:else if turn && turn.at < 0}
      <div class="mid">
        <p>Listener {turn.listener}. Wear the headphones the right way round, and keep the volume where it is.</p>
        <p class="muted">Two short passages play round and round as X and Y. Sometimes they are the same.</p>
        <div class="row">
          <button onclick={leave}>Back</button>
          <button class="primary" onclick={() => trial(0)}>Start</button>
        </div>
      </div>
    {:else if turn}
      <div class="trial">
        <div class="pair">
          {#each ['x', 'y'] as const as which}
            <button class={['hear', { on: turn.heard === which }]} aria-pressed={turn.heard === which} onclick={() => hear(which)}>
              <b>{which.toUpperCase()}</b>{turn.heard === which ? 'hearing' : 'tap to hear'}
            </button>
          {/each}
          <p class="muted">Pair {turn.at + 1} of {turn.trials.length}</p>
        </div>
        <div class="questions">
          {#each QUESTIONS as q}
            <fieldset disabled={turn.both.size < 2}>
              <legend>{q.ask}</legend>
              {#each [['x', 'X'], ['y', 'Y'], ['none', 'No difference']] as const as [value, label]}
                <button aria-pressed={turn.said[q.key] === value} onclick={() => (turn!.said[q.key] = value)}>{label}</button>
              {/each}
            </fieldset>
          {/each}
          <div class="row end">
            <button onclick={leave}>Give up</button>
            <button class="primary" disabled={!complete} onclick={next}>Next</button>
          </div>
        </div>
      </div>
    {/if}
  {:else if current}
    <header>
      <h2>{current.title}</h2>
      <button onclick={() => save(current, 'json')} disabled={!current.answers.length}>Save JSON</button>
      <button onclick={() => save(current, 'csv')} disabled={!current.answers.length}>Save CSV</button>
      <button class="primary" onclick={leave}>Done</button>
    </header>
    {#if results}
      <table>
        <thead>
          <tr>
            <th>Question</th><th>{results.a}</th><th>{results.b}</th><th>No difference</th>
            <th>Share for {results.b}, 95%</th><th>Identical told apart</th>
          </tr>
        </thead>
        <tbody>
          {#each results.rows as row}
            <tr>
              <th>{row.ask}</th>
              <td>{row.first}</td>
              <td>{row.second}</td>
              <td>{row.none}</td>
              <td>{row.share}</td>
              <td>{row.claimed} of {row.of}</td>
            </tr>
          {/each}
        </tbody>
      </table>
      <p class="muted">
        {answered(current)} listeners. The range is the exact binomial interval: if it takes in 50%, the answers do not
        show a preference either way.
      </p>
    {:else}
      <p class="mid">{answered(current)} of {current.planned} listeners have answered. Results show when all have.</p>
    {/if}
  {/if}
</div>

<style>
  .tests {
    position: absolute;
    inset: 0;
    z-index: 30;
    display: flex;
    flex-direction: column;
    overflow: auto;
    background: var(--bg);
    outline: none;
  }
  header {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 4px 12px;
    background: linear-gradient(#3a332b, #26211b 55%, #1d1915);
    box-shadow: inset 0 1px 0 #5a5044, 0 2px 5px #000;
  }
  header h2 {
    flex: 1;
    min-width: 0;
    margin: 0;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }
  ul {
    margin: 0;
    padding: 8px 12px;
    list-style: none;
  }
  li {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 5px 0;
    border-bottom: 1px solid var(--line);
  }
  .title {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
  }
  .title b {
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }
  .title small {
    font-size: 14px;
    color: var(--muted);
  }
  .sure {
    color: var(--bad);
  }
  li.empty {
    border: 0;
  }
  .form {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 12px 16px;
  }
  .row {
    display: flex;
    gap: 8px;
  }
  .row label {
    flex: 1;
  }
  label {
    display: flex;
    flex-direction: column;
    gap: 3px;
    font-size: 14px;
    color: var(--muted);
  }
  .few {
    width: 120px;
  }
  .mid {
    margin: auto;
    max-width: 520px;
    text-align: center;
    font-size: 18px;
  }
  .mid .row {
    justify-content: center;
  }
  .trial {
    flex: 1;
    display: flex;
    gap: 16px;
    padding: 12px 16px;
  }
  .pair {
    display: grid;
    grid-template-columns: 1fr 1fr;
    grid-template-rows: 1fr auto;
    gap: 10px;
    width: 380px;
  }
  .pair p {
    grid-column: 1 / -1;
    margin: 0;
    text-align: center;
  }
  .hear {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    font-size: 16px;
  }
  .hear b {
    font-size: 72px;
    line-height: 80px;
  }
  .hear.on {
    background: linear-gradient(#ffcf6e, #e8950f);
    color: #1a1208;
  }
  .questions {
    flex: 1;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
  }
  fieldset {
    display: flex;
    gap: 6px;
    margin: 0;
    padding: 0;
    border: 0;
  }
  fieldset button {
    flex: 1;
  }
  legend {
    padding: 0 0 4px;
    font-size: 16px;
  }
  .end {
    justify-content: flex-end;
  }
  table {
    margin: 12px 16px;
    border-collapse: collapse;
    font-size: 15px;
  }
  th,
  td {
    padding: 6px 8px;
    border-bottom: 1px solid var(--line);
    text-align: left;
    vertical-align: top;
  }
  table + p {
    margin: 0 16px;
  }
</style>
