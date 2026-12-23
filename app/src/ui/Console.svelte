<script lang="ts">
  import { MODES, SIGNALS, type Mode, type Signal } from '../audio/engine.ts';
  import { ROLES, soundEnd, type Role, type Sound } from '../project.ts';
  import { addSignal, addSounds, app, edit, seconds, setReference } from '../state.svelte.ts';
  import FileButton from './FileButton.svelte';
  import Reasons from './Reasons.svelte';

  const QUIETEST = -60;
  const roleName = (role: Role) => (role === 'accompanying_parts' ? 'accompaniment' : role);
  const modeName: Record<Mode, string> = { dry: 'Dry', near: 'Near', room: 'Room', far: 'Far' };
  const level = (db: number) => (db <= QUIETEST ? 'off' : `${db > 0 ? '+' : ''}${db.toFixed(1)} dB`);

  function change(i: number, set: (s: Sound) => void, key = '') {
    edit((p) => set(p.sounds[i]!), key);
  }

  function setMode(i: number, mode: Mode) {
    change(i, (s) => {
      s.mode = mode;
      s.room = 1;
    });
  }

  // The bottom of the slider is silence, not merely -60 dB.
  const setLevel = (i: number, db: number) =>
    change(i, (s) => (s.gainDb = db <= QUIETEST ? -200 : db), `level:${i}`);
</script>

{#if app.project}
  <div class="console">
    <ul class="strips" aria-label="Sounds">
      {#each app.project.sounds as sound, i (sound.id)}
        <li data-testid="sound">
          <div class="head">
            <span class="number" style:background={sound.colour}>{i + 1}</span>
            <div class="name">
              <b>{sound.name}</b>
              <small>{sound.channels === 2 ? 'stereo' : 'mono'}, {seconds(soundEnd(sound))}</small>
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

    <aside>
      <button class="master" onclick={() => (app.screen = 'master')}>
        <b>Master</b>
        <small>Room, limiter, meters, export</small>
      </button>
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
      <p>
        {app.project.reference
          ? 'Stereo plays your stereo mix.'
          : 'Without a stereo mix, Stereo plays the sounds at these levels with nothing placed.'}
      </p>
      <Reasons />
    </aside>
  </div>
{/if}

<style>
  .console {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 204px;
    height: 100%;
  }
  .strips {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(300px, 1fr));
    align-content: start;
    gap: 6px;
    margin: 0;
    padding: 8px 10px;
    overflow-y: auto;
    list-style: none;
  }
  li {
    padding: 6px 8px 2px;
    background: linear-gradient(#2a251e, #1f1b16);
    border-radius: 8px;
    box-shadow: inset 0 1px 0 #4a4238, 0 2px 4px #000;
  }
  .head,
  .choices,
  .level {
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .number {
    display: flex;
    flex: none;
    align-items: center;
    justify-content: center;
    width: 26px;
    height: 36px;
    font-weight: 700;
    color: #17100a;
    border-radius: 4px;
  }
  .name {
    display: flex;
    flex-direction: column;
    flex: 1;
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .name small {
    font-size: 13px;
    color: var(--muted);
  }
  .choices {
    margin-top: 5px;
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
  }
  aside {
    display: flex;
    flex-direction: column;
    gap: 6px;
    min-height: 0;
    padding: 8px 10px 8px 14px;
    overflow-y: auto;
    background: linear-gradient(90deg, #0b0907, #2a251e 8px, #211d18);
  }
  aside > :global(*) {
    flex: none;
  }
  .master {
    flex-direction: column;
    height: 48px;
    line-height: 1.2;
  }
  .master small {
    font-size: 12px;
    font-weight: 500;
    color: var(--muted);
  }
  p {
    margin: 0;
    font-size: 13px;
    color: var(--muted);
  }
</style>
