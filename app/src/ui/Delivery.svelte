<script lang="ts">
  // What the ADM file says to whoever plays it, and the check before it is rendered.
  import { DELIVERY_SETTINGS, timecodeSamples, type Delivery } from '../delivery.ts';
  import { DOWNMIXES, FRAME_RATES, type Trim } from '../export/dbmd.ts';
  import { app, checkDelivery, edit, mendDelivery } from '../state.svelte.ts';

  const delivery = $derived<Delivery>({ ...DELIVERY_SETTINGS, ...app.project!.delivery });
  const start = $derived(timecodeSamples(delivery.start, delivery.frameRate) !== null);
  const set = (change: Partial<Delivery>) => edit((p) => (p.delivery = { ...DELIVERY_SETTINGS, ...p.delivery, ...change }), 'delivery', 1000);

  const PLAYBACKS = [['stereo', 'Stereo'], ['surround', '5.1']] as const;
  const PARTS = [['centre', 'Centre'], ['surround', 'Surrounds'], ['height', 'Heights']] as const;
  const FLAT: Trim = { centre: 0, surround: 0, height: 0 };
</script>

<div class="delivery">
  <button onclick={() => void checkDelivery()} disabled={app.checking !== null}>
    {app.checking === null ? 'Check for delivery' : `Checking ${Math.floor(app.checking * 100)}%`}
  </button>
  {#if app.checks}
    <ul aria-label="Check before rendering">
      {#each app.checks as check}
        <li class={check.passes ? 'good' : 'bad'}>
          <span>{check.passes ? '✓' : '✗'} {check.name}: {check.says}</span>
          {#if check.fix}<button onclick={() => mendDelivery(check.fix!)}>{check.fix.label}</button>{/if}
        </li>
      {/each}
    </ul>
  {/if}
  {#if delivery.level}
    <p>The ADM file is turned down {(-delivery.level).toFixed(1)} dB. <button onclick={() => set({ level: 0 })}>Undo</button></p>
  {/if}
  <button aria-pressed={!!app.project!.dither} onclick={() => edit((p) => (p.dither = !p.dither))}>Dither to 24 bits</button>
  <details>
    <summary>Delivery settings</summary>
    <label>Frame rate
      <select value={delivery.frameRate} onchange={(e) => set({ frameRate: e.currentTarget.value as Delivery['frameRate'] })}>
        {#each FRAME_RATES as rate}<option value={rate}>{rate}</option>{/each}
      </select>
    </label>
    <label>Timecode of the start
      <input value={delivery.start} inputmode="numeric" aria-invalid={!start} onchange={(e) => set({ start: e.currentTarget.value })} />
    </label>
    {#if !start}<p class="bad" role="alert">Write it as hours:minutes:seconds:frames. The file starts at zero until then.</p>{/if}
    <label>Downmix
      <select value={delivery.downmix} onchange={(e) => set({ downmix: e.currentTarget.value as Delivery['downmix'] })}>
        {#each DOWNMIXES as mix}<option value={mix}>{mix}</option>{/each}
      </select>
    </label>
    {#each PLAYBACKS as [key, name]}
      {const trim = $derived(delivery[key])}
      <label>{name} trims
        <select value={trim ? 'hand' : 'auto'} onchange={(e) => set({ [key]: e.currentTarget.value === 'hand' ? FLAT : undefined })}>
          <option value="auto">Left to the renderer</option>
          <option value="hand">Set here</option>
        </select>
      </label>
      {#if trim}
        {#each PARTS as [part, said]}
          <label>{said}, {trim[part]} dB
            <input type="range" min="-12" max="0" step="1.5" value={trim[part]} aria-label="{name} {said} trim" oninput={(e) => set({ [key]: { ...trim, [part]: Number(e.currentTarget.value) } })} />
          </label>
        {/each}
      {/if}
    {/each}
  </details>
</div>

<style>
  .delivery {
    margin: 4px 0;
    font-size: 14px;
  }
  ul {
    margin: 4px 0;
    padding: 0;
    list-style: none;
  }
  li {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }
  .good {
    color: var(--good);
  }
  .bad {
    color: var(--bad);
  }
  li button {
    flex: none;
  }
  summary {
    min-height: 44px;
    display: flex;
    align-items: center;
    cursor: pointer;
  }
  label {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    min-height: 44px;
  }
</style>
