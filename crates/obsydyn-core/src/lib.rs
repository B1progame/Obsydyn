//! Obsydyn core: models, storage and rules. No UI and no game specific code in here.

pub mod accounts;
pub mod appusage;
pub mod cloudsync;
pub mod diskscan;
pub mod family;
pub mod follow;
pub mod launcherdata;
pub mod host;
pub mod model;
pub mod playtrack;
pub mod policy;
pub mod run;
pub mod saves;
pub mod store;

pub use model::*;

#[derive(Debug, thiserror::Error)]
pub enum Error {
    #[error("database error: {0}")]
    Db(#[from] rusqlite::Error),
    #[error("io error: {0}")]
    Io(#[from] std::io::Error),
    #[error("json error: {0}")]
    Json(#[from] serde_json::Error),
    #[error("{0}")]
    Other(String),
}

pub type Result<T> = std::result::Result<T, Error>;
