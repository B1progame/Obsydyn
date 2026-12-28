<script lang="ts">
  // Sends the button overlay settings to the app side whenever they or the running game change.
  // Global keys: prompt_overlay (on/off), buttons (auto, xbox, playstation, nintendo).
  // Per game keys, by game id: prompt_overlay:ID ('' = follow the global switch, 'on', 'off'),
  // prompt_map:ID ('label' or 'position'), prompt_family:ID ('auto', 'xbox', 'nintendo'), buttons:ID (button style).
  import { app, gs, gbool } from './state.svelte'
  import { api } from './api'

  $effect(() => {
    const game = app.running[0]?.game
    const own = game ? gs('prompt_overlay:' + game, '') : ''
    const on = own === 'on' || (own !== 'off' && gbool('prompt_overlay', false))
    const style = (game && gs('buttons:' + game, '')) || gs('buttons', 'auto')
    api.promptOverlayConfig({
      active: on && !!game,
      forced: own === 'on',
      target: style === 'default' ? 'auto' : style,
      mode: game ? gs('prompt_map:' + game, 'label') : 'label',
      family: game ? gs('prompt_family:' + game, 'auto') : 'auto',
    }).catch(() => {})
  })
</script>
