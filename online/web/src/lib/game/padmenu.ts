// A controller on a game's own screens (title, pause, game over): every button can be reached and left again.
// The cross or stick walks the buttons, A presses the one selected, B goes one step back.
export function padMenu(root: HTMLElement, pad: Gamepad, was: boolean[], at: { menu: boolean; paused: boolean; resume(): void }) {
  const down = pad.buttons.map((b) => b.pressed);
  down[14] ||= (pad.axes[0] ?? 0) < -0.6;
  down[15] ||= (pad.axes[0] ?? 0) > 0.6;
  down[12] ||= (pad.axes[1] ?? 0) < -0.6;
  down[13] ||= (pad.axes[1] ?? 0) > 0.6;
  const hit = (i: number) => down[i] && !was[i];
  /** true: A pressed a button, so it means nothing else */
  let used = false;
  if (at.menu) {
    const all = [...root.querySelectorAll<HTMLElement>("button:not(:disabled), a[href]")].filter((e) => e.getClientRects().length > 0);
    const i = all.indexOf(document.activeElement as HTMLElement);
    const step = hit(15) || hit(13) ? 1 : hit(14) || hit(12) ? -1 : 0;
    // focusVisible: the ring shows also after a mouse was used
    if (step && all.length) all[i < 0 ? (step > 0 ? 0 : all.length - 1) : (i + step + all.length) % all.length].focus({ focusVisible: true } as FocusOptions);
    if (hit(0) && i >= 0) { all[i].click(); used = true; }
    if (hit(1)) {
      if (at.paused) at.resume();
      else dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    }
  }
  return { down, hit, used };
}
