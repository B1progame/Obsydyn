<script lang="ts">
  // Connect a phone: its camera scans the code, it picks who is playing, and it becomes a controller.
  import { onMount } from 'svelte'
  import Icon from './Icon.svelte'
  import { app, closeOv, toast } from './state.svelte'
  import { backHandlers } from './nav'
  import { api, type PhoneInfo } from './api'
  import { phone, startPhone, phoneProfiles } from './phonepad.svelte'

  let info = $state<PhoneInfo | null>(null)
  let err = $state('')
  const win = navigator.userAgent.includes('Windows')

  onMount(() => { startPhone().then(i => (info = i)).catch(e => (err = String(e))) })
  // profiles added or renamed while the code is up reach the phones too
  $effect(() => { app.profiles.map(p => p.name + p.pin).join(); if (phone.started) api.phoneProfiles(phoneProfiles()).catch(() => {}) })
  $effect(() => { backHandlers.phone = () => closeOv('phone'); return () => { delete backHandlers.phone } })
  const kick = async (id: number, name: string) => { await api.phoneKick(id); toast(`${name}'s phone disconnected`) }
</script>

<div class="ph" data-ov>
  <div class="card">
    <div class="qrside">
      <div class="qr">{#if info}{@html info.qr}{:else}<span class="spin"></span>{/if}</div>
      {#if info}<div class="url">{info.url.replace(/\?k=.*/, '')}</div>{/if}
    </div>

    <div class="txt">
      <div class="eyebrow">Phone controller</div>
      <div class="title">Play with your phone</div>
      {#if err}
        <div class="warn">{err}</div>
      {:else}
        <ol class="steps">
          <li><b>1</b><span>Open the camera and point it at the code. Your phone needs the same Wi-Fi as this PC.</span></li>
          <li><b>2</b><span>Pick who is playing: your profile, or join as a guest.</span></li>
          <li><b>3</b><span>Turn the phone sideways for the full controller. Upright it is a remote with a keyboard.</span></li>
        </ol>
        {#if info && !info.pad}
          <div class="note">
            <Icon name="pad" size={24} />
            <span>{win ? 'Right now phones move through Obsydyn only. For games too, install ViGEmBus, a free driver that adds virtual Xbox controllers to Windows.' : 'On this system phones move through Obsydyn. Games need a real controller for now.'}</span>
            {#if win}<button class="btn sm" data-f onclick={() => api.openUrl('https://github.com/nefarius/ViGEmBus/releases/latest')}>Get ViGEmBus</button>{/if}
          </div>
        {/if}
      {/if}

      <div class="seats">
        {#each phone.seats as s (s.id)}
          <div class="seat"><span class="av" style:background={s.color}>{s.name.charAt(0).toUpperCase()}</span><span class="sn"><b>{s.name}</b><small>{s.device}{info?.pad ? ' · Xbox controller' : ' · menus'}</small></span>
            <button class="btn sm" data-f onclick={() => kick(s.id, s.name)}>Disconnect</button></div>
        {:else}
          <div class="none muted">No phone connected yet</div>
        {/each}
      </div>

      <div class="acts"><button class="btn primary" data-f data-default onclick={() => closeOv('phone')}>Done</button></div>
    </div>
  </div>
</div>

<style>
  .ph { position: absolute; inset: 0; z-index: 70; display: grid; place-items: center; background: radial-gradient(70% 60% at 50% 45%, rgba(12, 14, 28, 0.55), rgba(3, 4, 8, 0.86)); backdrop-filter: blur(26px); animation: fade 0.35s var(--ease); }
  .card { display: flex; gap: 64px; align-items: center; padding: 60px 70px; border-radius: 44px; background: linear-gradient(160deg, rgba(255, 255, 255, 0.09), rgba(255, 255, 255, 0.03)); border: 1px solid var(--line); box-shadow: 0 40px 120px rgba(0, 0, 0, 0.55); max-width: 1500px; }
  .qrside { display: flex; flex-direction: column; align-items: center; gap: 18px; }
  .qr { width: 400px; height: 400px; border-radius: 34px; background: #fff; padding: 22px; display: grid; place-items: center; box-shadow: 0 0 0 10px rgba(255, 255, 255, 0.06), 0 0 90px color-mix(in srgb, var(--ac) 35%, transparent); }
  .qr :global(svg) { width: 100%; height: 100%; display: block; }
  .url { font-size: 1rem; color: var(--dim); letter-spacing: 0.02em; }
  .txt { display: flex; flex-direction: column; gap: 22px; width: 720px; }
  .eyebrow { font-size: 1rem; font-weight: 700; letter-spacing: 0.12em; text-transform: uppercase; color: var(--dim); }
  .title { font-size: 3rem; font-weight: 800; letter-spacing: -0.02em; line-height: 1.05; margin-top: -10px; }
  .steps { list-style: none; padding: 0; display: flex; flex-direction: column; gap: 16px; }
  .steps li { display: flex; gap: 18px; align-items: flex-start; font-size: 1.25rem; line-height: 1.4; }
  .steps b { flex: none; width: 40px; height: 40px; border-radius: 50%; display: grid; place-items: center; background: rgba(255, 255, 255, 0.1); font-size: 1.125rem; }
  .note { display: flex; gap: 16px; align-items: center; padding: 18px 22px; border-radius: 24px; background: rgba(255, 255, 255, 0.05); border: 1px solid var(--line); font-size: 1.0625rem; color: var(--dim); }
  .note span { flex: 1; }
  .warn { font-size: 1.25rem; color: #ffb4a8; }
  .seats { display: flex; flex-direction: column; gap: 10px; }
  .seat { display: flex; align-items: center; gap: 16px; padding: 12px 14px 12px 12px; border-radius: 24px; background: rgba(255, 255, 255, 0.06); border: 1px solid var(--line); }
  .av { width: 48px; height: 48px; border-radius: 50%; display: grid; place-items: center; color: #0a0c14; font-weight: 800; font-size: 1.25rem; }
  .sn { flex: 1; display: flex; flex-direction: column; }
  .sn b { font-size: 1.25rem; }
  .sn small { color: var(--dim); font-size: 1rem; }
  .none { font-size: 1.0625rem; padding: 4px 2px; }
  .acts { display: flex; gap: 14px; margin-top: 6px; }
  .spin { width: 44px; height: 44px; border-radius: 50%; border: 4px solid rgba(10, 12, 20, 0.15); border-top-color: #0a0c14; animation: r 0.9s linear infinite; }
  @keyframes r { to { transform: rotate(1turn); } }
</style>
