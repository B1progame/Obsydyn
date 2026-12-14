# Liquid glass: the material for floating panels

One material for every floating card in Obsydyn (Find games, Check this PC, pickers, sheets, notices). It lives in `app/src/app.css`, in the block "Liquid Glass material (.lg)" at the end. Reference panels: `Scan.svelte`, `PathPick.svelte` (zone), `Analyze.svelte`. Before and after screenshots: `review/glass/`.

## What it copies, and from where

Written from what Apple published on Liquid Glass (iOS 26, macOS Tahoe) and from public CSS recreations. These were recalled from memory, not re-read while building, so check the links before quoting them.

- Apple Human Interface Guidelines, "Materials" (developer.apple.com/design/human-interface-guidelines/materials): glass floats above content, stays legible through adaptive tint, and should be used for controls and navigation layers, not stacked on itself.
- WWDC25 session 219 "Meet Liquid Glass" and session 356 "Get to know the new design system": lensing (light bending at the edges instead of only scattering), specular highlights that follow the shape, adaptive shadows, concentric corners, controls that float as separate glass, and the rule that glass does not sit on glass.
- Apple Newsroom, "Apple introduces a delightful and elegant new software design" (June 2025).
- CSS recreations: kube.io "Liquid Glass in the Browser: Refraction with CSS and SVG" (SVG displacement map through `backdrop-filter: url()`), and the CSS-Tricks write-up "Getting Clarity on Apple's Liquid Glass" (layered rim, inner glow, saturation).

| Apple trait | Here |
|---|---|
| Translucent, strong clean blur, saturates what is behind | `backdrop-filter: blur(32px) saturate(1.75) brightness(.84)` |
| Specular rim that follows the shape | `::before` gradient border (masked), bright top left, glint bottom right |
| Edge lensing | `::after` band of cool light top left and warm light bottom right (dispersion). No SVG displacement in phase 1, see "Not done" |
| Adaptive tint for legibility | dark leaning `--lg-fill` plus `brightness(.84)`; light text stays above AA |
| Soft depth shadow, continuous large radii | `--lg-shadow`, `--lg-r` 46px, insets 30px, pills fully round |
| Controls float as smaller glass | `.lg-pill` |
| Focus glows and gently scales | `.lg-pill:focus`, `.lg-inset[data-f]:focus` |

## Classes

| Class | Use |
|---|---|
| `.lg` | the panel. Blur, tint, rim, lens band, shadow. Corner radius from `--lg-r` |
| `.lg-scrim` | full screen dimming layer behind the panel. Centers the panel |
| `.lg-pill` | button or chip. Modifiers: `.sm` (56px), `.pri` (accent tinted, the one main action), `.quiet` (no fill, for Close and Back) |
| `.lg-float` | add to a `.lg-pill` that sits outside any `.lg`, so it gets its own blur |
| `.lg-inset` | tile or grouped area inside a panel. Modifier `.quiet` for empty things. Add `data-f` and it becomes a focusable tile |
| `.lg-orb` | small round glass disc for a drawn icon. Size with `--s` |
| `.lg-field` | recessed text field |
| `.lg-title`, `.lg-sub`, `.lg-cap`, `.lg-num` | title, supporting line, small caps label, tabular numbers |
| `.lg-rise` | entrance. Stagger with `style:--i={n}` (55ms steps) |

Inside a `.lg-pill` or `.lg-inset`, use `color: var(--lg-sub)` for secondary text and icons. It turns dark automatically when the control is focused.

`CountUp.svelte` (`<CountUp value={n} />`) is the matching number count up. It skips the animation under reduced motion.

## Variables

`--lg-blur` 32px, `--lg-sat` 1.75, `--lg-bright` .84, `--lg-fill` (tint), `--lg-solid` (opaque fallback), `--lg-r`, `--lg-r-in`, `--lg-rim`, `--lg-rim-hi`, `--lg-rim-lo`, `--lg-shadow`, `--lg-ok`, `--lg-warn`. The profile setting "glass" (`data-glass`: clear, frosted, tinted) changes `--lg-fill`, `--lg-blur` and `--lg-bright` for you.

## Turning it off

The panel becomes a solid `--lg-solid` card with no backdrop-filter when any of these is true: `prefers-reduced-transparency: reduce`, the browser has no `backdrop-filter` (`@supports`), `data-contrast='high'`, or `data-fx='low'` on `.stage`. Obsydyn has no low-effects switch yet; `data-fx='low'` is the hook for one (set it from a setting, nothing else to change). `prefers-reduced-motion` and the app's "Reduce motion" (`data-motion='reduced'`) remove the entrance and the focus scale.

## Apply it to a panel in 3 steps

1. Markup: wrap the panel in `<div class="lg-scrim">` and make the card `<div class="panel lg" data-ov>`. Put `data-ov` on the `.lg` element, not on the scrim (see the first rule below). Set the width and padding in the component's own style; `.lg` sets none.
2. Swap controls: `.btn` becomes `.lg-pill` (`sm` for a row of actions, `pri` for the one main action, `quiet` for Close). Tiles and grouped lists become `.lg-inset`. Icon holders become `.lg-orb`. Keep every `data-f` and `data-default` as they are; navigation does not change.
3. Type and motion: title `.lg-title`, supporting line `.lg-sub`, section label `.lg-cap`. Give blocks `.lg-rise` with `--i`. Delete the panel's own background, border, box-shadow, backdrop-filter and any `.glass` or `.btn` class.

## Do

- One `.lg` per screen layer. Pills and insets inside it only fill and rim; they never blur again.
- Keep the scrim a plain color or gradient.
- Make the one main action `.pri`; make empty or secondary things `.quiet`.
- Draw icons with `Icon.svelte`. No emoji.
- Text on glass: `var(--ink)` or `var(--dim)`. Never `var(--faint)` for text that has to be read (about 3:1).

## Don't

- Don't put `backdrop-filter`, `filter`, `opacity < 1`, `mask` or an animation that ends with a filter on the scrim, on `.stage`, or on any ancestor of `.lg`. Such an element becomes a backdrop root and the glass then blurs only that element's own background, so it looks flat and the art behind stays sharp. This is why `data-ov` goes on the panel: `[data-ov]` runs the global `ovin` animation, which uses `filter`.
- Don't nest `.lg` in `.lg`, and don't add `backdrop-filter` to pills or insets.
- Don't tint with big accent gradients. The accent shows in the focus glow, the primary pill and the share bars.
- Don't glow resting elements. Only focus glows.

## Contrast

Primary text is `#f4f6fb`. The tint is dark and `brightness(.84)` pulls bright art down. Worst case (estimated by hand, not measured), pure white art directly behind a panel blurs to about 215 gray, tints to about 130, and white text on it is about 3.7:1. That is large-text safe but not AA for body text, so panels that must sit over very bright art should use `data-glass='tinted'` or raise `--lg-fill` alpha on that panel. The Obsydyn wallpaper and game art are dark, where text should stay well above 7:1 (estimate).

## Not done in phase 1

- SVG displacement refraction (`backdrop-filter: url(#lens)`) is not shipped. It needs a per-size displacement map, it is Chromium only (WebView2 yes, WebKitGTK no), and it costs a lot on large panels. The dispersion band gives the lens feeling without it. If added later, gate it with a flag and keep the current look as the fallback.
- No setting is wired to `data-fx='low'` yet.
