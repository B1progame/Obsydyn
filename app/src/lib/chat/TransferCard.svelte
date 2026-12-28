<script lang="ts">
  // The friends page: why this PC is empty and how the history gets here, or the question of another device
  // that wants it. The code has to be the same on both, and nothing goes without a yes.
  import { onMount } from 'svelte'
  import PadBtn from '../PadBtn.svelte'
  import { tr, tf } from '../lang.svelte'
  import { transfer, sync, askHistory, cancelHistory, answerHistory, historyRead } from './transfer.svelte'

  onMount(() => void sync())
  const v = $derived(transfer.view)
  const code = (c: string) => c.replace(/(\d{3})(?=\d)/g, '$1 ')
</script>

{#if v || transfer.step}
  <section class="move lg-inset" aria-live="polite">
    {#if transfer.step}
      <b>{transfer.step.kind === 'send' ? tr('Sending your history') : tr('Getting your messages')}</b>
      <progress max={transfer.step.total || 1} value={transfer.step.done}></progress>
    {:else if v?.question}
      <b>{tr('Send your history?')}</b>
      <p>{tf('Your device “{0}” would like your earlier messages.', v.question.label)}</p>
      <p class="code" data-raw>{code(v.question.code)}</p>
      <p class="quiet">{tr('Send only if the same code is on that device.')}</p>
      <div class="btns">
        <button class="lg-pill sm pri" data-f disabled={transfer.busy} onclick={() => answerHistory(true)}>{tr('Send history')}</button>
        <button class="lg-pill sm quiet" data-f disabled={transfer.busy} onclick={() => answerHistory(false)}>{tr('Not now')}</button>
      </div>
    {:else if v?.got != null}
      <b>{v.got ? tf('{0} messages are now on this PC.', v.got) : tr('There was nothing new to get.')}</b>
      <p class="quiet">{tr('Photos and files come straight from the other device while both are open.')}</p>
      <div class="btns"><button class="lg-pill sm pri" data-f onclick={historyRead}>{tr('Done')}</button></div>
    {:else if v?.own}
      <b>{v.own.state === 'denied' ? tr('Declined on the other device') : v.own.state === 'open' ? tr('Waiting for your other device') : tr('Your history is on its way')}</b>
      {#if v.own.state === 'open'}
        <p class="quiet">{tr('Open Obsydyn on your other device and say yes there. The same code has to show:')}</p>
        <p class="code" data-raw>{code(v.own.code)}</p>
      {/if}
      <div class="btns">
        {#if v.own.state === 'denied'}<button class="lg-pill sm pri" data-f onclick={askHistory}>{tr('Ask again')}</button>{/if}
        <button class="lg-pill sm quiet" data-f onclick={cancelHistory}>{tr('Cancel request')}</button>
      </div>
    {:else if v?.offer}
      <b>{tr('Get your history')}</b>
      <p>{tr('This PC is new, so nothing older is here yet. Your older messages are on your other device.')}</p>
      <p class="quiet">{tr('Reaches back up to 30 days, the last 100 messages per chat.')}</p>
      <div class="btns">
        <button class="lg-pill sm pri" data-f disabled={transfer.busy} onclick={askHistory}>{tr('Get history from your other device')}</button>
        <button class="lg-pill sm quiet" data-f onclick={historyRead}>{tr('Not now')}</button>
      </div>
    {:else}
      <button class="lg-pill sm quiet" data-f disabled={transfer.busy} onclick={askHistory}>{tr('Get history from your other device')}</button>
    {/if}
    {#if v?.question || v?.offer || v?.own}<p class="hints"><span><PadBtn k="a" /> {tr('Choose')}</span><span><PadBtn k="b" /> {tr('Close')}</span></p>{/if}
  </section>
{/if}

<style>
  .move { display: flex; flex-direction: column; gap: 10px; padding: 18px 20px; flex: none; }
  b { font-size: 1.15rem; }
  p { margin: 0; line-height: 1.45; }
  .quiet { opacity: 0.7; font-size: 0.95rem; }
  .code { font-size: 1.45rem; font-weight: 700; letter-spacing: 0.04em; font-variant-numeric: tabular-nums; }
  .btns { display: flex; flex-wrap: wrap; gap: 10px; }
  .btns button, .move > button { white-space: normal; text-align: center; }
  progress { width: 100%; }
  .hints { display: flex; gap: 18px; font-size: 0.9rem; opacity: 0.7; }
  .hints span { display: inline-flex; align-items: center; gap: 6px; }
</style>
