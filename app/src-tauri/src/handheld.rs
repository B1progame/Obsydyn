//! Handheld help on top of what startx.rs finds (the model and the battery): the power levels a game can run at,
//! what each level usually means in watts on that device, and when to suggest the saver level.
//! The levels are Obsydyn's three power profiles (perf.rs: Windows power plans, Linux power-profiles-daemon).
//! Chip power limits (TDP registers) are never written: the watts here are only a guide for the person.
use serde::Serialize;

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Level {
    /// "saver", "balanced" or "performance": the value perf.rs stores per game
    pub id: &'static str,
    /// the usual power limit of this level on the device, in watts (low, high)
    pub watts: (u8, u8),
}

/// The three levels with the watts that are usual for this model. An unknown model gets none (an ordinary PC).
pub fn levels(model: &str) -> Vec<Level> {
    let w = match model {
        "Steam Deck" => [(4, 7), (8, 11), (12, 15)],
        "ROG Ally" => [(9, 13), (15, 20), (25, 30)],
        "Legion Go" => [(8, 12), (15, 20), (25, 30)],
        _ => return vec![],
    };
    ["saver", "balanced", "performance"].iter().zip(w).map(|(id, watts)| Level { id, watts }).collect()
}

/// When the saver level is worth suggesting: the battery runs low and the PC is not charging. Never when it is
/// already on the saver level.
pub fn suggest_saver(level: &str, pct: u8, charging: bool) -> bool { !charging && pct <= 25 && level != "saver" }

/// How long the battery lasts at a level, in minutes, from its drain in percent per hour (from the history of plays).
pub fn hours_left(pct: u8, drain_per_hour: f32) -> Option<f32> {
    (drain_per_hour >= 1.0).then(|| (pct as f32 / drain_per_hour * 10.0).round() / 10.0)
}

#[tauri::command(async)]
pub fn handheld_levels(model: String) -> Vec<Level> { levels(&model) }

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn each_handheld_has_three_rising_levels() {
        for m in ["Steam Deck", "ROG Ally", "Legion Go"] {
            let l = levels(m);
            assert_eq!(l.iter().map(|x| x.id).collect::<Vec<_>>(), vec!["saver", "balanced", "performance"]);
            assert!(l[0].watts.1 < l[1].watts.1 && l[1].watts.1 < l[2].watts.1, "{m}");
            assert!(l.iter().all(|x| x.watts.0 <= x.watts.1));
        }
        assert!(levels("").is_empty() && levels("Desktop").is_empty());
        assert!(levels("Steam Deck")[2].watts.1 <= 15, "the Deck stops at 15 W");
    }

    #[test]
    fn the_saver_is_suggested_only_when_it_helps() {
        assert!(suggest_saver("balanced", 20, false));
        assert!(!suggest_saver("saver", 20, false));
        assert!(!suggest_saver("balanced", 20, true));
        assert!(!suggest_saver("balanced", 80, false));
    }

    #[test]
    fn battery_time_from_the_drain() {
        assert_eq!(hours_left(60, 30.0), Some(2.0));
        assert_eq!(hours_left(60, 0.0), None);
    }
}
