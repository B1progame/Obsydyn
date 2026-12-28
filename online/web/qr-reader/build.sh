#!/bin/sh
# needs: rustup target add wasm32-unknown-unknown
# the remap keeps the folders of the building PC out of the file that everybody downloads
cd "$(dirname "$0")" || exit 1
home="${CARGO_HOME:-$HOME/.cargo}"; command -v cygpath >/dev/null && home="$(cygpath -w "$home")"
export CARGO_ENCODED_RUSTFLAGS="--remap-path-prefix=$home=cargo"
cargo build --release --target wasm32-unknown-unknown && mkdir -p ../src/lib/qr && cp "${CARGO_TARGET_DIR:-target}/wasm32-unknown-unknown/release/obsydyn_qr_reader.wasm" ../src/lib/qr/reader.wasm
