// The voice effect as the screens see it. The work is in the one audio graph (noise/noise.ts).
import "../mic.svelte"; // tells noise.ts whose choice this is
import { onNoise, voiceBroken, voiceEffect, voiceLive, voiceQuiet, voiceRemember, type Effect } from "../noise/noise";

export const voice = $state({ effect: "" as Effect, live: false, failed: false, remember: false, quiet: false });
export function readVoice() {
  voice.effect = voiceEffect();
  voice.live = voiceLive();
  voice.failed = voiceBroken();
  voice.remember = voiceRemember();
  voice.quiet = voiceQuiet();
}
onNoise(readVoice);
