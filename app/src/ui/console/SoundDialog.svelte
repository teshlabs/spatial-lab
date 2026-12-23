<script lang="ts">
  // What a sound is called, what it does in the mix and which group it moves with.
  import { setGroup } from '../../console/strips.ts';
  import { ROLES, soundEnd, type Role } from '../../project.ts';
  import { app, edit, seconds } from '../../state.svelte.ts';

  let { index, onclose }: { index: number; onclose: () => void } = $props();

  const sound = $derived(app.project!.sounds[index]!);
  const roleName = (role: Role) => (role === 'accompanying_parts' ? 'accompaniment' : role);
</script>

<dialog {@attach (d: HTMLDialogElement) => d.showModal()} {onclose} aria-label="Sound {index + 1}">
  <p>{index + 1}, {sound.channels === 2 ? 'stereo' : 'mono'}, {seconds(soundEnd(sound))}</p>
  <label>
    Name
    <input
      value={sound.name}
      onchange={(e) => edit((p) => (p.sounds[index]!.name = e.currentTarget.value.trim() || p.sounds[index]!.name))}
    />
  </label>
  <label>
    Role
    <select
      aria-label="Role of {sound.name}"
      value={sound.role}
      onchange={(e) => edit((p) => (p.sounds[index]!.role = e.currentTarget.value as Role))}
    >
      {#each ROLES as role}<option value={role}>{roleName(role)}</option>{/each}
    </select>
  </label>
  <label>
    Group
    <select
      aria-label="Group of {sound.name}"
      value={sound.group ?? ''}
      onchange={(e) => edit((p) => setGroup(p, index, e.currentTarget.value || null))}
    >
      <option value="">None</option>
      {#each app.project!.groups as group (group.id)}<option value={group.id}>{group.name}</option>{/each}
      <option value="new">New group</option>
    </select>
  </label>
  <button class="primary" onclick={onclose}>Done</button>
</dialog>

<style>
  dialog {
    width: 300px;
  }
  p {
    margin: 0 0 8px;
    color: var(--muted);
  }
  label {
    display: grid;
    grid-template-columns: 52px 1fr;
    align-items: center;
    gap: 8px;
    margin-bottom: 8px;
  }
  button {
    display: flex;
    margin-left: auto;
  }
</style>
