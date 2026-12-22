<script lang="ts">
  import { ROLES, type Role } from '../project.ts';
  import { addSounds, app, close, edit, seconds, setReference } from '../state.svelte.ts';
  import FileButton from './FileButton.svelte';
  import Space from './Space.svelte';
  import Transport from './Transport.svelte';

  let tab = $state<'space' | 'sounds'>('space');
  const roleName = (role: Role) => (role === 'accompanying_parts' ? 'accompaniment' : role);
</script>

{#if app.project}
  <header class="top">
    <button aria-label="Back to songs" disabled={!!app.busy} onclick={close}>‹</button>
    <input
      class="name"
      aria-label="Song name"
      value={app.project.name}
      onchange={(e) => edit((p) => (p.name = e.currentTarget.value.trim() || p.name))}
    />
  </header>

  <main>
    {#if tab === 'space'}
      <Space />
    {:else}
    <ul class="list">
      {#each app.project.sounds as sound, i (sound.id)}
        <li class="card sound" data-testid="sound">
          <div>
            <div class="title">{sound.name}</div>
            <div class="muted">{sound.channels === 2 ? 'stereo' : 'mono'}, {seconds(sound.frames)}</div>
          </div>
          <select
            aria-label="Role of {sound.name}"
            value={sound.role}
            onchange={(e) => edit((p) => (p.sounds[i]!.role = e.currentTarget.value as Role))}
          >
            {#each ROLES as role}<option value={role}>{roleName(role)}</option>{/each}
          </select>
        </li>
      {/each}
    </ul>

    <div class="row">
      <FileButton label="Add sounds" multiple testid="add-sounds" onfiles={addSounds} />
      <FileButton
        label={app.project.reference ? 'Replace stereo mix' : 'Add stereo mix'}
        testid="add-mix"
        onfiles={setReference}
      />
    </div>
    {/if}
  </main>

  <footer>
    <Transport />
    <nav aria-label="Screens">
      <button aria-current={tab === 'space'} onclick={() => (tab = 'space')}>Space</button>
      <button aria-current={tab === 'sounds'} onclick={() => (tab = 'sounds')}>Sounds</button>
    </nav>
  </footer>
{/if}

<style>
  .name {
    flex: 1;
    min-width: 0;
  }
  .sound {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 8px;
  }
  .title {
    overflow-wrap: anywhere;
  }
</style>
