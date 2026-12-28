// Second lock for demo mode: even code that bypasses api() cannot reach the network.

export class DemoBlocked extends Error {
  constructor() { super("demo mode: network is blocked"); }
}

export function blockNetwork(g: any = globalThis) {
  const refuse = () => { throw new DemoBlocked(); };
  const Refused = class { constructor() { refuse(); } };
  const define = (target: any, name: string, value: unknown) => {
    if (!target) return;
    try { Object.defineProperty(target, name, { value, configurable: false, writable: false }); } catch { /* already locked */ }
  };
  define(g, "fetch", () => Promise.reject(new DemoBlocked()));
  for (const name of ["WebSocket", "EventSource", "XMLHttpRequest", "RTCPeerConnection", "WebTransport"]) define(g, name, Refused);
  define(g.navigator, "sendBeacon", () => false);
}
