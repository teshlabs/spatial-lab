<script lang="ts">
  // Third Mainland's face: the bridge, whose road sinks as the group is held down, the knobs, and
  // the sounds it holds together.
  import { onMount } from 'svelte';
  import { EFFECTS, MAINLAND, swapSides, type Effect } from '../../effects.ts';
  import { fromPreset, PRESETS, presetOf } from '../../presets.ts';
  import { LEVEL_SLOTS } from '../../audio/engine.ts';
  import { app, edit } from '../../state.svelte.ts';
  import { Meters } from '../../stage/meters.ts';
  import Plate from '../Plate.svelte';
  import PluginFrame from '../PluginFrame.svelte';
  import { meter } from './face.svelte.ts';
  import FaceKnob from './FaceKnob.svelte';

  let { group: id, onback }: { group: string; onback: () => void } = $props();

  const group = $derived(app.project!.groups.find((g) => g.id === id));
  const shown = $derived(group?.glue ?? null);
  const members = $derived(app.project!.sounds.flatMap((s, i) => (s.group === id ? [{ s, i }] : [])));
  const presets = PRESETS.mainland!;

  function change(f: (e: Effect) => void, key = '') {
    edit((p) => {
      const e = p.groups.find((g) => g.id === id)?.glue;
      if (e) f(e);
    }, key);
  }
  const own = {
    value: (k: number) => shown!.p[k]!,
    put: (k: number, v: number) => change((e) => (e.p[k] = v), `glue:${id}:${k}`),
  };

  // An undo can take away the one whose face is up.
  $effect(() => {
    if (!shown) onback();
  });

  const KNOBS = [MAINLAND.threshold, MAINLAND.ratio, MAINLAND.attack, MAINLAND.release, MAINLAND.makeUp,
    MAINLAND.skip, MAINLAND.mix].map((k, i) => ({ k, x: 70 + 86 * i, y: 228 }));

  // The road over the last few seconds: a point for each stretch of time, the deepest in it.
  const POINTS = 90;
  const EVERY_MS = 50;
  let road = $state(new Array<number>(POINTS).fill(0));
  let deepest = 0;
  let since = 0;
  meter(
    () => members[0]?.i ?? -1,
    'mainland',
    (values, ms) => {
      deepest = Math.max(deepest, values[0]!);
      since += ms;
      if (since < EVERY_MS) return;
      const steps = Math.min(POINTS, Math.floor(since / EVERY_MS));
      road = [...road.slice(steps), ...new Array<number>(steps).fill(deepest)];
      since %= EVERY_MS;
      deepest = 0;
    },
  );
  const now = $derived(road.at(-1)!);

  /** Where the road is above a place along the screen: 12 dB is as deep as it is drawn. */
  const x = (i: number) => (i * 863) / (POINTS - 1);
  const y = (db: number) => 71 + Math.min(12, db) * 4;
  const deck = $derived(road.map((db, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(db).toFixed(1)}`).join(''));
  const under = $derived(`${deck} L863 ${y(now) + 9} ${road.map((db, i) => `L${x(POINTS - 1 - i).toFixed(1)} ${(y(road[POINTS - 1 - i]!) + 9).toFixed(1)}`).join('')} Z`);
  const piers = $derived(Array.from({ length: 23 }, (_, i) => {
    const at = 24 + 38 * i;
    return { at, top: y(road[Math.round((at / 863) * (POINTS - 1))]!) };
  }));

  // The sounds' own meters, as the console has them.
  let bars = $state<HTMLElement>();
  const meters = new Meters();
  onMount(() => {
    let frame = 0;
    const draw = () => {
      frame = requestAnimationFrame(draw);
      meters.update(app.transport.levels, LEVEL_SLOTS, performance.now() / 1000);
      for (const bar of bars?.querySelectorAll<HTMLElement>('[data-meter]') ?? []) {
        bar.style.width = `${(100 * meters.fill(Number(bar.dataset.meter))).toFixed(1)}%`;
      }
    };
    draw();
    return () => cancelAnimationFrame(frame);
  });
</script>

{#if shown && group}
  <PluginFrame
    title="Bus compressor"
    number="G"
    name={group.name}
    colour="#d98a4e"
    side={shown.side ?? 'A'}
    frozen={false}
    on={shown.on}
    {onback}
    onswap={() => change(swapSides)}
    onon={() => change((e) => (e.on = !e.on))}
    bare
    presets={{
      names: presets.map((each) => each.name),
      ...presetOf(shown),
      choose: (name: string) =>
        change((e) => {
          e.p = fromPreset(e, presets.find((each) => each.name === name)!);
          e.preset = name;
        }),
    }}
  >
    <div class="paint">
      <div class="stage">
        <svg class="bridge" viewBox="0 0 863 140" role="img" aria-label="The group is held down {now.toFixed(1)} dB">
          <rect width="863" height="140" fill="url(#dusk)" />
          <defs>
            <linearGradient id="dusk" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stop-color="#3b1a0c" />
              <stop offset="0.82" stop-color="#d0712a" />
            </linearGradient>
          </defs>
          <circle cx="614" cy="92" r="23" fill="#ffe4a6" />
          <rect y="116" width="863" height="24" fill="#5c2a10" />
          {#each piers as pier}
            <rect x={pier.at - 4} y={pier.top + 8} width="8" height={117 - pier.top} fill="#1b0c05" />
            <rect x={pier.at - 10} y={pier.top + 8} width="20" height="4" fill="#1b0c05" />
          {/each}
          <path d={under} fill="#1b0c05" />
          <path d="M0 71 H863" stroke="#ffd89a" stroke-dasharray="3 7" opacity="0.6" />
          <path d={deck} fill="none" stroke="#ffd089" stroke-width="2" />
          <text x="18" y="24" class="title">Bus compressor</text>
          <text x="300" y="58" class="reading">{now > 0.05 ? '-' : ''}{now.toFixed(1)} dB</text>
          <text x="845" y="24" class="say">The road sinks as the group is held down</text>
        </svg>

        {#each KNOBS as knob}
          <FaceKnob settings={shown} index={-1} {own} still={false} {...knob} size={64} gap={-5} />
        {/each}

        <section class="held" aria-label="Holds together">
          <header><b>Holds together</b><span>{members.length} objects</span></header>
          <ul bind:this={bars}>
            {#each members as { s, i } (s.id)}
              <li style:border-color={s.colour}><i data-meter={i} style:background={s.colour}></i><span>{s.name}</span></li>
            {/each}
          </ul>
          <label>
            <span>Move as one</span>
            <input
              type="range"
              min="0"
              max="1"
              step="0.01"
              aria-label={EFFECTS.mainland.controls[MAINLAND.own]!.label}
              value={shown.p[MAINLAND.own]}
              oninput={(e) => own.put(MAINLAND.own, Number(e.currentTarget.value))}
            />
            <span>Each its own</span>
          </label>
        </section>
        <div class="plate"><Plate model="TL-03" /></div>
      </div>
    </div>
  </PluginFrame>
{/if}

<style>
  .paint {
    position: relative;
    flex: 1;
    display: flex;
    align-items: center;
    justify-content: center;
    min-height: 0;
    overflow: hidden;
    color: #1f1a14;
    background: #9d968a url('../../assets/baked/concrete.webp') center / cover;
  }
  .stage {
    position: relative;
    flex: none;
    width: 915px;
    height: 364px;
    --knob-image: url('../../assets/baked/knob-cream.webp');
    --knob-pointer: #b4431a;
    --knob-tick: #1f1a14;
    --knob-value: #1f1a14;
    --muted: #1f1a14;
    --mark: #f3eadb;
  }
  .bridge {
    position: absolute;
    top: 18px;
    left: 26px;
    width: 863px;
    height: 140px;
    border: 4px solid #17100a;
    border-radius: 6px;
    box-sizing: content-box;
    margin: -4px;
  }
  text {
    fill: #ffedd2;
    font-weight: 700;
  }
  .title {
    font-size: 26px;
  }
  .reading {
    font-size: 21px;
    font-variant-numeric: tabular-nums;
  }
  .say {
    font-size: 14px;
    font-weight: 600;
    text-anchor: end;
  }
  .held {
    position: absolute;
    right: 24px;
    top: 176px;
    width: 250px;
    height: 176px;
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 8px 12px;
    box-sizing: border-box;
    color: #f3eadb;
    background: #1c1710;
    border-radius: 8px;
  }
  header {
    display: flex;
    justify-content: space-between;
    font-size: 15px;
  }
  header span {
    color: #cbbfa8;
    font-size: 13px;
  }
  ul {
    display: grid;
    grid-template-columns: 1fr 1fr;
    align-content: start;
    gap: 4px 8px;
    flex: 1;
    margin: 0;
    padding: 0;
    overflow-y: auto;
    list-style: none;
    touch-action: pan-y;
  }
  li {
    position: relative;
    height: 22px;
    padding-left: 8px;
    font-size: 13px;
    font-weight: 600;
    line-height: 22px;
    white-space: nowrap;
    overflow: hidden;
    background: #2f281d;
    border-left: 4px solid;
  }
  li i {
    position: absolute;
    inset: 0 auto 0 0;
    width: 0;
    opacity: 0.4;
  }
  li span {
    position: relative;
  }
  label {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 13px;
    font-weight: 600;
  }
  input {
    flex: 1;
    min-width: 0;
    accent-color: #f2a23c;
  }
  .plate {
    position: absolute;
    left: 40px;
    bottom: 14px;
  }
</style>
