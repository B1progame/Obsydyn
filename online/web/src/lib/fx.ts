// Light effects that need a little script: the backdrop rests while the tab is hidden, glass catches
// the pointer, and sections appear as they are scrolled into view.

export function startFx() {
  const root = document.documentElement;
  const rest = () => root.classList.toggle("paused", document.hidden);
  document.addEventListener("visibilitychange", rest);
  rest();

  if (!matchMedia("(hover: hover)").matches || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  let last: PointerEvent | null = null;
  const paint = () => {
    const e = last!;
    last = null;
    const glass = (e.target as Element).closest?.<HTMLElement>(".panel, .kpi, .thread, .sheet, .glass");
    if (glass) {
      const r = glass.getBoundingClientRect();
      glass.style.setProperty("--mx", `${e.clientX - r.left}px`);
      glass.style.setProperty("--my", `${e.clientY - r.top}px`);
    }
    // the screen on the start page leans a few degrees towards the pointer
    root.style.setProperty("--tilt-x", (e.clientX / innerWidth - 0.5).toFixed(3));
    root.style.setProperty("--tilt-y", (e.clientY / innerHeight - 0.5).toFixed(3));
  };
  addEventListener("pointermove", (e) => {
    const idle = !last;
    last = e;
    if (idle) requestAnimationFrame(paint);
  }, { passive: true });
}

/** Content is visible by default; it is only hidden once we know it can be revealed again. */
export function reveal(node: HTMLElement) {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches || node.getBoundingClientRect().top < innerHeight) return;
  node.classList.add("waiting-reveal");
  const seen = new IntersectionObserver((entries) => {
    if (!entries.some((e) => e.isIntersecting)) return;
    node.classList.replace("waiting-reveal", "revealed");
    seen.disconnect();
  }, { threshold: 0.15 });
  seen.observe(node);
  return { destroy: () => seen.disconnect() };
}
