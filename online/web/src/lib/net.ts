// What the connection really does: latency, data moved since the page opened, and live call figures.
// Deliberately not reactive: api() adds to it, and an effect that calls api() must not depend on it.
// Views copy the figures on their own timer.
export const net = { up: 0, down: 0, ping: null as number | null, since: Date.now() };
export const size = (s: string) => new TextEncoder().encode(s).length;

const calls = new Set<RTCPeerConnection>();
export function watchCall(pc: RTCPeerConnection) { calls.add(pc); return pc; }

export interface CallFigures { peers: number; rtt: number | null; up: number; down: number; loss: number | null; resolution: string; codec: string; media: number }
let last = { at: 0, sent: 0, received: 0 };

/** Sums getStats() over every open peer connection. Rates need two readings, so the first one shows none. */
export async function callFigures(): Promise<CallFigures | null> {
  let sent = 0, received = 0, lost = 0, packets = 0, rtt: number | null = null, resolution = "", codec = "", peers = 0;
  for (const pc of [...calls]) {
    if (pc.signalingState === "closed") { calls.delete(pc); continue; }
    peers++;
    const stats = await pc.getStats();
    stats.forEach((s: any) => {
      if (s.type === "candidate-pair" && s.nominated && s.currentRoundTripTime != null) rtt = Math.round(s.currentRoundTripTime * 1000);
      if (s.type === "outbound-rtp") sent += s.bytesSent ?? 0;
      if (s.type === "inbound-rtp") {
        received += s.bytesReceived ?? 0; lost += s.packetsLost ?? 0; packets += s.packetsReceived ?? 0;
        if (s.kind === "video" && s.frameWidth) resolution = `${s.frameWidth} x ${s.frameHeight}`;
      }
      if (s.type === "codec" && s.mimeType) codec = [...new Set([...codec.split(", ").filter(Boolean), String(s.mimeType).split("/")[1]])].join(", ");
    });
  }
  if (!peers) return null;
  const at = performance.now();
  const secs = last.at ? (at - last.at) / 1000 : 0;
  const rate = (now: number, before: number) => (secs ? Math.max(0, Math.round(((now - before) * 8) / secs / 1000)) : 0);
  const out = { peers, rtt, up: rate(sent, last.sent), down: rate(received, last.received), loss: packets ? Math.round((lost / (lost + packets)) * 1000) / 10 : null, resolution, codec, media: sent + received };
  last = { at, sent, received };
  return out;
}

export const bytes = (n: number) => (n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1024 / 1024).toFixed(2)} MB`);
