<script lang="ts">
  // Give Way's face: who makes room for whom, and a sign with the sounds under it seen from
  // above, moving aside from the lead as they do.
  import { GIVE, type Effect } from '../../effects.ts';
  import { app } from '../../state.svelte.ts';
  import Plate from '../Plate.svelte';
  import { meter, settle, value } from './face.svelte.ts';
  import FaceKnob from './FaceKnob.svelte';

  let { settings, index, own, members, still, onlead }: {
    settings: Effect;
    /** The sound whose plugin this is, or -1 for a group's or the mix's. */
    index: number;
    own?: { value: (k: number) => number; put: (k: number, v: number) => void };
    /** The sounds it turns down and moves, by their places in the song. */
    members: number[];
    still: boolean;
    onlead: (id: string) => void;
  } = $props();

  const sounds = $derived(app.project!.sounds);
  const lead = $derived(sounds.findIndex((s) => s.id === settings.lead));
  const acted = $derived(members.filter((i) => i !== lead));
  const at = $derived((k: number) => (own ? own.value(k) : value(settings, sounds[index]!.id, k)));

  const KNOBS = [
    { k: GIVE.down, x: 76, y: 137 }, { k: GIVE.dip, x: 180, y: 137 },
    { k: GIVE.pitch, x: 76, y: 267 }, { k: GIVE.aside, x: 180, y: 267 },
    { k: GIVE.sense, x: 735, y: 137 }, { k: GIVE.hold, x: 839, y: 137 },
    { k: GIVE.in, x: 735, y: 267 }, { k: GIVE.back, x: 839, y: 267 },
  ];

  /** How far the sounds have given way, 0 to 1, as the engine has it for one of them. */
  let yielded = $state(0);
  meter(
    () => acted[0] ?? -1,
    'giveway',
    (values, ms) => (yielded = settle(yielded, values[0]!, ms / 3)),
  );

  /** Half the sign's inner width at a height. */
  const half = (y: number) => (141 * (302 - y)) / 270;
  const dots = $derived(
    lead < 0
      ? []
      : acted.map((i, n) => {
          const y = 66 + (n % 5) * 32;
          // Degrees from the lead, positive to the left.
          const from = ((((sounds[i]!.azimuth - sounds[lead]!.azimuth) % 360) + 540) % 360) - 180;
          const side = from > 0.5 ? 1 : from < -0.5 ? -1 : n % 2 ? 1 : -1;
          const x = (more: number) => 457 - side * (44 + (Math.min(180, Math.abs(from) + more) / 180) * (half(y) - 56));
          const push = at(GIVE.aside) * (1 - Math.abs(from) / 180);
          return { i, y, x: x(push * yielded), full: x(push), colour: sounds[i]!.colour };
        }),
  );
</script>

<div class="paint">
  <div class="stage">
    <h2>Give Way</h2>
    <label class="to">
      to
      <select aria-label="Gives way to" value={settings.lead ?? ''} disabled={still} onchange={(e) => onlead(e.currentTarget.value)}>
        {#if lead < 0}<option value="">choose a sound</option>{/if}
        {#each sounds as s, i (s.id)}
          {#if i !== index}<option value={s.id}>{s.name}</option>{/if}
        {/each}
      </select>
    </label>
    <div class="plate"><Plate model="TL-15" /></div>

    <svg class="sign" viewBox="0 0 915 364" role="img" aria-label="{acted.length} sounds give way, {Math.round(yielded * 100)}% of the way now">
      <path d="M286 14 H629 L457 344 Z" fill="#c0261b" stroke="#c0261b" stroke-width="32" stroke-linejoin="round" />
      <path d="M322 36 H592 L457 296 Z" fill="#171310" stroke="#171310" stroke-width="10" stroke-linejoin="round" />
      <path d="M457 56 V270" stroke="#6f675d" stroke-width="1.5" stroke-dasharray="4 6" />
      {#each dots as dot (dot.i)}
        <path d="M{dot.full} {dot.y} H{dot.x}" stroke={dot.colour} stroke-width="3" stroke-dasharray="3 6" opacity="0.6" />
        <circle cx={dot.x} cy={dot.y} r="8.5" fill={dot.colour} opacity={1 - 0.6 * yielded * Math.min(1, -at(GIVE.down) / 12)} />
      {/each}
      {#if lead >= 0}
        <circle cx="457" cy="112" r="36" fill="#ffb000" opacity={0.2 + 0.45 * yielded} />
        <circle cx="457" cy="112" r="20" fill={sounds[lead]!.colour} stroke="#fff3dd" stroke-width="3" />
        <text x="457" y="118">{lead + 1}</text>
      {/if}
      <circle cx="457" cy="234" r="11" fill="#fff3dd" />
      <path d="M452 225 L457 216 L462 225 Z" fill="#fff3dd" />
      <circle cx="457" cy="14" r="7" fill="#8d877d" />
      <path d="M453 18 L461 10" stroke="#3a352e" stroke-width="2.5" />
    </svg>

    {#each KNOBS as knob}
      <FaceKnob {settings} {index} {own} {still} {...knob} size={78} gap={-7} />
    {/each}
    {#if !acted.length}<p class="none" role="status">Nothing gives way here yet.</p>{/if}
  </div>
</div>

<style>
  .paint {
    position: relative;
    flex: 1;
    display: flex;
    align-items: center;
    justify-content: center;
    min-height: 0;
    overflow: hidden;
    color: #231a14;
    background: #e4ded0 url('../../assets/baked/board.webp') center / cover;
  }
  .stage {
    position: relative;
    flex: none;
    width: 915px;
    height: 364px;
    --knob-image: url('../../assets/baked/knob-red.webp');
    --knob-pointer: #fff;
    --knob-tick: #231a14;
    --knob-value: #231a14;
    --muted: #231a14;
    --mark: #f3eadb;
  }
  h2 {
    position: absolute;
    top: 14px;
    left: 30px;
    margin: 0;
    font: 800 42px/46px 'Barlow Condensed', sans-serif;
    color: #c0261b;
  }
  .to {
    position: absolute;
    top: 60px;
    left: 30px;
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 17px;
    font-weight: 600;
  }
  .to select {
    max-width: 170px;
    min-height: 30px;
    padding: 0 6px;
    color: inherit;
    background: #0000000f;
    border-color: #231a1440;
  }
  .plate {
    position: absolute;
    top: 22px;
    right: 38px;
  }
  .sign {
    position: absolute;
    inset: 0;
    width: 915px;
    height: 364px;
    pointer-events: none;
  }
  text {
    fill: #1c130c;
    font-size: 17px;
    font-weight: 700;
    text-anchor: middle;
  }
  .none {
    position: absolute;
    left: 367px;
    width: 180px;
    top: 160px;
    margin: 0;
    text-align: center;
    font-size: 14px;
    color: #fff3dd;
  }
</style>
