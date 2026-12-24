<script lang="ts">
  import { accent } from '../settings.svelte.ts';
  // The whole song, a line for each sound, with the part on screen framed. Drag to move about.
  import { songFrames } from '../project.ts';
  import { app } from '../state.svelte.ts';
  import { screen } from './screen.svelte.ts';

  const HEIGHT = 40;

  /** `perPx` and `timelineWidth` say how much of the song the timeline shows. */
  let { perPx, timelineWidth }: { perPx: number; timelineWidth: number } = $props();

  let canvas = $state<HTMLCanvasElement>();
  let width = $state(300);

  const sounds = $derived(app.project?.sounds ?? []);
  const length = $derived(Math.max(1, app.project ? songFrames(app.project) : 0));
  const shown = $derived(perPx * timelineWidth);
  const scale = $derived(width / Math.max(length, app.timeline.left + shown));

  function show(e: PointerEvent) {
    const box = canvas!.getBoundingClientRect();
    const at = ((e.clientX - box.left) / box.width) * Math.max(length, app.timeline.left + shown);
    app.timeline.left = Math.max(0, Math.min(length - shown / 2, at - shown / 2));
  }

  $effect(() => {
    if (!canvas || width <= 0) return;
    const ratio = Math.min(3, window.devicePixelRatio * screen.scale);
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(HEIGHT * ratio);
    const g = canvas.getContext('2d')!;
    g.setTransform(ratio, 0, 0, ratio, 0, 0);
    g.fillStyle = '#090a0b';
    g.fillRect(0, 0, width, HEIGHT);
    const each = (HEIGHT - 4) / Math.max(1, sounds.length);
    sounds.forEach((s, i) => {
      g.fillStyle = s.colour;
      const thick = Math.max(0.6, Math.min(4, each * 0.6));
      for (const c of s.clips) g.fillRect(c.start * scale, 2 + (i + 0.5) * each - thick / 2, Math.max(1, c.length * scale), thick);
    });
    const from = app.timeline.left * scale;
    const to = Math.min(width, from + shown * scale);
    g.fillStyle = 'rgb(255 176 0 / 16%)';
    g.strokeStyle = accent();
    g.lineWidth = 1.5;
    g.beginPath();
    g.roundRect(from + 0.75, 0.75, Math.max(6, to - from - 1.5), HEIGHT - 1.5, 3);
    g.fill();
    g.stroke();
  });
</script>

<div bind:clientWidth={width}>
  <canvas
    bind:this={canvas}
    aria-label="The whole song"
    onpointerdown={(e) => {
      canvas!.setPointerCapture(e.pointerId);
      show(e);
    }}
    onpointermove={(e) => e.buttons && show(e)}
  ></canvas>
</div>

<style>
  div {
    flex: 1;
    min-width: 0;
    height: 40px;
  }
  canvas {
    display: block;
    width: 100%;
    height: 40px;
    border-radius: 4px;
    touch-action: none;
  }
</style>
