<script lang="ts">
  // Last Bus Stop's face: the last few seconds as dots, what it holds back, and its knobs. It
  // sits on the whole mix, so it is opened over whichever screen asked for it.
  import { onMount } from 'svelte';
  import { LIMIT_STYLES, swapLimit, type Control, type Limit, type Master } from '../../effects.ts';
  import { LIMIT_PRESETS, limitPresetOf } from '../../presets.ts';
  import { app, edit } from '../../state.svelte.ts';
  import Knob from '../Knob.svelte';
  import Plate from '../Plate.svelte';
  import PluginFrame from '../PluginFrame.svelte';
  import { screen } from '../screen.svelte.ts';

  const percent = (v: number) => `${Math.round(v * 100)}%`;
  const ms = (v: number) => `${v < 10 ? Number(v.toFixed(1)) : Math.round(v)} ms`;
  type Turned = Exclude<keyof Limit, 'style'>;
  const KNOBS: { key: Turned; x: number; y: number; size: number; control: Control }[] = [
    { key: 'pushDb', x: 100, y: 262, size: 118, control: { label: 'Push', min: 0, max: 24, step: 0.1, initial: 0, format: (v) => `+${v.toFixed(1)} dB` } },
    { key: 'ceilingDb', x: 228, y: 258, size: 76, control: { label: 'Ceiling', min: -6, max: -1, step: 0.1, initial: -1, format: (v) => `${v.toFixed(1)} dB` } },
    { key: 'releaseMs', x: 320, y: 258, size: 76, control: { label: 'Release', min: 10, max: 1000, step: 1, initial: 100, log: true, format: (v) => (v ? ms(v) : 'Auto') } },
    { key: 'lookMs', x: 412, y: 258, size: 76, control: { label: 'Look ahead', min: 1, max: 10, step: 0.1, initial: 5, format: ms } },
    { key: 'punch', x: 504, y: 258, size: 76, control: { label: 'Punch', min: 0, max: 1, step: 0.01, initial: 0.5, shown: 100, format: percent } },
    { key: 'widthKept', x: 596, y: 258, size: 76, control: { label: 'Width kept', min: 0, max: 1, step: 0.01, initial: 1, shown: 100, format: percent } },
  ];

  const master = $derived(app.project!.master);
  const set = <K extends keyof Master>(key: K, to: Master[K]) => edit((p) => (p.master[key] = to), `master:${key}`);

  // The display. A dot every 8 units; a column holds about a tenth of a second.
  const WIDE = 870;
  const TALL = 150;
  const PITCH = 8;
  const FIRST = 236;
  const COLUMNS = Math.floor((WIDE - FIRST - 8) / PITCH);
  const ROWS = Math.floor(TALL / PITCH);
  /** Five by seven dots for each character a reading can show, one number per row. */
  const DIGITS: Record<string, number[]> = {
    '0': [14, 17, 19, 21, 25, 17, 14], '1': [4, 12, 4, 4, 4, 4, 14], '2': [14, 17, 1, 2, 4, 8, 31],
    '3': [31, 2, 4, 2, 1, 17, 14], '4': [2, 6, 10, 18, 31, 2, 2], '5': [31, 16, 30, 1, 1, 17, 14],
    '6': [6, 8, 16, 30, 17, 17, 14], '7': [31, 1, 2, 4, 8, 8, 8], '8': [14, 17, 17, 14, 17, 17, 14],
    '9': [14, 17, 17, 15, 1, 2, 12], '-': [0, 0, 0, 14, 0, 0, 0], '.': [0, 0, 0, 0, 0, 0, 4],
  };

  let canvas = $state<HTMLCanvasElement>();
  const history: { level: number; held: number }[] = [];
  let lufs = $state(-Infinity);
  let held = $state(0);

  onMount(() => {
    let frame = 0;
    let seen = app.transport;
    let gathered = { level: -120, held: 0, reports: 0 };
    const draw = () => {
      frame = requestAnimationFrame(draw);
      const t = app.transport;
      if (t !== seen && t.playing) {
        seen = t;
        gathered.level = Math.max(gathered.level, t.peakDb);
        gathered.held = Math.min(gathered.held, t.readings[0] ?? 0);
        if (++gathered.reports >= 2) {
          history.push(gathered);
          if (history.length > COLUMNS) history.shift();
          lufs = t.lufs;
          // The most held back in the last second or so.
          held = Math.min(...history.slice(-12).map((h) => h.held));
          gathered = { level: -120, held: 0, reports: 0 };
        }
      }
      paint();
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  });

  function paint() {
    const g = canvas?.getContext('2d');
    if (!canvas || !g) return;
    const sharp = Math.max(1, screen.scale * devicePixelRatio);
    if (canvas.width !== Math.round(WIDE * sharp)) {
      canvas.width = Math.round(WIDE * sharp);
      canvas.height = Math.round(TALL * sharp);
    }
    g.setTransform(sharp, 0, 0, sharp, 0, 0);
    g.clearRect(0, 0, WIDE, TALL);
    const dot = (x: number, y: number, r = 2.6) => {
      g.moveTo(x + r, y);
      g.arc(x, y, r, 0, 2 * Math.PI);
    };
    const fill = (colour: string, path: () => void) => {
      g.fillStyle = colour;
      g.beginPath();
      path();
      g.fill();
    };
    fill('#2a2116', () => {
      for (let x = 8; x < WIDE; x += PITCH) for (let y = 7; y < TALL; y += PITCH) dot(x, y, 2);
    });
    const y = (row: number) => 7 + row * PITCH;
    // Level from 36 dB below full scale to full scale, standing on the bottom row.
    fill('#ffb000', () => {
      history.forEach((h, i) => {
        const x = 8 + FIRST + (COLUMNS - history.length + i) * PITCH;
        const tall = Math.max(0, Math.min(ROWS - 4, Math.round(((h.level + 36) / 36) * (ROWS - 4))));
        for (let row = 0; row < tall; row++) dot(x, y(ROWS - 1 - row));
      });
    });
    // What was held back hangs from the top, a dot for each decibel.
    fill('#ff5a36', () => {
      history.forEach((h, i) => {
        const x = 8 + FIRST + (COLUMNS - history.length + i) * PITCH;
        for (let row = 0; row < Math.min(4, Math.round(-h.held)); row++) dot(x, y(row));
      });
    });
    const write = (text: string, left: number, top: number, pitch: number, colour: string) =>
      fill(colour, () => {
        let x = left;
        for (const letter of text) {
          const rows = DIGITS[letter] ?? DIGITS['-']!;
          rows.forEach((bits, row) => {
            for (let c = 0; c < 5; c++) if (bits & (16 >> c)) dot(x + c * pitch, top + row * pitch, pitch * 0.42);
          });
          x += (letter === '.' ? 4 : 6) * pitch;
        }
      });
    write(lufs > -100 ? lufs.toFixed(1) : '--', 28, 24, 5.6, '#ffb000');
    write(held.toFixed(1), 28, 104, 4.2, '#ff7a50');
  }

  const toggle = () => edit((p) => (p.master.on = !p.master.on));
</script>

<PluginFrame
  title="Limiter"
  number="M"
  name="Headphones"
  colour="#ffb000"
  side={master.side ?? 'A'}
  frozen={false}
  on={master.on}
  onback={() => (app.limiter = false)}
  way="Close Limiter"
  onswap={() => edit((p) => swapLimit(p.master))}
  onon={toggle}
  bare
  presets={{
    names: LIMIT_PRESETS.map((each) => each.name),
    ...limitPresetOf(master),
    choose: (name: string) =>
      edit((p) => {
        const { name: _, ...limit } = LIMIT_PRESETS.find((each) => each.name === name)!;
        Object.assign(p.master, limit, { preset: name, on: true });
      }),
  }}
>
  <div class="plateau">
    <div class="stage">
      <div class="display">
        <canvas bind:this={canvas} aria-hidden="true"></canvas>
        <p class="lufs">LUFS</p>
        <p class="held">dB held back</p>
        <p class="unseen" data-testid="limiter-readings">
          {lufs > -100 ? lufs.toFixed(1) : '--'} LUFS, {held.toFixed(1)} dB held back
        </p>
      </div>

      {#each KNOBS as knob}
        <div
          class={['spot', { large: knob.size > 100 }]}
          style:left="{knob.x - 0.513 * knob.size}px"
          style:top="{knob.y - 0.514 * knob.size}px"
          style:--knob-width="{knob.size}px"
          style:--knob-size="{knob.size}px"
        >
          <Knob control={knob.control} value={master[knob.key]} onchange={(v) => set(knob.key, v)} />
        </div>
      {/each}
      <button class="auto" aria-label="Release set by the sound" aria-pressed={!master.releaseMs} onclick={() => set('releaseMs', master.releaseMs ? 0 : 100)}
        >Auto</button
      >

      <h2>Limiter</h2>
      <div class="plate"><Plate model="TL-16" /></div>
      <div class="styles" role="group" aria-label="Character">
        {#each LIMIT_STYLES as name, style}
          <button aria-pressed={master.style === style} onclick={() => set('style', style)}>{name}</button>
        {/each}
      </div>
    </div>
  </div>
</PluginFrame>

<style>
  .plateau {
    flex: 1;
    display: flex;
    justify-content: center;
    align-items: center;
    min-height: 0;
    overflow: hidden;
    background: #15120f url('../../assets/baked/brushed.webp') center / cover;
  }
  .stage {
    position: relative;
    flex: none;
    width: 915px;
    height: 364px;
    --knob-value: #c9bda6;
  }
  .display {
    position: absolute;
    top: 8px;
    left: 22px;
    width: 870px;
    height: 150px;
    background: #0d0a07;
    border: 1px solid #5a5044;
    border-radius: 12px;
    box-shadow: inset 0 3px 8px #000;
  }
  canvas {
    display: block;
    width: 870px;
    height: 150px;
  }
  .display p {
    position: absolute;
    margin: 0;
    font-size: 14px;
    font-weight: 700;
  }
  .lufs {
    top: 68px;
    left: 28px;
    color: #ffb000;
  }
  .held {
    top: 110px;
    left: 164px;
    color: #ff9a75;
  }
  .display .unseen {
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
  }
  .spot {
    position: absolute;
    --knob-gap: -4px;
    --knob-value-hit: -16px 0 -6px;
  }
  .large {
    --knob-gap: -6px;
  }
  .large :global(.label) {
    font-size: 18px;
  }
  .spot :global(.label) {
    position: relative;
    pointer-events: none;
  }
  /* The value is small to look at and still a finger's width to press. */
  .spot {
    --knob-value-hit: -6px 0 -20px;
  }
  .spot :global(.value) {
    height: 18px;
    min-height: 18px;
    font-weight: 600;
  }
  .auto {
    position: absolute;
    left: 288px;
    top: 176px;
    width: 64px;
    height: 40px;
    padding: 0;
  }
  h2 {
    position: absolute;
    top: 188px;
    left: 690px;
    margin: 0;
    font-size: 30px;
    line-height: 36px;
  }
  .plate {
    position: absolute;
    top: 232px;
    left: 690px;
  }
  .styles {
    position: absolute;
    top: 284px;
    left: 690px;
    display: flex;
    gap: 3px;
  }
  .styles button {
    width: 66px;
    height: 40px;
    padding: 0;
    font-weight: 700;
  }
  .styles button[aria-pressed='true'],
  .auto[aria-pressed='true'] {
    color: #17110a;
    background: var(--amber);
  }
</style>
