<!-- Opened by holding the send button or with "Aa": text effects for the selection (or everything), a bubble
     effect, a screen effect, with a live preview. Send from here, or close and keep the text effects. -->
<script lang="ts">
  import Sheet from "../Sheet.svelte";
  import { calm } from "../ui.svelte";
  import { mt } from "../media/medialang";
  import EffectText from "./EffectText.svelte";
  import BubbleEffect from "./BubbleEffect.svelte";
  import ScreenEffect from "./ScreenEffect.svelte";
  import { BUBBLE, SCREEN, STYLE, TEXT, toggle, type BubbleFx, type Fx, type Range, type ScreenFx, type TextFx } from "./model";

  let { text, selection = [0, 0], fx = {}, onchange, onsend, onclose }: {
    text: string; selection?: [number, number]; fx?: Fx;
    onchange: (fx: Fx) => void; onsend: (fx: Fx) => void; onclose: () => void;
  } = $props();

  let tab = $state<"text" | "bubble" | "screen">("text");
  // svelte-ignore state_referenced_locally
  let ranges = $state<Range[]>(fx.r ?? []);
  // svelte-ignore state_referenced_locally
  let bubble = $state<BubbleFx | undefined>(fx.b);
  // svelte-ignore state_referenced_locally
  let screen = $state<ScreenFx | undefined>(fx.s);
  let round = $state(0);
  let playing = $state(false);
  const still = calm();
  const span = $derived<[number, number]>(selection[1] > selection[0] ? selection : [0, text.length]);
  const on = (f: TextFx) => ranges.some(([a, b, g]) => g === f && a <= span[0] && b >= span[1]);
  const result = $derived<Fx>({ ...(ranges.length ? { r: $state.snapshot(ranges) as Range[] } : {}), ...(bubble ? { b: bubble } : {}), ...(screen ? { s: screen } : {}) });
  const changed = () => { round++; onchange(result); };
  const pick = (f: TextFx) => { ranges = toggle(ranges, span[0], span[1], f); changed(); };
</script>

<Sheet title={mt("fx.title")} {onclose}>
  <div class="preview">
    {#key round}
      {#if bubble}
        <BubbleEffect fx={bubble} mine fresh={!still}><p class="bubble mine"><EffectText {text} {ranges} /></p></BubbleEffect>
      {:else}<p class="bubble mine"><EffectText {text} {ranges} /></p>{/if}
    {/key}
  </div>
  <div class="fxtabs" role="group">
    {#each ["text", "bubble", "screen"] as const as x (x)}<button type="button" aria-pressed={tab === x} onclick={() => (tab = x)}>{mt("fx." + x)}</button>{/each}
  </div>
  {#if tab === "text"}
    <div class="grid styles">
      {#each STYLE as f (f)}<button type="button" class="opt {f}" aria-pressed={on(f)} aria-label={mt("fx." + f)} title={mt("fx." + f)} onclick={() => pick(f)}>Aa</button>{/each}
    </div>
    <div class="grid">
      {#each TEXT as f (f)}<button type="button" class="opt" aria-pressed={on(f)} onclick={() => pick(f)}>{mt("fx." + f)}</button>{/each}
    </div>
    <p class="hint">{mt("fx.hint")}</p>
  {:else if tab === "bubble"}
    <div class="grid">
      <button type="button" class="opt" aria-pressed={!bubble} onclick={() => { bubble = undefined; changed(); }}>{mt("fx.none")}</button>
      {#each BUBBLE as f (f)}<button type="button" class="opt" aria-pressed={bubble === f} onclick={() => { bubble = f; changed(); }}>{mt("fx." + f)}</button>{/each}
    </div>
  {:else}
    <div class="grid">
      <button type="button" class="opt" aria-pressed={!screen} onclick={() => { screen = undefined; playing = false; changed(); }}>{mt("fx.none")}</button>
      {#each SCREEN as f (f)}<button type="button" class="opt" aria-pressed={screen === f} onclick={() => { screen = f; playing = !still; round++; onchange(result); }}>{mt("fx." + f)}</button>{/each}
    </div>
  {/if}
  {#if playing && screen}{#key round}<ScreenEffect fx={screen} {text} ondone={() => (playing = false)} />{/key}{/if}
  <button type="button" class="btn primary big" disabled={!text.trim()} onclick={() => onsend(result)}>{mt("att.send")}</button>
</Sheet>

<style>
  .preview { display: flex; justify-content: flex-end; align-items: center; min-height: 92px; max-height: 30vh; overflow: auto; padding: 12px 8px; border-radius: 18px; background: var(--well); }
  .preview .bubble { max-width: 100%; margin: 0; padding: 9px 14px; border-radius: 20px; background: var(--accent); color: var(--accent-ink); white-space: pre-wrap; overflow-wrap: anywhere; }
  .fxtabs { display: flex; gap: 4px; padding: 3px; border-radius: var(--r-full); background: var(--well); }
  .fxtabs button { flex: 1; min-width: 0; min-height: 44px; border-radius: var(--r-full); color: var(--muted); }
  .fxtabs button[aria-pressed="true"] { background: var(--well-2); color: var(--ink); }
  .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(104px, 1fr)); gap: 6px; }
  .grid.styles { grid-template-columns: repeat(4, minmax(0, 1fr)); }
  .opt { min-width: 0; min-height: 44px; padding: 6px 8px; border-radius: 12px; border: 1px solid var(--line); background: var(--well); font-size: 0.9rem; overflow-wrap: anywhere; }
  .opt[aria-pressed="true"] { border-color: var(--accent); background: var(--accent-soft); }
  .opt.b { font-weight: 760; } .opt.i { font-style: italic; } .opt.u { text-decoration: underline; } .opt.s { text-decoration: line-through; }
</style>
