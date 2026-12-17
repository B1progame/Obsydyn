# HomeKit: why an own small HAP server

The Apple Home app talks to accessories with the HomeKit Accessory Protocol (HAP) over IP: an mDNS advert, SRP-6a pairing, Ed25519 and X25519 key exchange, and a ChaCha20-Poly1305 encrypted HTTP-like session.

Options considered:

- **HAP-NodeJS** is the well-known implementation. Bundling it would mean shipping a Node.js runtime (or asking people to install one) next to a Tauri app, plus a second process to supervise and to talk to.
- **A Rust HAP crate** was not chosen. The protocol part Obsydyn needs is small (one bridge, one switch service per game), and keeping it in the app means one process and no extra runtime.
- **An own small server in Rust** was chosen: `hapcore.rs` (TLV8, SRP, pair-setup, pair-verify, the encrypted session, requests), `hapnum.rs` (fixed SRP numbers) and `homekit.rs` (the bridge, the games, the settings commands).

The cryptography comes from maintained crates: `ed25519-dalek`, `x25519-dalek`, `chacha20poly1305`, `hkdf`, `sha2`. The one hand-written piece is SRP on top of `num-bigint`, checked against the RFC 5054 test vector in the tests. `num-bigint` is not constant time; the source notes that this is acceptable for a pairing that needs the setup code on a home network, and that an attempt counter limits guessing. The announcement uses `mdns-sd`.

Status: tested with a simulated controller and unit tests, not with real Apple devices.
