// Long press, right click and keyboard on one element, as a Svelte action. A moving finger is a scroll, not a press.
export function press(node: HTMLElement, onopen: (rect: DOMRect) => void) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let x = 0, y = 0, fired = false, opened = 0;
  // a wrapper that stretches over the whole line answers only for what is in it
  const wrap = node.dataset.wrap !== undefined;
  const beside = (e: Event) => wrap && e.target === node;
  const open = () => { fired = true; opened = Date.now(); onopen(((wrap && node.firstElementChild) || node).getBoundingClientRect()); };
  const stop = () => clearTimeout(timer);
  const down = (e: PointerEvent) => {
    fired = false;
    opened = 0; // a new press is a new wish
    if (e.pointerType === "mouse" || beside(e)) return;
    x = e.clientX; y = e.clientY;
    stop();
    timer = setTimeout(() => { navigator.vibrate?.(8); open(); }, 450);
  };
  const move = (e: PointerEvent) => { if (Math.hypot(e.clientX - x, e.clientY - y) > 10) stop(); };
  const menu = (e: Event) => { if (beside(e) && e instanceof MouseEvent && e.button === 2) return; e.preventDefault(); stop(); if (Date.now() - opened > 800) open(); };
  // the tap that ends a long press must not also open the picture underneath
  const click = (e: Event) => { if (fired) { e.preventDefault(); e.stopPropagation(); fired = false; } };
  const key = (e: KeyboardEvent) => { if (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10") || (wrap && e.key === "Enter" && e.target === node)) { e.preventDefault(); open(); } };
  node.addEventListener("pointerdown", down);
  node.addEventListener("pointermove", move);
  node.addEventListener("pointerup", stop);
  node.addEventListener("pointercancel", stop);
  node.addEventListener("contextmenu", menu);
  node.addEventListener("click", click, true);
  node.addEventListener("keydown", key);
  // iOS would otherwise start selecting text under the finger
  node.style.setProperty("-webkit-touch-callout", "none");
  if (matchMedia("(pointer: coarse)").matches) { node.style.setProperty("-webkit-user-select", "none"); node.style.userSelect = "none"; }
  return {
    update(next: (rect: DOMRect) => void) { onopen = next; },
    destroy() {
      stop();
      node.removeEventListener("pointerdown", down); node.removeEventListener("pointermove", move);
      node.removeEventListener("pointerup", stop); node.removeEventListener("pointercancel", stop);
      node.removeEventListener("contextmenu", menu); node.removeEventListener("click", click, true);
      node.removeEventListener("keydown", key);
    },
  };
}
