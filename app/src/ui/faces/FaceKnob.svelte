<script lang="ts">
  // A knob set on a painted face by where its centre is.
  import type { Effect } from '../../effects.ts';
  import { app } from '../../state.svelte.ts';
  import { letGo } from '../../steer.svelte.ts';
  import Knob from '../Knob.svelte';
  import { control, moved, set, value } from './face.svelte.ts';

  let { settings, index, k, still, x, y, size, gap, large = false, target }: {
    settings: Effect;
    index: number;
    /** What its lane belongs to, where that is not the sound: a space return. */
    target?: string;
    /** Which of the plugin's controls. */
    k: number;
    still: boolean;
    x: number;
    y: number;
    size: number;
    /** How far the name is drawn up into the knob's square. */
    gap: number;
    /** A large knob, with marks of its own drawn on the face round it. */
    large?: boolean;
  } = $props();

  const of = $derived(target ?? app.project!.sounds[index]!.id);
</script>

<!-- The cap is a little up and left of the square's centre, to leave room for its shadow. -->
<div
  class={['spot', { large }]}
  style:left="{x - 0.513 * size}px"
  style:top="{y - 0.514 * size}px"
  style:--knob-width="{size}px"
  style:--knob-size="{size}px"
  style:--knob-gap="{gap}px"
>
  <Knob
    control={control(settings.type, k)}
    value={value(settings, of, k)}
    disabled={still}
    moved={moved(of, settings.type, k)}
    onchange={(v) => set(of, index, settings.type, k, v)}
    onrelease={() => letGo(of, `fx.${settings.type}.${k}`)}
  />
</div>

<style>
  .spot {
    position: absolute;
    --knob-value-hit: -16px 0 -6px;
  }
  .spot :global(.label) {
    position: relative;
    pointer-events: none;
  }
  .spot :global(.value) {
    height: 18px;
    min-height: 18px;
    font-weight: 600;
  }
  /* A large knob's square is far bigger than its cap: what is round it does not take the finger. */
  .large {
    --knob-tick: transparent;
  }
  .large :global(.turn) {
    clip-path: circle(42% at 51.3% 51.4%);
  }
  .large :global(.label) {
    font-size: 18px;
  }
</style>
