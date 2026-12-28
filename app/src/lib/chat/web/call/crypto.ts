// Stand-in: no key of this PC is ever here. "Sealing" only marks what has to be sealed for which device, Rust
// does it (crates/obsydyn-online/src/calls.rs). What arrives was opened in Rust already.
export const sealJson = (obj: unknown, _key: unknown, pub: string) => JSON.stringify({ seal: JSON.stringify(obj), pub })
export const openJson = <T = any>(blob: string, _key: unknown, _pub: string): T => JSON.parse(blob) as T
