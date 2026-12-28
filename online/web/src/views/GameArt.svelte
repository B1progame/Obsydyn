<script lang="ts">
  // The drawn picture of each game, for the arcade and the games page.
  let { g }: { g: "flow" | "orbit" | "pendel" } = $props();
</script>

            {#if g === "orbit"}
              <svg viewBox="0 0 160 100">
                <defs>
                  <radialGradient id="ar-p" cx="0.32" cy="0.28" r="0.85"><stop offset="0" stop-color="#cdd8ff" /><stop offset="0.3" stop-color="#4a5fe0" /><stop offset="0.8" stop-color="#0d1348" /><stop offset="1" stop-color="#8fa6ff" /></radialGradient>
                  <radialGradient id="ar-q" cx="0.32" cy="0.28" r="0.85"><stop offset="0" stop-color="#ffd9ee" /><stop offset="0.35" stop-color="#a8388a" /><stop offset="1" stop-color="#2a0a2e" /></radialGradient>
                  <linearGradient id="ar-t" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="#8f6bff" stop-opacity="0" /><stop offset="1" stop-color="#eef2ff" /></linearGradient>
                </defs>
                <circle cx="52" cy="60" r="25" fill="url(#ar-p)" />
                <circle cx="52" cy="60" r="35" fill="none" stroke="#8fa6ff" stroke-opacity="0.4" stroke-dasharray="2 5" />
                <circle cx="132" cy="30" r="13" fill="url(#ar-q)" />
                <path d="M20 74C8 46 30 22 58 25c22 2 36 4 50-1" fill="none" stroke="url(#ar-t)" stroke-width="2.6" stroke-linecap="round" />
                <path d="M103 20l4-5h8l4 5-8 10z" fill="#b4c6ff" /><path d="M103 20h16l-8 10z" fill="#6f8dff" />
              </svg>
            {:else if g === "pendel"}
  <svg viewBox="0 0 160 100">
    <defs>
      <radialGradient id="ar-s"><stop offset="0" stop-color="#fff" /><stop offset="0.25" stop-color="#9fe2ff" stop-opacity="0.7" /><stop offset="1" stop-color="#9fe2ff" stop-opacity="0" /></radialGradient>
      <linearGradient id="ar-a" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2a56d8" /><stop offset="1" stop-color="#2a56d8" stop-opacity="0" /></linearGradient>
      <linearGradient id="ar-t" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#eef2ff" stop-opacity="0" /><stop offset="1" stop-color="#eef2ff" /></linearGradient>
    </defs>
    <circle cx="126" cy="24" r="26" fill="url(#ar-s)" opacity="0.6" /><circle cx="126" cy="24" r="10" fill="#e9e4ff" />
    <path d="M0 68C18 68 24 50 42 50S68 86 92 86s30-34 48-34 16 12 20 14v34H0z" fill="url(#ar-a)" />
    <path d="M0 68C18 68 24 50 42 50S68 86 92 86s30-34 48-34 16 12 20 14" fill="none" stroke="#bfe4ff" stroke-width="2" stroke-linecap="round" />
    <path d="M40 48C50 30 58 24 72 24" fill="none" stroke="url(#ar-t)" stroke-width="2.6" stroke-linecap="round" />
    <path d="M70 24l10-10 12 10-12 11z" fill="#b4c6ff" /><path d="M70 24h22l-12 11z" fill="#4e6dff" /><path d="M80 14l12 10H70z" fill="#eef2ff" />
  </svg>
            {:else}
              <svg viewBox="0 0 160 100">
                <g fill="none" stroke="#8fa6ff">
                  <circle cx="80" cy="50" r="46" stroke-opacity="0.18" /><circle cx="80" cy="50" r="31" stroke-opacity="0.34" /><circle cx="80" cy="50" r="19" stroke-opacity="0.6" /><circle cx="80" cy="50" r="10" stroke-opacity="0.95" />
                  <path d="M6 92L66 58M154 92L94 58M6 8l60 34M154 8L94 42" stroke-opacity="0.22" />
                </g>
                <path d="M62 66l8-9h20l8 9-18 22z" fill="#7d54e8" /><path d="M62 66h36l-18 22z" fill="#4e6dff" /><path d="M70 57h20l-10 9z" fill="#eef2ff" />
              </svg>
            {/if}
