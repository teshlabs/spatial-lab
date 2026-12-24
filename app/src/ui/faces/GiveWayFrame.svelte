<script lang="ts">
  // Give Way on a group or on the whole mix, in its frame.
  import { swapSides, type Effect } from '../../effects.ts';
  import { fromPreset, PRESETS, presetOf } from '../../presets.ts';
  import { app, edit, giveWayFor, type GiveWayTarget } from '../../state.svelte.ts';
  import PluginFrame from '../PluginFrame.svelte';
  import GiveWay from './GiveWay.svelte';

  let { target, onback }: { target: GiveWayTarget; onback: () => void } = $props();

  const group = $derived(target === 'mix' ? undefined : app.project!.groups.find((g) => g.id === target.group));
  const shown = $derived(giveWayFor(app.project!, target));
  const sounds = $derived(app.project!.sounds);
  // Those with one of their own, or of their group's, are not under this one.
  const members = $derived(
    sounds.flatMap((s, i) => {
      if (s.effects.some((e) => e.type === 'giveway')) return [];
      const under = app.project!.groups.find((g) => g.id === s.group);
      return (target === 'mix' ? !under?.giveWay : s.group === target.group) ? [i] : [];
    }),
  );

  function change(f: (e: Effect) => void, key = '') {
    edit((p) => {
      const e = giveWayFor(p, target);
      if (e) f(e);
    }, key);
  }

  const own = {
    value: (k: number) => shown!.p[k]!,
    put: (k: number, v: number) => change((e) => (e.p[k] = v), `giveway:${target === 'mix' ? 'mix' : target.group}:${k}`),
  };
  const presets = PRESETS.giveway!;

  // An undo can take away the one whose face is up.
  $effect(() => {
    if (!shown) onback();
  });
</script>

{#if shown}
  <PluginFrame
    title="Give Way"
    number={group ? 'G' : 'M'}
    name={group ? group.name : 'Whole mix'}
    colour="#8fc4a0"
    side={shown.side ?? 'A'}
    frozen={false}
    on={shown.on}
    {onback}
    onswap={() => change(swapSides)}
    onon={() => change((e) => (e.on = !e.on))}
    bare
    presets={{
      names: presets.map((each) => each.name),
      ...presetOf(shown),
      choose: (name: string) =>
        change((e) => {
          e.p = fromPreset(e, presets.find((each) => each.name === name)!);
          e.preset = name;
        }),
    }}
  >
    <GiveWay settings={shown} index={-1} {own} {members} still={false} onlead={(id) => change((e) => (e.lead = id))} />
  </PluginFrame>
{/if}
