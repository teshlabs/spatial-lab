<script lang="ts">
  // The maker's plate on a plugin's face.
  import Mark from './Mark.svelte';

  let { model }: { model: string } = $props();
</script>

<p class="plate"><Mark width={20} /> Tesh Labs <b>{model}</b></p>

<style>
  .plate {
    display: flex;
    align-items: center;
    gap: 6px;
    margin: 0;
    padding: 3px 7px 3px 8px;
    font-size: 13px;
    font-weight: 600;
    color: #e4e7ea;
    background: #0c0d0e;
    border: 1px solid #3f444b;
    border-radius: 4px;
  }
  b {
    font-size: 12px;
    color: var(--amber);
  }
</style>
