<script lang="ts">
  // drawn line icons of the chat: the six reactions and the ways to add something
  let { name, size = 22 }: { name: string; size?: number } = $props()
  const paths: Record<string, string> = {
    heart: 'M12 20s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7a4.3 4.3 0 0 1 7.5 2.8C19.500 15.400 12 20 12 20Z',
    up: 'M7 11v9H4v-9h3Zm0 0 4-7c1.5 0 2.3 1 2 2.6L12.4 10H18a2 2 0 0 1 2 2.4l-1.3 6A2 2 0 0 1 16.7 20H7',
    thumbdown: 'M7 13V4H4v9h3Zm0 0 4 7c1.5 0 2.3-1 2-2.6L12.4 14H18a2 2 0 0 0 2-2.4l-1.3-6A2 2 0 0 0 16.7 4H7',
    laugh: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM7.5 13h9c-.4 2.6-2.2 4-4.5 4s-4.1-1.4-4.5-4ZM8 9.6l2-.8M16 9.6l-2-.8',
    exclaim: 'M9 4v10M9 19v.5M15 4v10M15 19v.5',
    ask: 'M8.5 8.5a3.5 3.5 0 1 1 5 3.2c-1 .5-1.5 1.2-1.5 2.3v.5M12 19v.5',
    sticker: 'M12 3a9 9 0 1 0 9 9l-9-9Zm0 0v5a4 4 0 0 0 4 4h5M8.5 13.5c1 1.4 2.2 2 3.5 2',
    photo: 'M4 6h16v12H4V6Zm0 9 4.5-4 4 3.5 3-2.5L20 15.500M15.5 9.2v.1',
    play: 'M8 5l11 7-11 7V5Z',
    fx: 'M12 4l1.6 4.4L18 10l-4.4 1.6L12 16l-1.6-4.4L6 10l4.4-1.6L12 4ZM18 16l.8 2.2L21 19l-2.2.8L18 22l-.8-2.2L15 19l2.2-.8L18 16Z',
  }
</script>

<svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d={paths[name] ?? ''} /></svg>
