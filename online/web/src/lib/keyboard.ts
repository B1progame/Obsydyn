// The on-screen keyboard, for the whole app. An iPhone lays it over the page instead of making the page
// smaller, and scrolls the page to show the field. This says what is left to see: class "kb" and
// --vvh (height) and --vvo (how far down it starts) on <html>. app.css does the rest.
// Where the browser does make the page smaller (viewport meta: resizes-content) the same class applies.

const FIELD = 'textarea, [contenteditable="true"], input:not([type="button"]):not([type="submit"]):not([type="checkbox"]):not([type="radio"]):not([type="range"]):not([type="file"]):not([type="color"])';

export function startKeyboard(): () => void {
  const seen = window.visualViewport, root = document.documentElement;
  if (!seen) return () => {};
  let full = 0, width = 0, open = false, later: ReturnType<typeof setTimeout> | undefined;
  const field = () => document.activeElement?.matches(FIELD) ? (document.activeElement as HTMLElement) : null;

  function fit() {
    // turned to the other side: the old height says nothing any more
    if (innerWidth !== width) { width = innerWidth; full = 0; }
    const height = seen!.height * seen!.scale; // zooming in with two fingers is not a keyboard
    full = Math.max(full, height, field() ? 0 : innerHeight);
    const now = !!field() && full - height > 120;
    if (now) {
      root.style.setProperty("--vvh", seen!.height + "px");
      root.style.setProperty("--vvo", Math.max(0, seen!.offsetTop) + "px");
    } else {
      root.style.removeProperty("--vvh");
      root.style.removeProperty("--vvo");
    }
    if (now === open) return;
    open = now;
    root.classList.toggle("kb", now);
    if (now) {
      document.addEventListener("touchmove", hold, { passive: false });
      settle(250);
    } else {
      document.removeEventListener("touchmove", hold);
      // iOS sometimes leaves the page pushed up after the keyboard has gone: put it where it belongs
      scrollTo(scrollX, Math.min(scrollY, Math.max(0, root.scrollHeight - innerHeight)));
    }
  }

  /** the field one writes in stays in sight: inside a sheet only the sheet moves, never the page behind it */
  function reveal() {
    const el = field();
    if (!el || !open || el.closest(".composer")) return;
    const r = el.getBoundingClientRect(), top = seen!.offsetTop + 12, end = seen!.offsetTop + seen!.height - 12;
    const by = r.bottom > end ? Math.min(r.bottom - end, r.top - top) : r.top < top ? r.top - top : 0;
    if (!by) return;
    const box = scroller(el);
    if (box) box.scrollTop += by;
    else if (!el.closest("dialog")) scrollBy(0, by);
  }
  const settle = (ms: number) => { clearTimeout(later); later = setTimeout(() => { fit(); reveal(); }, ms); };

  function scroller(from: Element | null): HTMLElement | null {
    for (let el = from as HTMLElement | null; el && el !== document.body && el !== root; el = el.parentElement)
      if (el.scrollHeight > el.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(el).overflowY)) return el;
    return null;
  }
  // while the keyboard is up, a finger on something that cannot scroll would drag the whole app along
  function hold(e: TouchEvent) {
    const at = e.target as Element;
    if (e.cancelable && at.closest?.(".thread, dialog") && (!scroller(at) || scroller(at)!.matches(".page"))) e.preventDefault();
  }

  const moved = () => { if (open) fit(); };
  const focused = () => settle(300);
  // closing: do not wait for the slow resize of iOS, put everything back as soon as no field has the focus
  const left = () => setTimeout(() => { if (!field()) fit(); }, 0);
  seen.addEventListener("resize", fit);
  seen.addEventListener("scroll", moved);
  document.addEventListener("focusin", focused);
  document.addEventListener("focusout", left);
  fit();
  return () => {
    clearTimeout(later);
    seen.removeEventListener("resize", fit);
    seen.removeEventListener("scroll", moved);
    document.removeEventListener("focusin", focused);
    document.removeEventListener("focusout", left);
    document.removeEventListener("touchmove", hold);
  };
}
