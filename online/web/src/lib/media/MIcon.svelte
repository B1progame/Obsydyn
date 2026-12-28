<!-- Drawn icons of the media parts; same line style as Icon.svelte, into which they can move later. -->
<script lang="ts">
  let { name }: { name: string } = $props();
  const P: Record<string, string> = {
    plus: "M12 5v14M5 12h14",
    camera: "M4 8h3.2l1.6-2.5h6.4L16.8 8H20v11H4ZM12 16.5a3.3 3.3 0 1 0 0-6.6 3.3 3.3 0 0 0 0 6.6Z",
    photos: "M4 6.5h13v11H4ZM7.5 4h12.5v10.5M4 15l4-4 3 3 2.5-2.5L17 15",
    gif: "M3.5 6.5h17v11h-17ZM9.8 10.2H8a1 1 0 0 0-1 1v1.6a1 1 0 0 0 1 1h1.5v-1.6M12 10.2v3.6M14.5 13.8v-3.6h2.7M14.5 12h2",
    copy: "M8.5 8.5h10v11h-10ZM5.5 15.5v-11h10",
    trash: "M5 7h14M9.5 7V4.5h5V7M7 7l1 12.5h8L17 7M10.3 10.5v5.5M13.7 10.5v5.5",
    eye: "M3 12c2.3-4 5.3-6 9-6s6.700 2 9 6c-2.3 4-5.3 6-9 6s-6.700-2-9-6ZM12 14.500a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z",
    broom: "M14 4l-3 8M7.5 12h8l1.500 7.500H6Z M9.500 19.5v-3M13 19.500v-3",
    x: "M6.5 6.5l11 11M17.5 6.5l-11 11",
    pause: "M9 6v12M15 6v12",
    play: "M8 5.500 18.500 12 8 18.500Z",
    down: "M12 4.500v11M7 11l5 5 5-5M5.500 19.500h13",
    share: "M12 15V4.500M8 8l4-3.500L16 8M7 11.500H5.500v8h13v-8H17",
    back: "M14.500 5.500 8 12l6.500 6.500",
    next: "M9.500 5.500 16 12l-6.500 6.500",
    replay: "M5 12a7 7 0 1 0 2.2-5.1M5 4.500v4h4",
    flip: "M4 12a8 8 0 0 1 13.700-5.600L20 8.700M20 4v4.700h-4.700M20 12a8 8 0 0 1-13.700 5.600L4 15.300M4 20v-4.700h4.700",
    heart: "M12 19.500s-7.5-4.300-7.5-9.600A4 4 0 0 1 12 7.500a4 4 0 0 1 7.500 2.4c0 5.3-7.5 9.600-7.500 9.600Z",
    up: "M7 11v8.500H4.500V11ZM7 11l4-7c1.500 0 2.5 1 2.500 2.500L13 10h5.500a1.5 1.5 0 0 1 1.500 1.8l-1.400 6.500a1.500 1.500 0 0 1-1.500 1.200H7",
    laugh: "M12 20.500a8.500 8.500 0 1 0 0-17 8.500 8.500 0 0 0 0 17ZM7.500 13.500c1 2.3 2.6 3.5 4.500 3.500s3.5-1.200 4.500-3.500ZM8 9.500l2 .8-2 .8M16 9.500l-2 .8 2 .8",
    thumbdown: "M7 13V4.5H4.500V13ZM7 13l4 7c1.500 0 2.500-1 2.500-2.500L13 14h5.500a1.500 1.500 0 0 0 1.500-1.800l-1.400-6.500a1.500 1.500 0 0 0-1.500-1.200H7",
    exclaim: "M12 5v9.500M12 18.400v.100",
    spark: "M12 4l1.8 6.2L20 12l-6.200 1.8L12 20l-1.8-6.2L4 12l6.200-1.8Z",
    ask: "M9 9.500a3 3 0 1 1 4.200 2.750c-.8.4-1.2 1-1.2 2v.75M12 18v.100",
    check: "M5 12.500l4.500 4.500L19 7.500",
  };
</script>

<svg class="mic" viewBox="0 0 24 24" aria-hidden="true"><path d={P[name] ?? ""} /></svg>

<style>
  .mic { width: 20px; height: 20px; flex: none; fill: none; stroke: currentColor; stroke-width: 1.6; stroke-linecap: round; stroke-linejoin: round; }
</style>
