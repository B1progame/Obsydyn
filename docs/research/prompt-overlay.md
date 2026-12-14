# Live button prompt overlay

Research notes for Obsydyn. The sources below are well-known references quoted from memory; they were not re-fetched while writing this.

## Approach

Screen capture of the game window, detection of round prompt badges, a separate click-through window on top. The game process is never injected into, hooked, or read, so it is the same class of tool as OBS or the Xbox Game Bar and does not touch anti-cheat. Exclusive full screen cannot be drawn over by any overlay; the app says "Use borderless or windowed mode for the overlay".

## Capture

- Windows.Graphics.Capture (Microsoft docs, "Screen capture", Windows 10 1903+): `IGraphicsCaptureItemInterop::CreateForWindow`, `Direct3D11CaptureFramePool`. It only delivers a frame when the window changes, so an unchanged window keeps its last result.
- Shrinking happens on the graphics card with `GenerateMips`, so the CPU sees at most 1920 pixels across.
- `SHQueryUserNotificationState` reports `QUNS_RUNNING_D3D_FULL_SCREEN` for exclusive full screen.
- Linux: Wayland needs the xdg-desktop-portal ScreenCast portal (PipeWire) with a consent dialog; gamescope has none. Not implemented, the app reports "Not available on this system yet".

## Detection

- Circle Hough transform with gradient direction (Duda and Hart 1972; Kimme, Ballard and Sklansky 1975; Illingworth and Kittler 1987 survey). Edge pixels vote along their gradient for possible centres. Used to find round shapes cheaply on a half-size picture.
- Ring check: how much of the circle is made of edges pointing along the radius, and whether they agree on light-to-dark or dark-to-light. Plain letters in text are not round, so they never become candidates.
- Template matching by normalised cross-correlation (Lewis 1995, "Fast Normalized Cross-Correlation"; Brunelli, "Template Matching Techniques in Computer Vision", 2009). The inside of each candidate is resampled to 24x24 and compared at three scales against templates drawn in code from line segments (no game or console art). The absolute value is used because the sign can be lighter or darker than the badge.
- A flat-disc check (fill is uniform, sign has contrast) and a rim check cut false positives from clusters of strokes.
- Colour tells the family: Xbox green/red/blue/yellow A/B/X/Y, N64 blue A and green B, grey or white badges follow the per-game setting.
- Considered and not used: a small CNN classifier (for example a MobileNet-style network, or the approach of OpenCV's `matchTemplate` plus a learned classifier). It would be more robust across fonts but needs training data, which would have to be rendered or collected; the current template set is the first step.
- Temporal stability: a match must be seen on 2 pictures before it is shown, and is held for 4 pictures after it disappears (about 0.4 s).

## Mapping

By label (default): Xbox A/B/X/Y become Cross/Circle/Square/Triangle by place. Nintendo A is the right button, B the bottom, X the top, Y the left. N64 A is the bottom button and B the left (usual port layout, not verified per game). By position: the letters keep the Xbox places whatever style the game draws. Sign badges map to Options/Create, Menu/View and Plus/Minus.

## Limits

- Tested only on synthetic pictures and one real window capture, not on real games.
- Letters from unusual fonts, outline-only badges, badges without a round shape (LB/RB/LT/RT, N64 Z and Start) are not recognised.
- Heavy motion blur or very low contrast between badge and scene hides prompts.
