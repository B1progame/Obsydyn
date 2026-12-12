<script lang="ts">
  // A full-screen card for one important moment (an update, a lost controller, a crash): a lit
  // header with the mark or an icon, the message, then the choices. Used by every such card so
  // they look like one family.
  import type { Snippet } from 'svelte'
  let { tone = 'accent', eyebrow = '', title, sub = '', mark, children, actions, foot = '', z = 80 }: {
    tone?: 'accent' | 'warn'; eyebrow?: string; title: string; sub?: string
    mark: Snippet; children?: Snippet; actions: Snippet; foot?: string; z?: number
  } = $props()
</script>

<div class="sh" data-ov style:z-index={z}>
  <div class="card" class:warn={tone === 'warn'}>
    <header>
      <i class="aura"></i>
      <div class="mark">{@render mark()}</div>
      <div class="head">
        {#if eyebrow}<div class="eyebrow">{eyebrow}</div>{/if}
        <div class="title">{title}</div>
        {#if sub}<div class="sub">{sub}</div>{/if}
      </div>
    </header>
    {#if children}<div class="body">{@render children()}</div>{/if}
    <div class="acts">{@render actions()}</div>
    {#if foot}<div class="foot">{foot}</div>{/if}
  </div>
</div>

<style>
  .sh { position: absolute; inset: 0; display: grid; place-items: center; background: radial-gradient(70% 60% at 50% 45%, rgba(12, 14, 28, 0.55), rgba(3, 4, 8, 0.82)); backdrop-filter: blur(26px) saturate(1.1); animation: fade 0.35s var(--ease); }
  @keyframes fade { from { opacity: 0; } }
  .card {
    --tone: var(--ac);
    position: relative; width: 880px; border-radius: 44px; overflow: hidden;
    background: linear-gradient(180deg, rgba(22, 25, 44, 0.92), rgba(12, 14, 26, 0.95));
    border: 1px solid rgba(255, 255, 255, 0.12);
    box-shadow: 0 60px 140px rgba(0, 0, 0, 0.6), inset 0 1px 0 rgba(255, 255, 255, 0.08);
    animation: rise 0.55s var(--ease);
  }
  .card.warn { --tone: #ff7a7a; }
  @keyframes rise { from { transform: translateY(28px) scale(0.98); opacity: 0.4; } }
  header { position: relative; display: flex; align-items: center; gap: 30px; padding: 46px 52px 38px; border-bottom: 1px solid rgba(255, 255, 255, 0.07); }
  /* the light behind the header, in the accent colour */
  .aura { position: absolute; inset: -40% -10% 0 -10%; pointer-events: none;
    background: radial-gradient(45% 80% at 14% 70%, color-mix(in srgb, var(--tone) 42%, transparent), transparent 70%),
                radial-gradient(40% 70% at 85% 20%, color-mix(in srgb, var(--tone) 18%, transparent), transparent 70%);
    opacity: 0.8; }
  .mark { position: relative; width: 112px; height: 112px; flex: none; display: grid; place-items: center; border-radius: 34px;
    background: linear-gradient(150deg, rgba(255, 255, 255, 0.16), rgba(255, 255, 255, 0.04));
    border: 1px solid rgba(255, 255, 255, 0.16); box-shadow: 0 18px 40px rgba(0, 0, 0, 0.35), 0 0 60px color-mix(in srgb, var(--tone) 35%, transparent); color: #fff; }
  .head { position: relative; min-width: 0; }
  .eyebrow { font-size: 0.875rem; font-weight: 750; letter-spacing: 0.16em; text-transform: uppercase; color: color-mix(in srgb, var(--tone) 70%, #fff); }
  .title { font-size: 2.5rem; font-weight: 760; line-height: 1.1; margin-top: 8px; letter-spacing: -0.01em; }
  .sub { font-size: 1.1875rem; color: var(--dim); margin-top: 8px; line-height: 1.4; }
  .body { padding: 30px 52px 0; }
  .acts { display: flex; gap: 14px; padding: 34px 52px 0; }
  .acts :global(.btn) { flex: 1; justify-content: center; height: 68px; font-size: 1.1875rem; }
  .foot { padding: 20px 52px 0; color: var(--faint); font-size: 1rem; line-height: 1.45; }
  .card > :last-child { margin-bottom: 40px; }
</style>
