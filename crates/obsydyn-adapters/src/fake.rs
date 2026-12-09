use crate::Adapter;
use obsydyn_core::{Game, Source};

/// Canned games for tests and for running the UI without any real library.
pub struct FakeAdapter {
    pub source: Source,
    pub games: Vec<Game>,
}

impl Adapter for FakeAdapter {
    fn source(&self) -> Source {
        self.source
    }
    fn scan(&self) -> Vec<Game> {
        self.games.clone()
    }
}
