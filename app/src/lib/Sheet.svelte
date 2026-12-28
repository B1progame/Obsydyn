<script lang="ts">
  import HintText from './HintText.svelte'
  // A full-screen card for one important moment (an update, a lost controller, a crash): a lit
  // header with the mark or an icon, the message, then the choices. Used by every such card so
  // they look like one family.
  import type { Snippet } from 'svelte'
  let { tone = 'accent', eyebrow = '', title, sub = '', mark, children, actions, foot = '', z = 80 }: {
    tone?: 'accent' | 'warn'; eyebrow?: string; title: string; sub?: string
    mark: Snippet; children?: Snippet; actions: Snippet; foot?: string; z?: number
  } = $props()
</script>

<div class="sh lg-scrim" style:z-index={z}>
  <div class="card lg" data-ov class:warn={tone === 'warn'}>
    <header>
      <i class="aura"></i>
      <div class="mark lg-orb">{@render mark()}</div>
      <div class="head">
        {#if eyebrow}<div class="eyebrow">{eyebrow}</div>{/if}
        <div class="title">{title}</div>
        {#if sub}<div class="sub"><HintText text={sub} /></div>{/if}
      </div>
    </header>
    {#if children}<div class="body">{@render children()}</div>{/if}
    <div class="acts">{@render actions()}</div>
    {#if foot}<div class="foot">{foot}</div>{/if}
  </div>
</div>

<style>
  /* the scrim is a plain gradient (no blur, filter or opacity) so the .lg card can blur what is behind it */
  .sh { position: absolute; inset: 0; animation: none; }
  .card { --tone: var(--ac); width: 880px; overflow: hidden; }
  .card.warn { --tone: var(--lg-bad, #ff7a7a); }
  header { position: relative; display: flex; align-items: center; gap: 30px; padding: 46px 52px 38px; border-bottom: 1px solid rgba(255, 255, 255, 0.09); }
  /* the light behind the header, in the accent colour */
  .aura { position: absolute; inset: -40% -10% 0 -10%; pointer-events: none;
    background: radial-gradient(45% 80% at 14% 70%, color-mix(in srgb, var(--tone) 42%, transparent), transparent 70%),
                radial-gradient(40% 70% at 85% 20%, color-mix(in srgb, var(--tone) 18%, transparent), transparent 70%);
    opacity: 0.8; }
  .mark { --s: 112px; position: relative; border-radius: 34px; box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.4), 0 18px 40px rgba(0, 0, 0, 0.35), 0 0 60px color-mix(in srgb, var(--tone) 35%, transparent); color: #fff; }
  .head { position: relative; min-width: 0; }
  .eyebrow { font-size: 0.875rem; font-weight: 750; letter-spacing: 0.16em; text-transform: uppercase; color: color-mix(in srgb, var(--tone) 70%, #fff); }
  .title { font-size: 2.5rem; font-weight: 760; line-height: 1.1; margin-top: 8px; letter-spacing: -0.01em; }
  .sub { font-size: 1.1875rem; color: var(--dim); margin-top: 8px; line-height: 1.4; }
  .body { padding: 30px 52px 0; }
  .acts { display: flex; flex-wrap: wrap; gap: 14px; padding: 34px 52px 0; }
  .acts :global(.lg-pill) { flex: 1; justify-content: center; height: 68px; font-size: 1.1875rem; padding: 0 20px; }
  .acts :global(.lg-pill.quiet) { flex: 0 0 auto; padding: 0 36px; }
  .acts :global(.lg-pill.pri) { flex: 1.6; }
  .foot { padding: 20px 52px 0; color: var(--faint); font-size: 1rem; line-height: 1.45; }
  .card > :last-child { margin-bottom: 40px; }
</style>
