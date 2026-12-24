<script lang="ts">
  // Harmattan in its frame: a space return's, or a sound's, which is its own or a send to a
  // return. A sound also says where it goes and how much of it is sent.
  import { EFFECTS, HARMATTAN, swapSides, type Effect } from '../../effects.ts';
  import { fromPreset, PRESETS, presetOf } from '../../presets.ts';
  import { ownSpace, sendsTo, settleSpaces, spaceOf, type SpaceSlot } from '../../project.ts';
  import { app, edit, importRoom } from '../../state.svelte.ts';
  import { hint, letGo, steer } from '../../steer.svelte.ts';
  import PluginFrame from '../PluginFrame.svelte';
  import { ROOM_SECONDS } from '../../import/room.ts';
  import { control, value } from './face.svelte.ts';
  import Harmattan from './Harmattan.svelte';

  let { slot = null, index = 0, onback }: {
    /** The space return to show, or null to show what the sound at `index` has. */
    slot?: SpaceSlot | null;
    index?: number;
    onback: () => void;
  } = $props();

  const sound = $derived(slot === null ? app.project!.sounds[index]! : null);
  const effect = $derived(sound?.effects.find((e) => e.type === 'harmattan'));
  const to = $derived(slot ?? (effect ? sendsTo(effect) : null));
  const back = $derived(to === null ? null : (spaceOf(app.project!, to) ?? null));
  // What the face shows and changes: the return's settings, or the sound's own.
  const shown = $derived(back?.space ?? effect);
  const target = $derived(back ? back.id : sound!.id);
  const key = $derived(back ? -1 - to! : index);
  const owner = $derived(ownSpace(app.project!));

  /** Changes the settings being shown, in one step of undo. */
  function change(f: (e: Effect) => void) {
    edit((p) => {
      const at = back
        ? spaceOf(p, to!)!.space!
        : p.sounds[index]!.effects.find((e) => e.type === 'harmattan')!;
      f(at);
    });
  }

  const toggle = () => {
    if (sound) {
      edit((p) => {
        const e = p.sounds[index]!.effects.find((x) => x.type === 'harmattan')!;
        e.on = !e.on;
      });
    } else change((e) => (e.on = !e.on));
  };

  function goes(where: number) {
    if (where === 0 && owner && owner.id !== sound!.id) {
      return hint(`${owner.name} has a Directional reverb of its own, and the phone has room for one.`);
    }
    // Read before the change, which takes the sound off the return.
    const from = back?.space;
    edit((p) => {
      const e = p.sounds[index]!.effects.find((x) => x.type === 'harmattan')!;
      // Its own starts from what it was being heard through.
      if (where === 0 && from) {
        e.p = [...from.p.slice(0, HARMATTAN.goes), 0, e.p[HARMATTAN.send]!];
        e.p[HARMATTAN.blend] = EFFECTS.harmattan.controls[HARMATTAN.blend]!.initial;
        if (from.room) e.room = { ...from.room };
      } else e.p[HARMATTAN.goes] = where;
      settleSpaces(p);
    });
  }

  async function load(file: File) {
    try {
      const { room, cut } = await importRoom(file);
      change((e) => (e.room = room));
      if (cut) hint(`Only the first ${ROOM_SECONDS} seconds of the room were kept.`);
    } catch (error) {
      hint(`${file.name} ${(error as Error).message}`);
    }
  }

  const presets = PRESETS.harmattan!;
</script>

{#if shown}
  <PluginFrame
    title="Directional reverb"
    number={sound ? index + 1 : 'R'}
    name={sound ? sound.name : `Space return ${to! + 1}`}
    colour={sound ? sound.colour : '#8b929c'}
    side={shown.side ?? 'A'}
    frozen={false}
    on={sound ? effect!.on : shown.on}
    {onback}
    onswap={() => change(swapSides)}
    onon={toggle}
    bare
    presets={{
      names: presets.map((each) => each.name),
      ...(shown.room ? { at: shown.room.name, changed: false } : presetOf(shown)),
      choose: (name: string) =>
        change((e) => {
          const preset = presets.find((each) => each.name === name);
          if (!preset) return;
          delete e.room;
          e.p = fromPreset(e, preset);
          e.preset = name;
        }),
    }}
  >
    <div class="body">
      <Harmattan
        settings={shown}
        {target}
        index={key}
        still={false}
        onroom={load}
        onunroom={(type) =>
          change((e) => {
            delete e.room;
            e.p[HARMATTAN.type] = type;
          })}
      />
      {#if sound && effect}
        <div class="where">
          <div role="group" aria-label="Goes to">
            {#each control('harmattan', HARMATTAN.goes).choices! as choice}
              <button aria-pressed={Math.round(effect.p[HARMATTAN.goes]!) === choice.value} onclick={() => goes(choice.value)}
                >{choice.label}</button
              >
            {/each}
          </div>
          {#if back}
            {const send = $derived(value(effect, sound.id, HARMATTAN.send))}
            <label>
              Send
              <input
                type="range"
                min="-48"
                max="0"
                step="0.5"
                value={send}
                aria-valuetext="{send} dB"
                oninput={(e) => steer(sound.id, `fx.harmattan.${HARMATTAN.send}`, Number(e.currentTarget.value), `send:${index}`)}
                onchange={() => letGo(sound.id, `fx.harmattan.${HARMATTAN.send}`)}
              />
              <b>{send} dB</b>
            </label>
          {/if}
        </div>
      {/if}
    </div>
  </PluginFrame>
{/if}

<style>
  .body {
    position: relative;
    flex: 1;
    display: flex;
    min-height: 0;
  }
  .where {
    position: absolute;
    bottom: 1px;
    left: max(8px, calc(50% - 449px));
    display: flex;
    align-items: center;
    gap: 8px;
    color: #181a1c;
    font-weight: 700;
  }
  .where div {
    display: flex;
    gap: 2px;
    padding: 1px;
    background: var(--panel);
    border-radius: 7px;
  }
  .where button {
    height: 40px;
    min-height: 40px;
    min-width: 54px;
    padding: 0 3px;
    font-size: 13px;
    color: #cfd2d6;
    background: none;
    border: 0;
    box-shadow: none;
  }
  .where button[aria-pressed='true'] {
    color: #181a1c;
    background: #b6bac0;
  }
  .where label {
    display: flex;
    align-items: center;
    gap: 4px;
    font-size: 13px;
  }
  .where input {
    width: 72px;
    height: 40px;
    accent-color: #191b1e;
  }
  .where b {
    width: 46px;
  }
</style>
