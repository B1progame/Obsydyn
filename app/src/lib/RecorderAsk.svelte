<script lang="ts">
  // Asked once, after an update, of people who never answered: should the small recorder run from sign-in? Yes is
  // preselected, No is one press away. Nothing is switched on without this answer.
  import Icon from './Icon.svelte'
  import Sheet from './Sheet.svelte'
  import { app, closeOv, setG, toast } from './state.svelte'
  import { api } from './api'
  import { tr } from './lang.svelte'
  import { backHandlers } from './nav'
  let busy = $state(false)
  async function answer(yes: boolean) {
    if (busy) return
    busy = true
    try {
      await api.recorderSet(yes)
      app.g['recorder'] = yes ? 'on' : 'off'
      await setG('recorder_asked', '1')
      toast(yes ? tr('Recorder on') : tr('Recorder off'))
    } catch (e) { toast(String(e)) }
    busy = false
    closeOv('recask')
  }
  $effect(() => { backHandlers.recask = () => answer(false); return () => { delete backHandlers.recask } })
</script>

<Sheet eyebrow="New" title="Note every game you play?" sub="A tiny helper starts when you sign in to this PC, with no window, and writes down which games run and how long programs are used. It needs next to no power. You can change this any time in Settings, Startup." foot="Nothing leaves this PC." z={71}>
  {#snippet mark()}<Icon name="clock" size={34} sw={1.5} />{/snippet}
  {#snippet actions()}
    <button class="lg-pill pri" data-f data-default disabled={busy} onclick={() => answer(true)}><Icon name="check" size={24} />Yes, record</button>
    <button class="lg-pill quiet" data-f disabled={busy} onclick={() => answer(false)}>No</button>
  {/snippet}
</Sheet>
