<script lang="ts">
  // The picture while this device and a PC find each other: two panes of glass, a line of light between them.
  // It only draws the state it is given. Loaded when first needed (see MyPc and Link).
  import { onMount } from "svelte";
  import Gem from "../Gem.svelte";
  import { t } from "../i18n.svelte";
  import { TEXT, FULL_MS, SHORT_MS, seen, type LinkState } from "./state";

  let { phase, other = "pc", ms = FULL_MS, over = false, onclose, onretry }: {
    phase: LinkState; other?: "pc" | "phone"; ms?: number;
    /** lies over the real screen on My PC: the picture of the PC moves into it and the rest goes away */
    over?: boolean;
    onclose?: () => void; onretry?: () => void;
  } = $props();

  let hidden = $state.raw(false);
  onMount(() => {
    const look = () => (hidden = document.hidden);
    look();
    document.addEventListener("visibilitychange", look);
    return () => document.removeEventListener("visibilitychange", look);
  });
  $effect(() => {
    if (!over || phase !== "joined") return;
    const timer = setTimeout(() => { seen(); onclose?.(); }, ms);
    return () => clearTimeout(timer);
  });
</script>

<div class="pcl pcl-s-{phase}" class:pcl-over={over} class:pcl-short={ms <= SHORT_MS} class:pcl-phone={other === "phone"} class:pcl-paused={hidden} data-state={phase} style="--ms:{ms}ms">
  <div class="pcl-bg" aria-hidden="true"></div>
  <div class="pcl-here" aria-hidden="true"><i></i></div>
  <div class="pcl-line" aria-hidden="true"><i class="pcl-rail"></i><i class="pcl-half pcl-l"></i><i class="pcl-half pcl-r"></i><span class="pcl-run"><i class="pcl-beam"></i></span></div>
  <div class="pcl-gem" aria-hidden="true"><i class="pcl-ring"></i><span><Gem size="100%" /></span></div>
  <div class="pcl-there" aria-hidden="true"><div class="pcl-screen"><i></i></div><span class="pcl-neck"></span><span class="pcl-foot"></span></div>
  <div class="pcl-words">
    <p role="status">{t(TEXT[phase])}</p>
    {#if onretry && (phase === "error" || phase === "timeout")}<button type="button" class="btn small" onclick={onretry}>{t("common.retry")}</button>{/if}
  </div>
  {#if over && onclose}<button type="button" class="pcl-tap" aria-label={t("common.close")} onclick={() => { if (phase === "joined") seen(); onclose(); }}></button>{/if}
</div>

<style>
  /* the box has the shape of the monitor on My PC: a 16:9 screen with its frame and stand */
  .pcl { position: relative; width: 100%; container-type: inline-size; }
  .pcl::before { content: ""; display: block; padding-top: calc(56.25% + 37px); }
  .pcl.pcl-over { position: absolute; inset: 0; z-index: 3; }
  .pcl.pcl-over::before { display: none; }
  .pcl-bg { position: absolute; inset: -8px; border-radius: 28px; background: var(--pane), var(--bg); box-shadow: var(--shine), inset 0 0 0 1px var(--line); }

  .pcl-here, .pcl-there { position: absolute; }
  /* this device */
  .pcl-here { left: 6cqw; top: 5cqw; width: 16cqw; height: 32cqw; border-radius: 4cqw; }
  .pcl-here, .pcl-screen { background: linear-gradient(158deg, rgba(255, 255, 255, 0.14), rgba(255, 255, 255, 0.03) 42%, rgba(138, 164, 255, 0.07)); border: 1px solid rgba(255, 255, 255, 0.3); box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.35), inset 0 0 24px rgba(160, 180, 255, 0.07), 0 18px 36px -18px #000; }
  .pcl-here i { position: absolute; left: 50%; top: 5%; width: 36%; height: 3px; border-radius: 9px; translate: -50% 0; background: rgba(255, 255, 255, 0.35); }

  /* the other one: laid out exactly like the real monitor, and shown smaller until it moves there */
  .pcl-there { left: 0; top: 0; width: 100cqw; transform-origin: 0 0; transform: translate(40cqw, 5cqw) scale(0.56); display: flex; flex-direction: column; align-items: center; }
  .pcl-screen { position: relative; width: 100%; height: calc(56.25cqw + 7px); border-width: 2px; border-radius: 20px; }
  .pcl-screen i { position: absolute; inset: 8px; border-radius: 13px; background: radial-gradient(75% 95% at 0% 50%, color-mix(in srgb, var(--accent) 55%, transparent), transparent 75%); opacity: 0; transition: opacity 0.4s; }
  .pcl-neck { width: 16%; max-width: 74px; height: 22px; background: linear-gradient(180deg, rgba(255, 255, 255, 0.05), rgba(255, 255, 255, 0.18)); clip-path: polygon(12% 0, 88% 0, 100% 100%, 0 100%); }
  .pcl-foot { width: 36%; max-width: 180px; height: 8px; border-radius: 999px; background: rgba(255, 255, 255, 0.26); }
  .pcl-phone .pcl-there { left: 62cqw; top: 5cqw; width: 16cqw; height: 32cqw; transform: none; }
  .pcl-phone .pcl-screen { height: 100%; border-width: 1px; border-radius: 4cqw; }
  .pcl-phone .pcl-screen i { inset: 4px; border-radius: 3cqw; }
  .pcl-phone .pcl-neck, .pcl-phone .pcl-foot { display: none; }

  /* the light between them */
  .pcl-line { position: absolute; left: 22cqw; width: 18cqw; top: calc(21cqw - 8px); height: 16px; }
  .pcl-phone .pcl-line { width: 40cqw; }
  .pcl-rail, .pcl-half { position: absolute; top: 7px; height: 2px; border-radius: 2px; }
  .pcl-rail { left: 0; right: 0; background: rgba(255, 255, 255, 0.1); }
  .pcl-half { width: 50.5%; transform: scaleX(0); background: var(--accent); box-shadow: 0 0 10px var(--accent); }
  .pcl-half.pcl-l { left: 0; transform-origin: left; background: linear-gradient(90deg, var(--accent), #fff); }
  .pcl-half.pcl-r { right: 0; transform-origin: right; background: linear-gradient(270deg, var(--accent), #fff); }
  /* the runner is as wide as the line, so that moving it by a part of itself moves along the line */
  .pcl-run { position: absolute; inset: 0; opacity: 0; }
  .pcl-beam { position: absolute; left: 0; top: 6px; width: 42%; height: 4px; border-radius: 4px; background: linear-gradient(90deg, transparent, var(--accent) 30%, #fff 55%, var(--accent) 80%, transparent); box-shadow: 0 0 12px color-mix(in srgb, var(--accent) 70%, transparent); }
  .pcl-phone .pcl-beam { width: 28%; }

  .pcl-gem { position: absolute; left: 25.5cqw; top: calc(21cqw - 5.5cqw); width: 11cqw; height: 11cqw; opacity: 0; transform: scale(0.6); }
  .pcl-phone .pcl-gem { left: 36.5cqw; }
  .pcl-gem span { position: relative; display: block; filter: drop-shadow(0 0 10px color-mix(in srgb, var(--accent) 60%, transparent)); }
  .pcl-ring { position: absolute; inset: -18%; border-radius: 50%; border: 1.5px solid var(--accent); opacity: 0; }

  .pcl-words { position: absolute; left: 4cqw; right: 4cqw; top: calc(38cqw + 25px); bottom: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; text-align: center; }
  .pcl-words p { margin: 0; color: var(--muted); font-size: clamp(0.82rem, 3.9cqw, 0.98rem); line-height: 1.35; text-wrap: balance; }
  .pcl-words .btn { position: relative; z-index: 2; }
  /* inside a panel (the link page) the pane is already there */
  :global(.panel) .pcl:not(.pcl-over) .pcl-bg { display: none; }
  .pcl-tap { position: absolute; inset: 0; z-index: 1; width: 100%; border-radius: 28px; cursor: pointer; }

  /* searching: the light goes over and back */
  .pcl-s-searching .pcl-run, .pcl-s-waiting .pcl-run { opacity: 1; animation: seek 1.5s cubic-bezier(0.45, 0, 0.55, 1) infinite alternate; }
  .pcl-s-waiting .pcl-run { animation-duration: 2.2s; }
  .pcl-s-waiting .pcl-screen i { opacity: 0.35; }
  /* found, waiting for the yes: the light rests at the other side and breathes */
  .pcl-s-asking .pcl-run { opacity: 1; transform: translateX(65%); }
  .pcl-phone.pcl-s-asking .pcl-run { transform: translateX(75%); }
  .pcl-s-asking .pcl-beam, .pcl-s-asking .pcl-screen i { animation: breathe 1.8s ease-in-out infinite alternate; }
  .pcl-s-asking .pcl-screen i { opacity: 1; }

  /* made: the line closes, the gem locks in with one soft pulse */
  .pcl-s-joined .pcl-half { transform: none; animation: close calc(var(--ms) * 0.28) var(--ease) backwards; }
  .pcl-s-joined .pcl-gem { opacity: 1; transform: none; animation: lock calc(var(--ms) * 0.3) var(--spring-soft) calc(var(--ms) * 0.18) backwards; }
  .pcl-s-joined .pcl-ring { animation: pulse calc(var(--ms) * 0.45) ease-out calc(var(--ms) * 0.3) backwards; }
  .pcl-s-joined .pcl-screen i { opacity: 1; background: radial-gradient(90% 110% at 50% 105%, color-mix(in srgb, var(--accent) 48%, transparent), transparent 72%); }
  .pcl-short.pcl-s-joined .pcl-half, .pcl-short.pcl-s-joined .pcl-gem, .pcl-short.pcl-s-joined .pcl-ring { animation: none; }
  /* … and on My PC the glass moves into the real screen */
  .pcl-over.pcl-s-joined { pointer-events: auto; }
  .pcl-over.pcl-s-joined .pcl-there { animation: fly calc(var(--ms) * 0.34) cubic-bezier(0.6, 0, 0.2, 1) calc(var(--ms) * 0.52) forwards, gone calc(var(--ms) * 0.16) linear calc(var(--ms) * 0.84) forwards; }
  .pcl-over.pcl-s-joined .pcl-here, .pcl-over.pcl-s-joined .pcl-line, .pcl-over.pcl-s-joined .pcl-gem, .pcl-over.pcl-s-joined .pcl-words { animation-name: gone; animation-duration: calc(var(--ms) * 0.18); animation-timing-function: linear; animation-delay: calc(var(--ms) * 0.52); animation-fill-mode: forwards; }
  .pcl-over.pcl-s-joined .pcl-gem { animation: lock calc(var(--ms) * 0.3) var(--spring-soft) calc(var(--ms) * 0.18) backwards, gone calc(var(--ms) * 0.18) linear calc(var(--ms) * 0.52) forwards; }
  .pcl-over.pcl-s-joined .pcl-words { animation: gone calc(var(--ms) * 0.14) linear calc(var(--ms) * 0.45) forwards; }
  .pcl-over.pcl-s-joined .pcl-bg { animation: gone calc(var(--ms) * 0.34) linear calc(var(--ms) * 0.62) forwards; }
  .pcl-over.pcl-short.pcl-s-joined .pcl-there { animation: fly calc(var(--ms) * 0.7) cubic-bezier(0.6, 0, 0.2, 1) forwards, gone calc(var(--ms) * 0.3) linear calc(var(--ms) * 0.7) forwards; }
  .pcl-over.pcl-short.pcl-s-joined .pcl-here, .pcl-over.pcl-short.pcl-s-joined .pcl-line, .pcl-over.pcl-short.pcl-s-joined .pcl-gem, .pcl-over.pcl-short.pcl-s-joined .pcl-words { animation: gone calc(var(--ms) * 0.4) linear forwards; }
  .pcl-over.pcl-short.pcl-s-joined .pcl-words { animation: gone calc(var(--ms) * 0.2) linear forwards; }
  .pcl-over.pcl-short.pcl-s-joined .pcl-bg { animation: gone calc(var(--ms) * 0.6) linear calc(var(--ms) * 0.4) forwards; }
  .pcl-over.pcl-phone.pcl-s-joined .pcl-there { animation: gone var(--ms) linear forwards; }

  /* not there: two ends that do not meet, everything quiet */
  .pcl-s-off .pcl-half, .pcl-s-timeout .pcl-half, .pcl-s-error .pcl-half { transform: scaleX(0.56); opacity: 0.32; box-shadow: none; }
  .pcl-s-off .pcl-there, .pcl-s-timeout .pcl-there, .pcl-s-error .pcl-there, .pcl-s-refused .pcl-there { opacity: 0.38; }
  .pcl-s-off .pcl-gem, .pcl-s-timeout .pcl-gem, .pcl-s-error .pcl-gem, .pcl-s-refused .pcl-gem { opacity: 0.34; transform: scale(0.82); }
  .pcl-s-off .pcl-gem span, .pcl-s-timeout .pcl-gem span, .pcl-s-error .pcl-gem span, .pcl-s-refused .pcl-gem span { filter: grayscale(1); }
  /* said no: the light goes back */
  .pcl-s-refused .pcl-run { animation: back 0.7s var(--ease) both; }

  .pcl-paused, .pcl-paused * { animation-play-state: paused !important; }

  @keyframes seek { from { transform: translateX(-4%); } to { transform: translateX(62%); } }
  .pcl-phone .pcl-run { --end: 76%; }
  .pcl-phone.pcl-s-searching .pcl-run, .pcl-phone.pcl-s-waiting .pcl-run { animation-name: seek-far; }
  @keyframes seek-far { from { transform: translateX(-3%); } to { transform: translateX(75%); } }
  @keyframes breathe { from { opacity: 0.35; } }
  @keyframes close { from { transform: scaleX(0); } }
  @keyframes lock { from { opacity: 0; transform: scale(0.45); } }
  @keyframes pulse { from { opacity: 0.9; transform: scale(0.8); } to { opacity: 0; transform: scale(1.9); } }
  @keyframes fly { to { transform: none; } }
  @keyframes gone { to { opacity: 0; } }
  @keyframes back { from { opacity: 1; transform: translateX(65%); } to { opacity: 0; transform: translateX(-4%); } }

  /* less motion: the states stand still and give way to each other softly */
  @media (prefers-reduced-motion: reduce) {
    .pcl * { animation: none !important; }
    .pcl-s-searching .pcl-run, .pcl-s-waiting .pcl-run { transform: translateX(29%); }
    .pcl-over.pcl-s-joined { animation: gone calc(var(--ms) * 0.45) linear calc(var(--ms) * 0.55) forwards; }
  }
</style>
