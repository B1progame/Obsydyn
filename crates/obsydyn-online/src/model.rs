use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct User {
    pub id: String,
    pub username: String,
    pub display_name: String,
    #[serde(default)]
    pub is_admin: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Device {
    pub id: String,
    pub public_key: String,
    pub label: String,
}

/// What the server says about the account. A blocked account cannot be told apart from a removed
/// device: it shows up as [`crate::Error::Unauthorized`].
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AccountState {
    Approved,
    Waiting,
    Declined,
}

#[derive(Debug, Clone)]
pub struct Me {
    pub user: User,
    pub device_id: String,
    /// Own devices that are not removed (the same list the website uses).
    pub devices: Vec<Device>,
    pub state: AccountState,
    /// False while this device itself still waits for approval.
    pub device_approved: bool,
}

#[derive(Debug, Clone)]
pub struct Friend {
    pub user: User,
    pub devices: Vec<Device>,
    /// You blocked this person: nothing goes to them or comes from them.
    pub blocked: bool,
}

/// A muted chat or group; `until` in Unix milliseconds, 0 = until switched on again.
#[derive(Debug, Clone, PartialEq, Eq, serde::Deserialize)]
pub struct Mute {
    pub conv: String,
    pub until: i64,
}

/// A group chat. There is no group key: every message is sealed once per member device.
#[derive(Debug, Clone)]
pub struct Group {
    pub id: String,
    pub name: String,
    pub owner: String,
    /// Everyone in it, yourself included.
    pub members: Vec<Friend>,
}

#[derive(Debug, Clone, Default)]
pub struct Friends {
    pub friends: Vec<Friend>,
    pub incoming: Vec<User>,
    pub outgoing: Vec<User>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RequestResult {
    Pending,
    /// The other person had already asked, so you are friends now.
    Accepted,
}

/// A message as the server delivers it: still encrypted. Decrypt with [`crate::Client::decrypt`].
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Envelope {
    pub msg_id: String,
    pub from: String,
    pub from_device: String,
    /// The other person's user id (or a group id). Empty in history answers until filled in.
    #[serde(default)]
    pub conv: String,
    pub blob: String,
    /// Server time in milliseconds.
    pub at: i64,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ChatMessage {
    pub id: String,
    pub conv: String,
    pub from: String,
    pub mine: bool,
    pub at: i64,
    /// `None` when it could not be decrypted or did not belong to this chat. Empty for a sticker or
    /// media without a caption, and for a delete or reaction (see `extras`).
    pub text: Option<String>,
    pub extras: crate::rich::Extras,
    /// The device it came from: the first one asked for its files.
    pub from_device: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Sent {
    pub msg_id: String,
    pub at: i64,
}
