<script lang="ts">
  import { Engine } from './audio/engine.ts';
  import { fetchFilters } from './audio/filters.ts';

  // Until there are screens, the page proves that the engine and its filters load.
  async function load() {
    const [module, filters] = await Promise.all([
      WebAssembly.compileStreaming(fetch('engine.wasm')),
      fetchFilters(document.baseURI),
    ]);
    new Engine(module, filters).process();
  }
</script>

<main>
  <h1>Spatial Lab</h1>
  {#await load()}
    <p>Loading the engine.</p>
  {:then}
    <p data-testid="engine">Engine ready.</p>
  {:catch error}
    <p data-testid="engine">Engine failed to load: {error.message}</p>
  {/await}
</main>

<style>
  main {
    padding: 24px 16px;
  }
</style>
