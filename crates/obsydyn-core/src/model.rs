//! Plain data types shared by every part of Obsydyn.

use serde::{Deserialize, Serialize};
use std::fmt;
use std::path::PathBuf;

/// Where a game comes from. Decides how it is scanned and launched.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Source {
    Steam,
    Epic,
    Gog,
    MinecraftJava,
    MinecraftBedrock,
    Recomp,
    Emulator,
    Lutris,
    /// Xbox app / Game Pass
    Xbox,
    /// A launcher app such as the Modrinth App or Lunar Client
    App,
    Native,
    /// Ubisoft Connect
    Ubisoft,
}

impl Source {
    pub fn key(self) -> &'static str {
        match self {
            Source::Steam => "steam",
            Source::Epic => "epic",
            Source::Gog => "gog",
            Source::MinecraftJava => "mcj",
            Source::MinecraftBedrock => "mcb",
            Source::Recomp => "recomp",
            Source::Emulator => "emu",
            Source::Lutris => "lutris",
            Source::Xbox => "xbox",
            Source::App => "app",
            Source::Native => "native",
            Source::Ubisoft => "ubisoft",
        }
    }
}

/// Stable id of a game: `<source key>:<name inside that source>`.
#[derive(Debug, Clone, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(transparent)]
pub struct GameId(pub String);

impl GameId {
    pub fn new(source: Source, local: &str) -> Self {
        GameId(format!("{}:{}", source.key(), local))
    }
}

impl fmt::Display for GameId {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.0)
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(transparent)]
pub struct ProfileId(pub i64);

/// Who may start a game that belongs to someone else.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum SharePolicy {
    #[default]
    AlwaysAllow,
    AskOwner,
    Block,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Game {
    pub id: GameId,
    pub title: String,
    pub source: Source,
    /// Program to start. `None` means the source starts it (for example a Steam app id).
    pub exe: Option<PathBuf>,
    pub args: Vec<String>,
    /// Source specific id, such as a Steam app id or a Prism instance name.
    pub native_id: Option<String>,
    /// Profile that owns the store login for this game, if any.
    pub owner: Option<ProfileId>,
    pub share: SharePolicy,
    pub installed: bool,
}

impl Game {
    pub fn new(source: Source, local: &str, title: &str) -> Self {
        Game {
            id: GameId::new(source, local),
            title: title.to_string(),
            source,
            exe: None,
            args: Vec::new(),
            native_id: None,
            owner: None,
            share: SharePolicy::AlwaysAllow,
            installed: true,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum ProfileKind {
    Full,
    Guest { temporary: bool },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Profile {
    pub id: Option<ProfileId>,
    pub name: String,
    pub kind: ProfileKind,
    pub pin: Option<String>,
}

impl Profile {
    pub fn full(name: &str) -> Self {
        Profile { id: None, name: name.into(), kind: ProfileKind::Full, pin: None }
    }
    pub fn guest(name: &str) -> Self {
        Profile { id: None, name: name.into(), kind: ProfileKind::Guest { temporary: true }, pin: None }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn game_id_is_stable_and_source_prefixed() {
        let a = GameId::new(Source::Recomp, "zelda64");
        let b = GameId::new(Source::Recomp, "zelda64");
        assert_eq!(a.to_string(), "recomp:zelda64");
        assert_eq!(a, b);
        assert_ne!(a, GameId::new(Source::Steam, "zelda64"));
    }

    #[test]
    fn new_game_defaults_to_sharing_with_everyone() {
        let g = Game::new(Source::Epic, "x", "X");
        assert_eq!(g.share, SharePolicy::AlwaysAllow);
        assert!(g.installed);
    }

    #[test]
    fn guest_profiles_are_temporary_by_default() {
        assert_eq!(Profile::guest("Lucas").kind, ProfileKind::Guest { temporary: true });
    }
}
