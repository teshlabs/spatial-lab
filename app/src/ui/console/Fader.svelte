<script lang="ts">
  import { tap } from '../../haptics.ts';
  // An upright fader that follows the desk's law. A double tap brings it back to unity.
  import { levelText, toDb, TOP_DB, toTravel } from '../../console/fader.ts';

  let { db, label, ceiling = TOP_DB, driven = false, oninput, onrelease }: {
    db: number;
    label: string;
    ceiling?: number;
    /** A lane is moving it. */
    driven?: boolean;
    oninput: (db: number) => void;
    onrelease?: () => void;
  } = $props();

  function moved(input: HTMLInputElement) {
    const highest = Math.round(toTravel(ceiling) * 1000);
    // The cap stops at the ceiling, though the groove goes on.
    if (Number(input.value) > highest) input.value = String(highest);
    const next = toDb(Number(input.value) / 1000);
    // Felt as the fader comes to or passes unity.
    if ((db < 0 && next >= 0) || (db > 0 && next <= 0)) tap();
    oninput(next);
    // A change that was not taken, because a lane has the control, puts the cap back.
    input.value = String(Math.round(toTravel(db) * 1000));
  }
</script>

<input
  type="range"
  min="0"
  max="1000"
  step="1"
  aria-label={label}
  aria-valuetext={levelText(db)}
  value={Math.round(toTravel(db) * 1000)}
  class={{ driven }}
  oninput={(e) => moved(e.currentTarget)}
  onchange={onrelease}
  onpointerup={onrelease}
  onpointercancel={onrelease}
  ondblclick={() => {
    oninput(0);
    onrelease?.();
  }}
/>

<style>
  input[type='range'] {
    width: 44px;
    height: 100%;
    margin: 0;
    /* The groove. */
    background: linear-gradient(#050403, #050403) center / 6px calc(100% - 8px) no-repeat,
      linear-gradient(#4a4238, #4a4238) center / 8px calc(100% - 6px) no-repeat;
    appearance: none;
    writing-mode: vertical-lr;
    direction: rtl;
    touch-action: none;
    cursor: ns-resize;
  }
  input[type='range']::-webkit-slider-runnable-track {
    width: 44px;
    height: 100%;
    background: none;
  }
  input[type='range']::-webkit-slider-thumb {
    appearance: none;
    width: 34px;
    height: 40px;
    margin-left: 5px;
    background: linear-gradient(#6e655a, #4a4238 44%, #f3eadb 45%, #f3eadb 53%, #4a4238 54%, #332d26);
    border: 1px solid #14110d;
    border-radius: 5px;
    box-shadow: 0 3px 5px #000a, inset 0 1px 0 #8a8072;
  }
  .driven::-webkit-slider-thumb {
    box-shadow: 0 0 0 2px var(--amber);
  }
  .driven::-moz-range-thumb {
    box-shadow: 0 0 0 2px var(--amber);
  }
</style>
