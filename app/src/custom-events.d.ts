import 'svelte/elements'
declare module 'svelte/elements' {
  interface HTMLAttributes<T> {
    onoptions?: (e: CustomEvent) => void
    onadjust?: (e: CustomEvent) => void
  }
}
