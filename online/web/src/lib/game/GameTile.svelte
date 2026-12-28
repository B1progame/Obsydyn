<!-- The cover from my own PC where there is one, else the initials on a tone of the name. Nothing is ever
     fetched from a store or anybody else. -->
<script lang="ts">
  import GamePic from "../pics/GamePic.svelte";

  let { name, id = "", sent = "" }: { name: string; id?: string; sent?: string } = $props();
  const letters = $derived(name.split(/[^\p{L}\p{N}]+/u).filter(Boolean).slice(0, 2).map((w) => [...w][0]!.toUpperCase()).join("") || "?");
  const hue = $derived([...name].reduce((a, c) => (a * 31 + c.codePointAt(0)!) % 360, 7));
</script>

<span class="tile" aria-hidden="true">
  <GamePic {name} {id} {sent}><span class="art" style:--h={hue}>{letters}</span></GamePic>
</span>

<style>
  /* the shape of a cover, also without one */
  .tile { display: block; width: 46px; height: 62px; flex: none; border-radius: 10px; }
  .art { display: grid; place-items: center; border-radius: inherit; font-size: 18px; font-weight: 700; letter-spacing: 0.02em; color: #fff;
    background: linear-gradient(150deg, hsl(var(--h) 55% 46%), hsl(calc(var(--h) + 50) 60% 22%)); box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.18); }
</style>
