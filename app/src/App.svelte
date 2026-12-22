<script lang="ts">
  // The first build only proves that the engine compiles, ships and runs.
  async function check() {
    const bytes = await (await fetch('engine.wasm')).arrayBuffer();
    const { instance } = await WebAssembly.instantiate(bytes);
    const frontGain = instance.exports.sl_front_gain as () => number;
    return frontGain() === 2;
  }
</script>

<main>
  <h1>Spatial Lab</h1>
  {#await check()}
    <p>Loading the engine.</p>
  {:then ok}
    <p data-testid="engine">{ok ? 'Engine ready.' : 'Engine loaded but gave a wrong answer.'}</p>
  {:catch error}
    <p data-testid="engine">Engine failed to load: {error.message}</p>
  {/await}
</main>

<style>
  main {
    padding: 24px 16px;
  }
</style>
