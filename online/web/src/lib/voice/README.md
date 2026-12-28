# Voice effects

Deep, high, giant, robot, alien, radio, cave, whisper. All of it in an AudioWorklet on the person's own device
(`web/public/voice/worklet.js`), nothing is sent to any service. Own code throughout: no library, no model, no
recording or voice of a real person, so there is no third-party licence to add. The methods are textbook ones
(PSOLA for pitch, biquad filters, delay lines, a channel vocoder), written here from scratch.

One graph for everything between microphone and connection (`../noise/noise.ts`):
microphone -> noise removal (if on) -> effect (if chosen) -> the track that is sent. One AudioContext; switching
effects is a message to the worklet (old and new overlap, no gap, nothing renegotiated); with both off there is
no graph. A part that fails is left out; if both fail the plain microphone is sent.

Added delay: 32 ms for deep, high, giant, robot, alien (measured: first sound after 30 ms); none for radio, cave,
whisper. On top of that comes what any Web Audio graph adds (stream in, stream out).

The effect is forgotten when the call or party ends, unless the person ticks "keep it". The others see "voice
changed" while it really is what they get (`{k:"voice", on}` in the sealed call and party messages; older
versions ignore it).

iPhone and iPad: only while the app is in front (see noise.ts). In the background the plain voice is sent, or
nothing if the person chose that.

Parents: there is no switch yet. The `managed` table has fixed columns (calls, friends, groups); a `voice`
column (migration), the route in worker/src/manage.ts, the parents' screen and `setVoiceAllowed()` on the
child's side are what it needs.
