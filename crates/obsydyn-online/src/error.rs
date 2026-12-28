use thiserror::Error;

pub type Result<T> = std::result::Result<T, Error>;

#[derive(Debug, Error)]
pub enum Error {
    /// The server address is not allowed (https only; http for localhost).
    #[error("server address not allowed")]
    BadServer,
    /// There is no linked account in the secret store.
    #[error("not linked")]
    NotLinked,
    /// Token expired, device removed or account blocked. The stored link has been wiped.
    #[error("no longer signed in")]
    Unauthorized,
    /// The account waits for approval (or was declined); nothing but `me()` works.
    #[error("account not approved")]
    NotApproved,
    /// The account was blocked by the owner of the server.
    #[error("account blocked")]
    Blocked,
    #[error("too many requests, try again later")]
    RateLimited,
    /// Any other error answer of the server, with its `error` code.
    #[error("server answered {status}: {code}")]
    Api { status: u16, code: String },
    #[error("network error: {0}")]
    Network(String),
    /// The server sent something that does not fit the contract or is too large.
    #[error("unexpected answer from the server")]
    Protocol,
    /// A message or key could not be decrypted or is not authentic.
    #[error("decryption failed")]
    Crypto,
    #[error("message is empty or too long")]
    BadMessage,
    #[error("not a friend")]
    NotFriend,
    #[error("secret store: {0}")]
    Store(#[from] crate::store::StoreError),
}
