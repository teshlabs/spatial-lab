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
    color: #1a1208;
    background: linear-gradient(#ffcf6e, #e8950f);
    box-shadow: inset 0 1px 0 #ffe3a8, 0 1px 3px #000a;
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
