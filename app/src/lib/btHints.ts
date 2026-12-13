// How to put each kind of controller into pairing mode. Plain English here; the screen runs it through tr().
export type PadHint = { id: string; name: string; hint: string; match: RegExp }
export const PAD_HINTS: PadHint[] = [
  { id: 'ps5', name: 'PlayStation 5 (DualSense)', hint: 'Switch the controller off. Hold the PS button and the Create button (the small one left of the touchpad) together until the light bar flashes quickly.', match: /dualsense|wireless controller/i },
  { id: 'ps4', name: 'PlayStation 4 (DualShock 4)', hint: 'Switch the controller off. Hold the PS button and the Share button together until the light bar flashes quickly.', match: /dualshock|wireless controller/i },
  { id: 'xbox', name: 'Xbox', hint: 'Turn the controller on with the Xbox button. Hold the small pairing button on top, next to the USB port, until the Xbox button flashes fast.', match: /xbox/i },
  { id: 'switch', name: 'Nintendo Switch Pro', hint: 'Hold the small sync button on top of the controller until the four lights run back and forth.', match: /pro controller|joy-con/i },
  { id: 'bit', name: '8BitDo', hint: 'Hold Start and the Y button (or Select with Y, on some models) until the light blinks quickly. The manual lists the exact combination for each model.', match: /8bitdo/i },
  { id: 'other', name: 'Another controller', hint: 'Put it into pairing mode. Most pads have a small sync or pairing button, or a button combination that makes a light blink quickly.', match: /controller|gamepad|pad/i },
]
