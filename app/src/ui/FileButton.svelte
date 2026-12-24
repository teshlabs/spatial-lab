<script lang="ts">
  import { SOUND_FILES } from '../import/decode.ts';
  import { app } from '../state.svelte.ts';

  let { label, multiple = false, primary = false, accept = SOUND_FILES, testid, onfiles }: {
    label: string;
    multiple?: boolean;
    primary?: boolean;
    accept?: string;
    testid: string;
    onfiles: (files: File[]) => void;
  } = $props();
</script>

<label class={['button', { off: app.busy, primary }]}>
  {label}
  <input
    type="file"
    {accept}
    {multiple}
    disabled={!!app.busy}
    data-testid={testid}
    onchange={(event) => {
      const input = event.currentTarget;
      // Copied, since clearing the input below empties its list.
      if (input.files?.length) onfiles([...input.files]);
      // So that picking the same files again is noticed.
      input.value = '';
    }}
  />
</label>

<style>
  .primary {
    color: #07110f;
    background: linear-gradient(color-mix(in srgb, var(--amber), #fff 18%), var(--amber));
  }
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
