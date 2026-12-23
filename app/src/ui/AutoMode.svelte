<script lang="ts">
  // What moving a control while the song plays does to its lane: nothing, write while held, or
  // write until the song stops.
  import { app } from '../state.svelte.ts';
  import { AUTO_MODES } from '../write.ts';

  const next = () => (app.auto = AUTO_MODES[(AUTO_MODES.indexOf(app.auto) + 1) % AUTO_MODES.length]!);
  const name = { read: 'Read', touch: 'Touch', latch: 'Latch' };
</script>

<button class={{ writes: app.auto !== 'read' }} aria-label="Automation: {name[app.auto]}" onclick={next}>{name[app.auto]}</button>

<style>
  .writes {
    color: #fff3dd;
    background: #8b2f22;
  }
</style>
