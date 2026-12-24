<script lang="ts">
  // A sound's effects: open one, switch it, move it, replace it, copy it to another sound, or
  // take it off.
  import { EFFECTS, isInsert, ordered, type Effect, type FxType } from '../../effects.ts';
  import { isFrozen, settleSpaces } from '../../project.ts';
  import { addable, addEffect, app, edit, newEffectOn, openFace, unfreezeSound } from '../../state.svelte.ts';

  let { index, onclose }: { index: number; onclose: () => void } = $props();

  const sound = $derived(app.project!.sounds[index]!);
  const frozen = $derived(isFrozen(app.project!, sound));
  // A frozen sound's inserts are in its audio, so they cannot be changed until it is unfrozen.
  const fixed = (type: FxType) => frozen && isInsert(type);
  const free = $derived(addable(app.project!, sound));
  // Where an effect can be copied: any other sound that could take it.
  const takers = (type: FxType) =>
    app.project!.sounds.flatMap((s, i) => (i !== index && addable(app.project!, s).includes(type) ? [{ s, i }] : []));

  function change(f: (effects: Effect[]) => Effect[]) {
    edit((p) => {
      p.sounds[index]!.effects = ordered(f(p.sounds[index]!.effects));
      settleSpaces(p);
    });
  }

  /** Inserts run in order; the sends come after them all and have none. */
  const inserts = $derived(sound.effects.filter((e) => isInsert(e.type)));

  function move(type: FxType, step: number) {
    change((effects) => {
      const next = [...effects];
      const from = next.findIndex((e) => e.type === type);
      const [moved] = next.splice(from, 1);
      next.splice(from + step, 0, moved!);
      return next;
    });
  }

  function replace(type: FxType, by: FxType) {
    change((effects) => effects.map((e) => (e.type === type ? newEffectOn(app.project!, index, by) : e)));
  }

  function copy(type: FxType, to: number) {
    edit((p) => {
      const from = p.sounds[index]!.effects.find((e) => e.type === type)!;
      p.sounds[to]!.effects = ordered([...p.sounds[to]!.effects, { ...from, p: [...from.p] }]);
      settleSpaces(p);
    });
  }

  function open(type: FxType) {
    onclose();
    openFace(index, type);
  }

  /** A menu that goes back to its title once something is chosen from it. */
  const pick = (then: (value: string) => void) => (e: Event & { currentTarget: HTMLSelectElement }) => {
    if (e.currentTarget.value) then(e.currentTarget.value);
    e.currentTarget.value = '';
  };
</script>

<dialog {@attach (d: HTMLDialogElement) => d.showModal()} {onclose} aria-label="Effects on {sound.name}">
  <header>
    <h2>Effects on {sound.name}</h2>
    <button onclick={onclose}>Done</button>
  </header>
  {#if frozen}
    <p>{sound.name} is frozen: it plays a render of its effects. <button onclick={() => unfreezeSound(index)}>Unfreeze</button></p>
  {/if}
  <ol>
    {#each sound.effects as effect (effect.type)}
      {const name = $derived(EFFECTS[effect.type].name)}
      {const at = $derived(inserts.findIndex((e) => e.type === effect.type))}
      <li>
        <button class="face" onclick={() => open(effect.type)}>{name}</button>
        <button
          aria-label="{name} on"
          aria-pressed={effect.on}
          disabled={fixed(effect.type)}
          onclick={() => change((all) => all.map((e) => (e.type === effect.type ? { ...e, on: !e.on } : e)))}>On</button
        >
        <button aria-label="Move {name} earlier" disabled={at <= 0 || frozen} onclick={() => move(effect.type, -1)}>▲</button>
        <button aria-label="Move {name} later" disabled={at < 0 || at === inserts.length - 1 || frozen} onclick={() => move(effect.type, 1)}>▼</button>
        <select aria-label="Replace {name}" disabled={!free.length || fixed(effect.type)} onchange={pick((v) => replace(effect.type, v as FxType))}>
          <option value="">Replace</option>
          {#each free as type}<option value={type}>{EFFECTS[type].name}</option>{/each}
        </select>
        <select aria-label="Copy {name} to" disabled={!takers(effect.type).length} onchange={pick((v) => copy(effect.type, Number(v)))}>
          <option value="">Copy to</option>
          {#each takers(effect.type) as { s, i }}<option value={String(i)}>{i + 1} {s.name}</option>{/each}
        </select>
        <button class="danger" aria-label="Remove {name}" disabled={fixed(effect.type)} onclick={() => change((all) => all.filter((e) => e.type !== effect.type))}>×</button>
      </li>
    {/each}
  </ol>
  {#if free.length}
    <select aria-label="Add effect to {sound.name}" onchange={pick((v) => addEffect(index, v as FxType))}>
      <option value="">+ Effect</option>
      {#each free as type}<option value={type}>{EFFECTS[type].name}</option>{/each}
    </select>
  {/if}
</dialog>

<style>
  dialog {
    width: min(600px, 96vw);
  }
  header,
  li {
    display: flex;
    align-items: center;
    gap: 5px;
  }
  header {
    justify-content: space-between;
  }
  h2 {
    margin: 0;
    font-size: 19px;
  }
  ol {
    margin: 8px 0;
    padding: 0;
    list-style: none;
  }
  li {
    margin-bottom: 5px;
  }
  li button {
    padding: 0 8px;
  }
  li select {
    width: 88px;
    padding: 0 4px;
  }
  .face {
    flex: 1;
    justify-content: flex-start;
  }
  button:disabled,
  select:disabled {
    opacity: 0.4;
  }
</style>
