//! Obsydyn Online client: link this PC to an account with a device code, then use friends,
//! presence and end-to-end encrypted chat as a normal device. Blocking API, no async runtime.
//! Nothing here logs, and secrets only ever leave through [`SecretStore`].

pub mod crypto;

mod client;
mod error;
mod extras;
pub mod history;
pub mod pics;
pub mod remote;
mod http;
mod link;
pub mod local;
#[cfg(windows)]
mod winuser;
mod live;
mod model;
pub mod calls;
pub mod rich;
pub mod social;
mod server;
mod info;
mod store;
pub mod trust;
pub mod manage;
pub mod report;

pub use client::Client;
pub use error::{Error, Result};
pub use http::Traffic;
pub use link::{LinkStatus, PendingLink};
pub use live::{Connection, Event, Sayer};
pub use model::*;
pub use server::Server;
pub use trust::TrustStore;
pub use info::{server_info, InfoError, ServerInfo};
pub use store::{has_device_key, MemoryStore, SecretStore, StoreError};
