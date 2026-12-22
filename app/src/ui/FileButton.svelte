<script lang="ts">
  import { app } from '../state.svelte.ts';

  let { label, multiple = false, testid, onfiles }: {
    label: string;
    multiple?: boolean;
    testid: string;
    onfiles: (files: FileList) => void;
  } = $props();
</script>

<label class="button" class:off={!!app.busy}>
  {label}
  <input
    type="file"
    accept=".wav,audio/wav,audio/x-wav"
    {multiple}
    disabled={!!app.busy}
    data-testid={testid}
    onchange={(event) => {
      const input = event.currentTarget;
      if (input.files?.length) onfiles(input.files);
    }}
  />
</label>

<style>
  .off {
    opacity: 0.5;
  }
  input {
    position: absolute;
    width: 1px;
    height: 1px;
    opacity: 0;
  }
</style>
