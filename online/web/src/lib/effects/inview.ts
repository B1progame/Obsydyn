// Calls back once, when the element first comes into view.
export function inview(node: Element, seen: () => void) {
  if (typeof IntersectionObserver === "undefined") { seen(); return; }
  const watch = new IntersectionObserver((entries) => {
    if (!entries.some((e) => e.isIntersecting)) return;
    watch.disconnect();
    seen();
  }, { threshold: 0.6 });
  watch.observe(node);
  return { destroy: () => watch.disconnect() };
}
