<script lang="ts">
  // A licence read inside the app: following a link would put the text in the app's place.
  let { name, url, onclose }: { name: string; url: string; onclose: () => void } = $props();
  const text = $derived(
    fetch(url).then((r) => (r.ok ? r.text() : Promise.reject(new Error('it could not be read')))),
  );
</script>

<dialog {@attach (d: HTMLDialogElement) => d.showModal()} {onclose} aria-label={name}>
  <header>
    <h2>{name}</h2>
    <button onclick={onclose}>Done</button>
  </header>
  {#await text}
    <p>Reading</p>
  {:then words}
    <pre>{words}</pre>
  {:catch error}
    <p role="alert">{error.message}</p>
  {/await}
</dialog>

<style>
  dialog {
    width: 640px;
    max-width: calc(100vw - 16px);
  }
  header {
    display: flex;
    justify-content: space-between;
    align-items: center;
  }
  h2 {
    margin: 0;
  }
  pre {
    white-space: pre-wrap;
    font-size: 14px;
    user-select: text;
  }
</style>
