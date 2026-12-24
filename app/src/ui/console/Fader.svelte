<script lang="ts">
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
    oninput(toDb(Number(input.value) / 1000));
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
    background: linear-gradient(#040404, #040404) center / 6px calc(100% - 8px) no-repeat,
      linear-gradient(#3b4047, #3b4047) center / 8px calc(100% - 6px) no-repeat;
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
    background: linear-gradient(var(--raised) 46%, var(--text) 46% 54%, var(--raised) 54%);
    border: 1px solid #0f1012;
    border-radius: 5px;
  }
  .driven::-webkit-slider-thumb {
    box-shadow: 0 0 0 2px var(--amber);
  }
  .driven::-moz-range-thumb {
    box-shadow: 0 0 0 2px var(--amber);
  }
</style>
