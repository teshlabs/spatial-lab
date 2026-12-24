<script lang="ts">
  // Every logged change with why it was made and how far it is to be trusted, and the tests
  // that can move it along.
  import { onDestroy } from 'svelte';
  import { renderTest } from '../blind/sounds.ts';
  import { Looper } from '../blind/player.ts';
  import { answered, finished, ROUNDS, sitting, type Answer, type BlindTest, type Said } from '../blind/test.ts';
  import { changeVersions, passage } from '../blind/versions.ts';
  import { copy } from '../copy.ts';
  import { choiceOf, type Decision } from '../decisions.ts';
  import { describe, STANDINGS } from '../notebook.ts';
  import type { Project } from '../project.ts';
  import { addAnswers, addTest, app, downloadDecisions, player, removeTest } from '../state.svelte.ts';
  import BlindTests from './BlindTests.svelte';
  import EntryDialog from './EntryDialog.svelte';
  import Transport from './Transport.svelte';

  const project = $derived(app.project!);

  let selected = $state<string | null>(null);
  let editing = $state<string | null>(null);
  let testing = $state(false);

  const capital = (s: string) => s[0]!.toUpperCase() + s.slice(1);

  /** The newest first. */
  const rows = $derived(
    project.decisions
      .map((entry) => {
        const index = project.sounds.findIndex((s) => s.id === entry.soundId);
        const sound = project.sounds[index];
        if (!sound) return null;
        const after = entry.after ?? choiceOf(project, sound);
        const why = [...entry.reason.map(capital), entry.note].filter(Boolean).join(', ');
        return { entry, sound, number: index + 1, after, did: describe(entry.before, after), why };
      })
      .filter((r) => r !== null)
      .filter((r) => r.did !== 'Left as it was' || r.why || r.entry.standing !== 'hunch')
      .reverse(),
  );
  const chosen = $derived(rows.find((r) => r.entry.id === selected));

  // Checking by ear: the person mixing hears a change both ways, not knowing which is which.
  let check = $state<{ test: BlindTest; round: number; heard: 'x' | 'y' | null; both: Set<string> } | null>(null);
  let preparing = $state(false);
  let outcome = $state('');
  let looper: Looper | null = null;
  let audio: Awaited<ReturnType<typeof renderTest>> | null = null;

  function stopCheck() {
    // A check left half done proves nothing, and is not kept.
    const open = app.project?.tests.find((t) => t.id === check?.test.id);
    if (open && !finished(open as BlindTest)) removeTest(open.id);
    looper?.close();
    looper = null;
    audio = null;
    check = null;
  }
  onDestroy(stopCheck);

  function select(id: string) {
    if (id === selected) return;
    stopCheck();
    outcome = '';
    selected = id;
  }

  async function startCheck() {
    const row = chosen!;
    const song = copy(project) as Project;
    const test: BlindTest = {
      id: crypto.randomUUID(),
      title: `${row.sound.name}: ${row.did}`,
      created: new Date().toISOString(),
      ...passage(song, app.transport.frame, row.sound.id),
      versions: changeVersions(song, copy(row.entry) as Decision, copy(row.after)),
      self: true,
      planned: ROUNDS,
      answers: [],
      entry: row.entry.id,
    };
    player.pause();
    app.transport.playing = false;
    preparing = true;
    outcome = '';
    try {
      const made = await renderTest(song, test, () => {});
      if (selected !== row.entry.id) return;
      addTest(test);
      audio = made;
      check = { test, round: 1, heard: null, both: new Set() };
      nextRound();
    } catch (error) {
      app.problems.push(`not ready to compare: ${(error as Error).message}`);
    } finally {
      preparing = false;
    }
  }

  function nextRound() {
    const c = check!;
    const trial = sitting(c.test, c.round)[0]!;
    looper?.close();
    looper = new Looper([audio![trial.x], audio![trial.y]]);
    c.heard = null;
    c.both = new Set();
  }

  function hear(which: 'x' | 'y') {
    check!.heard = which;
    check!.both = new Set([...check!.both, which]);
    looper!.hear(which === 'x' ? 0 : 1);
  }

  function choose(said: Said) {
    const c = check!;
    const trial = sitting(c.test, c.round)[0]!;
    const answer: Answer = { ...trial, listener: c.round, prefer: said, clearer: 'none', easier: 'none' };
    addAnswers(c.test.id, [answer]);
    const stored = project.tests.find((t) => t.id === c.test.id)!;
    if (answered(stored) < ROUNDS) {
      c.round++;
      return nextRound();
    }
    const picks = stored.answers.filter((a) => a.prefer !== 'none' && a[a.prefer as 'x' | 'y'] === 1).length;
    const standing = project.decisions.find((d) => d.id === c.test.entry)?.standing;
    outcome = `You chose your change ${picks} of ${ROUNDS} times.${standing ? ` It stands as ${capital(standing)}.` : ''}`;
    stopCheck();
  }
</script>

<div class="notebook">
  <div class="page">
    <header>
      <h1>Notebook</h1>
      <span class="sub">Every move, and why.</span>
      <div class="mark"><Transport compact /></div>
      <button disabled={!rows.length} onclick={downloadDecisions}>Save file</button>
      <button class="primary" onclick={() => { stopCheck(); testing = true; }}>Blind test</button>
    </header>

    <div class="paper">
      <div class="heads" aria-hidden="true"><span></span><span>Object</span><span>What you did</span><span>Why</span><span>Standing</span></div>
      <ul aria-label="Logged changes">
        {#each rows as row (row.entry.id)}
          <li class={{ on: row.entry.id === selected }}>
            <button class="move" aria-pressed={row.entry.id === selected} onclick={() => select(row.entry.id)}>
              <span class="number" style:background={row.sound.colour}>{row.number}</span>
              <span class="name">{row.sound.name}</span>
              <span class="did">{row.did}</span>
            </button>
            <button class="why" aria-label="Why, {row.sound.name}: {row.why || 'not said'}" onclick={() => (editing = row.entry.id)}>
              <span>{row.why || 'Say why'}</span>
            </button>
            <button
              class="standing"
              aria-label="Standing, {row.sound.name}: {row.entry.standing}"
              onclick={() => (editing = row.entry.id)}
            >
              <span class="chip {row.entry.standing}">{capital(row.entry.standing)}</span>
              {#if row.entry.by}<small>by {row.entry.by}</small>{/if}
            </button>
          </li>
        {:else}
          <li class="empty">Nothing yet. Move a sound, or change its level or its mode, and it is written here.</li>
        {/each}
      </ul>
    </div>

    <section class="card earned">
      <h2>How a rule is earned</h2>
      <div class="ladder" aria-hidden="true">
        {#each STANDINGS.slice(0, 3) as standing}<span class="chip {standing}">{capital(standing)}</span>{/each}
      </div>
      <p>Your ear starts it. You choose it again without looking. Then listeners agree, blind and at equal loudness.</p>
    </section>

    <section class="card ask" aria-label="Check by ear">
      <h2>Which one do you prefer?</h2>
      {#if check}
        <div class="pair">
          {#each ['x', 'y'] as const as which}
            <button class={['hear', { on: check.heard === which }]} aria-pressed={check.heard === which} onclick={() => hear(which)}>
              <b>{which.toUpperCase()}</b>{check.heard === which ? 'hearing' : 'tap to hear'}
            </button>
          {/each}
        </div>
        <div class="choose">
          <button disabled={!check.heard || check.both.size < 2} onclick={() => choose(check!.heard!)}>I prefer this one</button>
          <button disabled={check.both.size < 2} onclick={() => choose('none')}>Neither</button>
        </div>
        <p role="status">Round {check.round} of {ROUNDS}. Matched in loudness.</p>
      {:else if preparing}
        <p role="status">Getting both ready…</p>
      {:else if chosen}
        <p>{chosen.sound.name}: {chosen.did[0]!.toLowerCase()}{chosen.did.slice(1)}. Hear it before and after, {ROUNDS} times, not knowing which is which.</p>
        <button class="primary wide" onclick={startCheck}>Check by ear</button>
        <p role="status">{outcome}</p>
      {:else}
        <p>Pick a move on the left to hear it before and after without knowing which is which.</p>
      {/if}
    </section>
  </div>
</div>

{#if editing}
  <EntryDialog id={editing} onclose={() => (editing = null)} />
{/if}
{#if testing}
  <BlindTests onclose={() => (testing = false)} />
{/if}

<style>
  .notebook {
    display: flex;
    justify-content: center;
    align-items: center;
    height: 100%;
    overflow: auto;
    background: #15120f url('../assets/baked/brushed.webp') center / cover;
  }
  .page {
    position: relative;
    flex: none;
    width: 859px;
    height: 412px;
  }
  header {
    display: flex;
    align-items: center;
    gap: 8px;
    height: 48px;
    padding: 0 12px 0 14px;
    background: linear-gradient(#3a332b, #26211b 55%, #1d1915);
    box-shadow: inset 0 1px 0 #5a5044, 0 2px 5px #000;
  }
  h1 {
    margin: 0;
    font-size: 20px;
  }
  .sub {
    flex: 1;
    font-size: 14px;
    color: var(--muted);
  }
  .mark {
    align-self: flex-start;
    height: 48px;
  }
  .paper {
    position: absolute;
    left: 12px;
    top: 58px;
    width: 560px;
    height: 342px;
    display: flex;
    flex-direction: column;
    border-radius: 6px;
    background: #efe6d2;
    color: #2a1c10;
    box-shadow: 0 3px 8px #000;
    overflow: hidden;
  }
  /* The margin of a ruled page. */
  .paper::after {
    content: '';
    position: absolute;
    left: 44px;
    top: 0;
    bottom: 0;
    width: 1px;
    background: #c2563a99;
    pointer-events: none;
  }
  .heads,
  li {
    display: grid;
    grid-template-columns: 364px 96px 100px;
    align-items: center;
    border-bottom: 1px solid #b9a888;
  }
  .heads {
    grid-template-columns: 44px 124px 196px 96px 100px;
    flex: none;
    height: 34px;
    font-size: 14px;
    font-weight: 600;
    color: #6b563c;
  }
  .heads span:nth-child(2) {
    padding-left: 10px;
  }
  ul {
    flex: 1;
    margin: 0;
    padding: 0;
    list-style: none;
    overflow-y: auto;
  }
  li {
    height: 51px;
  }
  li.on {
    background: #e2d2ab;
  }
  li.empty {
    display: block;
    height: auto;
    border: 0;
    padding: 16px 56px;
    font-size: 16px;
  }
  li button {
    height: 50px;
    min-width: 0;
    padding: 0;
    border: 0;
    border-radius: 0;
    background: none;
    box-shadow: none;
    color: inherit;
    text-align: left;
  }
  .why {
    display: flex;
    align-items: center;
  }
  .move {
    display: grid;
    grid-template-columns: 44px 124px 196px;
    align-items: center;
  }
  .number {
    justify-self: center;
    display: grid;
    place-items: center;
    width: 27px;
    height: 27px;
    border-radius: 14px;
    font-size: 15px;
    font-weight: 700;
  }
  .name {
    padding-left: 10px;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
    font-size: 16px;
    font-weight: 700;
  }
  .did,
  .why span {
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    overflow: hidden;
    padding-right: 6px;
    line-height: 18px;
  }
  .did {
    font-size: 14px;
  }
  .why span {
    font-size: 15px;
    font-weight: 600;
  }
  .standing {
    display: flex;
    flex-direction: column;
    justify-content: center;
    align-items: flex-start;
  }
  .standing small {
    font-size: 11px;
    color: #6b563c;
  }
  .chip {
    border-radius: 4px;
    padding: 3px 8px;
    font-size: 14px;
    font-weight: 700;
  }
  .hunch {
    background: #3a332b;
    color: #f3eadb;
  }
  .repeated {
    background: #8a5a10;
    color: #fff3dd;
  }
  .supported {
    background: #ffb000;
    color: #17110a;
  }
  .rejected {
    background: #7a2a1c;
    color: #ffe6dc;
  }
  .card {
    position: absolute;
    left: 584px;
    width: 263px;
    box-sizing: border-box;
    border-radius: 9px;
    padding: 10px 14px;
    background: linear-gradient(#2f2922, #211c17);
    box-shadow: inset 0 1px 0 #5a5044, 0 2px 5px #000;
  }
  .earned {
    top: 58px;
    height: 130px;
  }
  .ask {
    top: 197px;
    height: 203px;
  }
  .card h2 {
    margin: 0;
    font-size: 17px;
    color: #ffc46b;
  }
  .ladder {
    display: flex;
    margin-top: 7px;
    text-align: center;
  }
  .ladder .chip {
    flex: 1;
    padding: 4px 0;
    border-radius: 0;
  }
  .card p {
    margin: 6px 0 0;
    font-size: 14px;
    line-height: 17px;
    color: #e2d6c2;
  }
  .pair {
    display: flex;
    gap: 8px;
    margin-top: 8px;
  }
  .hear {
    flex: 1;
    height: 76px;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    font-size: 14px;
  }
  .hear b {
    font-size: 30px;
    line-height: 34px;
  }
  .hear.on {
    background: linear-gradient(#ffcf6e, #e8950f);
    color: #1a1208;
  }
  .choose {
    display: flex;
    gap: 8px;
    margin-top: 8px;
  }
  .choose button {
    flex: 1;
    padding: 0 6px;
  }
  .wide {
    width: 100%;
    margin-top: 10px;
  }
</style>
