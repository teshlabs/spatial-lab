<script lang="ts">
  import { MODES, SIGNALS, type Mode, type Signal } from '../audio/engine.ts';
  import { ROLES, type Role, type Sound } from '../project.ts';
  import { addSignal, addSounds, app, downloadDecisions, edit, exportSong, saveExport, seconds, setReference } from '../state.svelte.ts';
  import FileButton from './FileButton.svelte';

  const QUIETEST = -60;
  const roleName = (role: Role) => (role === 'accompanying_parts' ? 'accompaniment' : role);
  const modeName: Record<Mode, string> = { dry: 'Dry', near: 'Near', room: 'Room', wide: 'Wide' };
  const level = (db: number) => (db <= QUIETEST ? 'off' : `${db > 0 ? '+' : ''}${db.toFixed(1)} dB`);

  function change(i: number, set: (s: Sound) => void, key = '') {
    edit((p) => set(p.sounds[i]!), key);
  }

  function setMode(i: number, mode: Mode) {
    change(i, (s) => {
      s.mode = mode;
      if (mode === 'wide' && s.width === 0) s.width = 90;
    });
  }

  // The bottom of the slider is silence, not merely -60 dB.
  const setLevel = (i: number, db: number) =>
    change(i, (s) => (s.gainDb = db <= QUIETEST ? -200 : db), `level:${i}`);
</script>

{#if app.project}
  <ul class="list">
    {#each app.project.sounds as sound, i (sound.id)}
      <li class="card" data-testid="sound">
        <div class="head">
          <div class="name">
            <div>{sound.name}</div>
            <div class="muted">{sound.channels === 2 ? 'stereo' : 'mono'}, {seconds(sound.frames)}</div>
          </div>
          <button aria-label="Solo {sound.name}" aria-pressed={sound.solo} onclick={() => change(i, (s) => (s.solo = !s.solo))}>S</button>
          <button aria-label="Mute {sound.name}" aria-pressed={sound.mute} onclick={() => change(i, (s) => (s.mute = !s.mute))}>M</button>
        </div>
        <div class="choices">
          <select aria-label="Mode of {sound.name}" value={sound.mode} onchange={(e) => setMode(i, e.currentTarget.value as Mode)}>
            {#each MODES as mode}<option value={mode}>{modeName[mode]}</option>{/each}
          </select>
          <select
            aria-label="Role of {sound.name}"
            value={sound.role}
            onchange={(e) => change(i, (s) => (s.role = e.currentTarget.value as Role))}
          >
            {#each ROLES as role}<option value={role}>{roleName(role)}</option>{/each}
          </select>
        </div>
        <div class="level">
          <input
            type="range"
            min={QUIETEST}
            max="12"
            step="0.5"
            aria-label="Level of {sound.name}"
            value={Math.max(QUIETEST, sound.gainDb)}
            oninput={(e) => setLevel(i, Number(e.currentTarget.value))}
            ondblclick={() => setLevel(i, 0)}
          />
          <span>{level(sound.gainDb)}</span>
        </div>
      </li>
    {/each}
  </ul>

  <div class="row">
    <FileButton label="Add sounds" multiple testid="add-sounds" onfiles={addSounds} />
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
  </div>
  <p class="muted">
    {app.project.reference
      ? 'Stereo plays your stereo mix.'
      : 'Without a stereo mix, Stereo plays the sounds at these levels with nothing placed.'}
  </p>

  <h2>Export</h2>
  <div class="row">
    <button disabled={!!app.export && app.export.done < 1} onclick={exportSong}>
      {app.export && app.export.done < 1 ? `Rendering ${Math.floor(app.export.done * 100)}%` : 'Render WAV files'}
    </button>
    {#each app.export?.files ?? [] as { kind, file }}
      <button class="primary" onclick={() => saveExport(file, kind)}>Save {kind}</button>
    {/each}
  </div>
  <p class="muted">24-bit, 48 kHz, with the full room, at matched loudness.</p>

  <h2>Research</h2>
  <button onclick={downloadDecisions}>Save decision file</button>
{/if}

<style>
  .head,
  .choices,
  .level {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .name {
    flex: 1;
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .choices {
    margin-top: 6px;
  }
  .choices select {
    flex: 1;
    min-width: 0;
  }
  .choices select:first-child {
    flex: 0 0 6.5em;
  }
  .level input {
    flex: 1;
    min-width: 0;
  }
  .level span {
    width: 8ch;
    text-align: right;
    font-size: 14px;
    color: var(--muted);
    font-variant-numeric: tabular-nums;
  }
</style>
