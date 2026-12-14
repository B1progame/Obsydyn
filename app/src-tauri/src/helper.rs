//! The button helper: "In this game: A = Circle, B = Cross". For a game whose prompts do not match the
//! controller in the hand, it says which button of the real controller each prompt means. Buttons are
//! matched by where they sit on the controller (the east button is A in a Switch game, Circle on a
//! PlayStation pad), and a per-game remap (remap.rs) is followed so the card shows what is really pressed.
//! Nothing is changed in any game here; the card only tells.
use crate::buttons::{Entry, Style};
use serde::Serialize;

/// What a game's prompts look like.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Layout { Xbox, Switch, N64, Gc }

impl Layout {
    pub fn key(self) -> &'static str { match self { Layout::Xbox => "xbox", Layout::Switch => "switch", Layout::N64 => "n64", Layout::Gc => "gc" } }
    pub fn name(self) -> &'static str { match self { Layout::Xbox => "Xbox", Layout::Switch => "Nintendo Switch", Layout::N64 => "Nintendo 64", Layout::Gc => "GameCube" } }
    /// the drawn symbol set in public/glyphs.js
    fn set(self) -> &'static str { match self { Layout::Xbox => "xbox", Layout::Switch => "ns", Layout::N64 => "n64", Layout::Gc => "gc" } }
    pub fn parse(s: &str) -> Option<Layout> {
        match s.trim().to_lowercase().as_str() { "xbox" => Some(Layout::Xbox), "switch" => Some(Layout::Switch), "n64" => Some(Layout::N64), "gc" | "gamecube" => Some(Layout::Gc), _ => None }
    }
}

/// A place on the controller.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Pos { South, East, West, North, L1, R1, L2, R2, Back, Start, RStick }

impl Pos {
    /// The remap's button number (remap.rs NAMES): a b x y lb rb lt rt select start. The right stick cannot be moved.
    fn remap_index(self) -> Option<usize> {
        Some(match self { Pos::South => 0, Pos::East => 1, Pos::West => 2, Pos::North => 3, Pos::L1 => 4, Pos::R1 => 5, Pos::L2 => 6, Pos::R2 => 7, Pos::Back => 8, Pos::Start => 9, Pos::RStick => return None })
    }
    fn from_index(i: usize) -> Option<Pos> {
        [Pos::South, Pos::East, Pos::West, Pos::North, Pos::L1, Pos::R1, Pos::L2, Pos::R2, Pos::Back, Pos::Start].get(i).copied()
    }
    fn is_face(self) -> bool { matches!(self, Pos::South | Pos::East | Pos::West | Pos::North) }
}

/// One prompt of a game: its symbol, its name and where its button sits.
pub struct Slot { pub id: &'static str, pub label: &'static str, pub pos: Pos }
const fn s(id: &'static str, label: &'static str, pos: Pos) -> Slot { Slot { id, label, pos } }

/// The prompts of a layout, by position. `nintendo_a` puts N64's A and B where a Nintendo pad has them.
/// N64 follows the default bindings of the N64 recomps (Zelda64Recomp, input.cpp default_n64_controller_mappings):
/// A south, B west, C-left north, C-right east, Z left trigger, L left bumper, R right trigger, the right stick for C.
pub fn table(l: Layout, nintendo_a: bool) -> Vec<Slot> {
    use Pos::*;
    match l {
        Layout::Xbox => vec![s("a", "A", South), s("b", "B", East), s("x", "X", West), s("y", "Y", North), s("lb", "LB", L1), s("rb", "RB", R1), s("lt", "LT", L2), s("rt", "RT", R2), s("view", "View", Back), s("menu", "Menu", Start)],
        Layout::Switch => vec![s("a", "A", East), s("b", "B", South), s("x", "X", North), s("y", "Y", West), s("l", "L", L1), s("r", "R", R1), s("zl", "ZL", L2), s("zr", "ZR", R2), s("minus", "-", Back), s("plus", "+", Start)],
        Layout::N64 => {
            let (a, b, cr) = if nintendo_a { (East, South, West) } else { (South, West, East) };
            vec![s("a", "A", a), s("b", "B", b), s("z", "Z", L2), s("l", "L", L1), s("r", "R", R2), s("start", "Start", Start), s("cl", "C-left", North), s("cr", "C-right", cr), s("cu", "C-up", RStick)]
        }
        Layout::Gc => vec![s("a", "A", East), s("b", "B", South), s("x", "X", North), s("y", "Y", West), s("z", "Z", R1), s("l", "L", L2), s("r", "R", R2), s("start", "Start", Start)],
    }
}

/// The symbol and name of the button at a place on the controller in the hand.
pub fn pad_slot(pad: Style, pos: Pos) -> (&'static str, &'static str, &'static str) {
    use Pos::*;
    match pad {
        Style::Xbox => match pos {
            South => ("xbox", "a", "A"), East => ("xbox", "b", "B"), West => ("xbox", "x", "X"), North => ("xbox", "y", "Y"),
            L1 => ("xbox", "lb", "LB"), R1 => ("xbox", "rb", "RB"), L2 => ("xbox", "lt", "LT"), R2 => ("xbox", "rt", "RT"),
            Back => ("xbox", "view", "View"), Start => ("xbox", "menu", "Menu"), RStick => ("xbox", "rs", "Right stick"),
        },
        Style::PlayStation => match pos {
            South => ("ps", "cross", "Cross"), East => ("ps", "circle", "Circle"), West => ("ps", "square", "Square"), North => ("ps", "triangle", "Triangle"),
            L1 => ("ps", "l1", "L1"), R1 => ("ps", "r1", "R1"), L2 => ("ps", "l2", "L2"), R2 => ("ps", "r2", "R2"),
            Back => ("ps", "create", "Create"), Start => ("ps", "options", "Options"), RStick => ("ps", "rs", "Right stick"),
        },
        Style::Nintendo => match pos {
            South => ("ns", "b", "B"), East => ("ns", "a", "A"), West => ("ns", "y", "Y"), North => ("ns", "x", "X"),
            L1 => ("ns", "l", "L"), R1 => ("ns", "r", "R"), L2 => ("ns", "zl", "ZL"), R2 => ("ns", "zr", "ZR"),
            Back => ("ns", "minus", "Minus"), Start => ("ns", "plus", "Plus"), RStick => ("ns", "rs", "Right stick"),
        },
    }
}

/// The place on the real controller whose press the game receives as `pos`, with the remap in force:
/// the button itself when it was not moved, else the first button that was moved onto it. None: nothing does.
pub fn pressed_at(remap: &crate::remap::Layout, pos: Pos) -> Option<Pos> {
    let Some(i) = pos.remap_index() else { return Some(pos) };
    if remap.target(i) == i { return Some(pos) }
    (0..10).find(|f| remap.target(*f) == i).and_then(Pos::from_index)
}

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Glyph { pub set: &'static str, pub id: &'static str, pub label: String }

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct CardRow { pub game: Glyph, pub pad: Option<Glyph> }

#[derive(Serialize, Clone, Debug)]
pub struct Card {
    pub layout: &'static str,
    pub layout_name: &'static str,
    pub pad: &'static str,
    pub pad_name: &'static str,
    /// the database knows this game's prompts (else an Xbox guess)
    pub known: bool,
    /// the prompts differ from the controller in the hand
    pub needed: bool,
    pub remapped: bool,
    /// a sentence instead of (or above) the rows: the game picks its own, or nothing is known
    pub says: String,
    pub rows: Vec<CardRow>,
}

/// The card for a layout, the controller in the hand and the remap.
pub fn card(l: Layout, nintendo_a: bool, pad: Style, remap: &crate::remap::Layout, known: bool) -> Card {
    let mut needed = false;
    let rows: Vec<CardRow> = table(l, nintendo_a).into_iter().map(|sl| {
        let held = pressed_at(remap, sl.pos).map(|p| { let (set, id, label) = pad_slot(pad, p); Glyph { set, id, label: label.to_string() } });
        if sl.pos.is_face() && held.as_ref().map(|h| !h.label.eq_ignore_ascii_case(sl.label)).unwrap_or(true) { needed = true }
        CardRow { game: Glyph { set: l.set(), id: sl.id, label: sl.label.to_string() }, pad: held }
    }).collect();
    Card { layout: l.key(), layout_name: l.name(), pad: pad.key(), pad_name: pad.label(), known, needed, remapped: !remap.is_identity(), says: String::new(), rows }
}

/// The prompts a database entry shows, without looking at the controller: its system, the prompts it names,
/// or Xbox for a game that only knows Xbox buttons. None: the game picks its own, or nothing is known.
pub fn layout_static(e: &Entry) -> Option<Layout> {
    if let Some(l) = Layout::parse(&e.system) { return Some(l) }
    match e.prompts.as_str() { "xbox" => return Some(Layout::Xbox), "nintendo" => return Some(Layout::Switch), _ => {} }
    (e.action == "none").then_some(Layout::Xbox)
}

/// What the game really shows now, and whether Obsydyn moved N64's A and B for a Nintendo pad.
/// When Obsydyn writes the game's prompt style (a plain `config-key`), the game shows that style.
pub fn layout_now(e: &Entry, style: Style, pad: Style, auto_on: bool) -> Option<(Layout, bool)> {
    let writes_glyphs = e.action == "config-key" && e.writer.is_empty() && !e.key.is_empty();
    if writes_glyphs {
        if !auto_on { return None } // the game picks by the controller itself
        return match style { Style::Xbox => Some((Layout::Xbox, false)), Style::Nintendo => Some((Layout::Switch, false)), Style::PlayStation => { let _ = pad; None } };
    }
    let swap = e.writer == "zelda64recomp" && auto_on && style == Style::Nintendo;
    layout_static(e).map(|l| (l, swap))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::buttons::{db, lookup, Who};

    fn rm(text: &str) -> crate::remap::Layout { crate::remap::Layout::parse(text) }
    fn find<'a>(c: &'a Card, id: &str) -> &'a CardRow { c.rows.iter().find(|r| r.game.id == id).unwrap() }
    fn lab(r: &CardRow) -> &str { r.pad.as_ref().map(|g| g.label.as_str()).unwrap_or("-") }

    #[test]
    fn a_switch_game_on_a_playstation_pad_is_a_circle_and_b_a_cross() {
        let c = card(Layout::Switch, false, Style::PlayStation, &rm("{}"), true);
        assert_eq!(lab(find(&c, "a")), "Circle");
        assert_eq!(lab(find(&c, "b")), "Cross");
        assert_eq!(lab(find(&c, "x")), "Triangle");
        assert_eq!(lab(find(&c, "y")), "Square");
        assert_eq!((lab(find(&c, "zl")), lab(find(&c, "r")), lab(find(&c, "plus"))), ("L2", "R1", "Options"));
        assert!(c.needed && !c.remapped);
    }

    #[test]
    fn an_xbox_game_matches_an_xbox_pad_and_a_switch_game_a_nintendo_pad() {
        assert!(!card(Layout::Xbox, false, Style::Xbox, &rm("{}"), true).needed);
        assert!(!card(Layout::Switch, false, Style::Nintendo, &rm("{}"), true).needed);
        assert!(!card(Layout::Gc, false, Style::Nintendo, &rm("{}"), true).needed);
        assert!(card(Layout::Switch, false, Style::Xbox, &rm("{}"), true).needed);
        assert!(card(Layout::Xbox, false, Style::Nintendo, &rm("{}"), true).needed);
        assert_eq!(lab(find(&card(Layout::Xbox, false, Style::Nintendo, &rm("{}"), true), "a")), "B");
    }

    #[test]
    fn n64_follows_the_recomp_defaults_and_the_nintendo_swap() {
        let c = card(Layout::N64, false, Style::Xbox, &rm("{}"), true);
        assert_eq!((lab(find(&c, "a")), lab(find(&c, "b"))), ("A", "X"));
        assert_eq!((lab(find(&c, "cl")), lab(find(&c, "cr"))), ("Y", "B"));
        assert_eq!((lab(find(&c, "z")), lab(find(&c, "l")), lab(find(&c, "r"))), ("LT", "LB", "RT"));
        assert_eq!(lab(find(&c, "cu")), "Right stick");
        assert!(c.needed);
        // Obsydyn put A and B where a Nintendo pad has them
        let n = card(Layout::N64, true, Style::Nintendo, &rm("{}"), true);
        assert_eq!((lab(find(&n, "a")), lab(find(&n, "b")), lab(find(&n, "cr"))), ("A", "B", "Y"));
        let p = card(Layout::N64, true, Style::PlayStation, &rm("{}"), true);
        assert_eq!((lab(find(&p, "a")), lab(find(&p, "b"))), ("Circle", "Cross"));
    }

    #[test]
    fn gamecube_puts_a_east_b_south_z_on_the_right_bumper() {
        let c = card(Layout::Gc, false, Style::PlayStation, &rm("{}"), true);
        assert_eq!((lab(find(&c, "a")), lab(find(&c, "b")), lab(find(&c, "x")), lab(find(&c, "y"))), ("Circle", "Cross", "Triangle", "Square"));
        assert_eq!((lab(find(&c, "z")), lab(find(&c, "l")), lab(find(&c, "r")), lab(find(&c, "start"))), ("R1", "L2", "R2", "Options"));
    }

    #[test]
    fn the_per_game_remap_shows_what_is_really_pressed() {
        // a and b swapped: the game's A (south) is pressed with the east button
        let c = card(Layout::Xbox, false, Style::Xbox, &rm(r#"{"a":"b","b":"a"}"#), true);
        assert_eq!((lab(find(&c, "a")), lab(find(&c, "b"))), ("B", "A"));
        assert!(c.needed && c.remapped);
        // the moved-away button is unbound when nothing replaces it
        let u = card(Layout::Xbox, false, Style::PlayStation, &rm(r#"{"a":"x"}"#), true);
        assert_eq!(lab(find(&u, "a")), "-", "a was moved onto x and nothing replaced it");
        assert_eq!(lab(find(&u, "x")), "Square");
        let m = rm(r#"{"x":"a"}"#);
        assert_eq!(pressed_at(&m, Pos::South), Some(Pos::South));
        let moved = rm(r#"{"a":"b","b":"b"}"#);
        assert_eq!(pressed_at(&moved, Pos::South), None);
        assert_eq!(pressed_at(&moved, Pos::East), Some(Pos::East));
        assert_eq!(pressed_at(&moved, Pos::RStick), Some(Pos::RStick));
    }

    #[test]
    fn layouts_come_from_the_database() {
        let d = db();
        let who = |store: &'static str, id: &'static str, title: &'static str| Who { store, game_id: id, native_id: None, title };
        let l = |store, id, title| lookup(d, &who(store, id, title)).and_then(layout_static);
        assert_eq!(l("recomp", "recomp:zelda64", "x"), Some(Layout::N64));
        assert_eq!(l("recomp", "recomp:rl:mkw-recomp", "MKW Recomp"), Some(Layout::Switch));
        assert_eq!(l("recomp", "recomp:soh", "Ship of Harkinian"), Some(Layout::N64));
        assert_eq!(l("recomp", "recomp:perfectdark", "Perfect Dark"), Some(Layout::N64));
        assert_eq!(l("app", "app:dolphin", "Dolphin"), Some(Layout::Gc));
        assert_eq!(l("app", "app:ryujinx", "Ryujinx"), Some(Layout::Switch));
        assert_eq!(l("steam", "steam:1551360", "Forza Horizon 5"), Some(Layout::Xbox));
        assert_eq!(l("steam", "steam:367520", "Hollow Knight"), None);
        assert_eq!(l("gog", "gog:1", "The Legend of Zelda: Breath of the Wild"), Some(Layout::Switch));
        assert!(Layout::parse("gamecube") == Some(Layout::Gc) && Layout::parse("snes").is_none());
    }

    #[test]
    fn a_game_whose_style_obsydyn_writes_shows_that_style() {
        let d = db();
        let w = Who { store: "recomp", game_id: "recomp:rl:mkw-recomp", native_id: Some("rl:mkw-recomp"), title: "MKW Recomp" };
        let e = lookup(d, &w).unwrap();
        assert_eq!(layout_now(e, Style::Xbox, Style::Xbox, true), Some((Layout::Xbox, false)));
        assert_eq!(layout_now(e, Style::Nintendo, Style::Nintendo, true), Some((Layout::Switch, false)));
        assert_eq!(layout_now(e, Style::PlayStation, Style::PlayStation, true), None);
        assert_eq!(layout_now(e, Style::Xbox, Style::PlayStation, false), None);
        let z = lookup(d, &Who { store: "recomp", game_id: "recomp:zelda64", native_id: None, title: "z" }).unwrap();
        assert_eq!(layout_now(z, Style::Nintendo, Style::Nintendo, true), Some((Layout::N64, true)));
        assert_eq!(layout_now(z, Style::Xbox, Style::Xbox, true), Some((Layout::N64, false)));
        assert_eq!(layout_now(z, Style::Nintendo, Style::Nintendo, false), Some((Layout::N64, false)));
    }
}
