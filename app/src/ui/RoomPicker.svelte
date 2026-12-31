<script lang="ts">
  // The rooms side by side, each drawn from above to one scale with what it measures, so that one
  // is chosen by what it is and not by its name. A tap takes it at once: play while looking, and
  // the room is heard before the sheet is left.
  import { ENVIRONMENTS, type Environment, type EnvironmentId } from '../environments.ts';
  import { ROOM_FIGURES } from '../roomFigures.ts';
  import { app, edit, toggle } from '../state.svelte.ts';

  let { onclose }: { onclose: () => void } = $props();

  const rooms = ENVIRONMENTS as readonly Environment[];
  // A car and a cathedral are both to be seen, so lengths are drawn by their cube roots.
  const drawn = (metres: number) => 13 * Math.cbrt(metres);
  /** The walls about the listener, who is at the middle of the picture and faces up. */
  const plan = ([front, back, left, right]: readonly number[]) => ({
    x: -drawn(left!),
    y: -drawn(front!),
    width: drawn(left!) + drawn(right!),
    height: drawn(front!) + drawn(back!),
  });
  const size = ([front, back, left, right, up, down]: readonly number[]) =>
    `${Math.round((left! + right!) * 10) / 10} × ${Math.round((front! + back!) * 10) / 10} × ${Math.round((up! + down!) * 10) / 10} m`;
  const chosen = $derived(rooms.find((r) => r.id === app.project!.environment));

  function open(dialog: HTMLDialogElement) {
    dialog.showModal();
  }
</script>

<dialog {@attach open} {onclose} aria-label="Rooms">
  <header>
    <h2>Rooms</h2>
    <span class="ends">
      <button aria-pressed={app.transport.playing} onclick={toggle}>{app.transport.playing ? 'Stop' : 'Listen'}</button>
      <button class="primary" onclick={onclose}>Done</button>
    </span>
  </header>
  <ul>
    {#each rooms as room}
      {const figures = $derived(ROOM_FIGURES[room.id])}
      <li>
        <button aria-label={room.name} aria-pressed={room.id === app.project!.environment} onclick={() => edit((p) => (p.environment = room.id as EnvironmentId))}>
          <svg viewBox="-48 -52 96 104" aria-hidden="true">
            {#if room.space}
              <rect {...plan(room.space)} rx="2" />
            {:else}
              <path d="M-30 8q8-26 16 0t16 0t16 0" />
            {/if}
            <circle r="3.5" />
          </svg>
          <b>{room.name}</b>
          <span>{room.space ? size(room.space) : 'From your own recording'}</span>
          {#if figures && app.project!.rooms}<span>Decay {figures.decay.toFixed(2)} s</span>{/if}
        </button>
      </li>
    {/each}
  </ul>
  {#if chosen?.second && app.project!.rooms}<p>{chosen.name}: {chosen.second.source}.</p>{/if}
</dialog>

<style>
  dialog {
    width: 720px;
    max-width: calc(100vw - 16px);
  }
  header {
    display: flex;
    justify-content: space-between;
    align-items: center;
  }
  .ends {
    display: flex;
    gap: 8px;
  }
  h2 {
    margin: 0;
  }
  ul {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(104px, 1fr));
    gap: 8px;
    margin: 8px 0;
    padding: 0;
    list-style: none;
  }
  li button {
    flex-direction: column;
    width: 100%;
    height: 100%;
    padding: 6px 4px;
    line-height: 1.25;
  }
  svg {
    width: 100%;
    height: 56px;
  }
  rect,
  path {
    fill: #ffffff0d;
    stroke: var(--muted);
    stroke-width: 1.5;
  }
  path {
    fill: none;
  }
  circle {
    fill: var(--amber);
  }
  span,
  p {
    font-size: 14px;
    font-weight: 500;
    color: var(--muted);
  }
  p {
    margin: 0;
  }
</style>
