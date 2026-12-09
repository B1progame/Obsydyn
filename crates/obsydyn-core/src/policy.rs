//! Pure rules: game sharing, play time limits and profile switching.

use crate::model::SharePolicy;
use std::time::Duration;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DenyReason {
    Blocked,
    LimitReached,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum LaunchDecision {
    Allow,
    /// The owner must confirm, for example with a PIN on the TV.
    NeedApproval,
    Denied(DenyReason),
}

/// The owner always may. Everyone else follows the game's sharing mode.
pub fn can_launch(policy: SharePolicy, requester_is_owner: bool, approved: bool) -> LaunchDecision {
    if requester_is_owner {
        return LaunchDecision::Allow;
    }
    match policy {
        SharePolicy::AlwaysAllow => LaunchDecision::Allow,
        SharePolicy::AskOwner if approved => LaunchDecision::Allow,
        SharePolicy::AskOwner => LaunchDecision::NeedApproval,
        SharePolicy::Block => LaunchDecision::Denied(DenyReason::Blocked),
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum LimitMode {
    WarnOnly,
    WarnThenQuit,
    HardStop,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum LimitState {
    Ok,
    /// Time left. Zero means the limit is used up but this mode never closes the game.
    Warn(Duration),
    /// Ask the game to quit cleanly.
    Quit,
    /// Close the game right away.
    Hard,
}

pub const WARN_BEFORE: Duration = Duration::from_secs(5 * 60);

pub fn check_limit(limit: Option<Duration>, used: Duration, mode: LimitMode) -> LimitState {
    let Some(limit) = limit else { return LimitState::Ok };
    if used >= limit {
        return match mode {
            LimitMode::WarnOnly => LimitState::Warn(Duration::ZERO),
            LimitMode::WarnThenQuit => LimitState::Quit,
            LimitMode::HardStop => LimitState::Hard,
        };
    }
    let left = limit - used;
    if left <= WARN_BEFORE {
        LimitState::Warn(left)
    } else {
        LimitState::Ok
    }
}

/// A used-up limit refuses a new launch, except in warn-only mode.
pub fn limit_blocks_launch(limit: Option<Duration>, used: Duration, mode: LimitMode) -> bool {
    match (limit, mode) {
        (Some(l), LimitMode::WarnThenQuit | LimitMode::HardStop) => used >= l,
        _ => false,
    }
}

/// Switching profile under a running game is blocked unless the user allowed it in Settings.
pub fn can_switch_profile(game_running: bool, allow_switch: bool) -> bool {
    !game_running || allow_switch
}

#[cfg(test)]
mod tests {
    use super::*;

    const M: fn(u64) -> Duration = |m| Duration::from_secs(m * 60);

    #[test]
    fn sharing_is_allowed_by_default() {
        assert_eq!(can_launch(SharePolicy::default(), false, false), LaunchDecision::Allow);
    }

    #[test]
    fn block_refuses_everyone_but_the_owner() {
        assert_eq!(can_launch(SharePolicy::Block, false, false), LaunchDecision::Denied(DenyReason::Blocked));
        assert_eq!(can_launch(SharePolicy::Block, true, false), LaunchDecision::Allow);
    }

    #[test]
    fn ask_owner_needs_approval_then_allows() {
        assert_eq!(can_launch(SharePolicy::AskOwner, false, false), LaunchDecision::NeedApproval);
        assert_eq!(can_launch(SharePolicy::AskOwner, false, true), LaunchDecision::Allow);
    }

    #[test]
    fn no_limit_means_ok() {
        assert_eq!(check_limit(None, M(999), LimitMode::HardStop), LimitState::Ok);
    }

    #[test]
    fn warns_when_five_minutes_are_left() {
        assert_eq!(check_limit(Some(M(60)), M(40), LimitMode::WarnThenQuit), LimitState::Ok);
        assert_eq!(check_limit(Some(M(60)), M(56), LimitMode::WarnThenQuit), LimitState::Warn(M(4)));
    }

    #[test]
    fn used_up_limit_follows_the_mode() {
        assert_eq!(check_limit(Some(M(60)), M(60), LimitMode::WarnThenQuit), LimitState::Quit);
        assert_eq!(check_limit(Some(M(60)), M(61), LimitMode::HardStop), LimitState::Hard);
        assert_eq!(check_limit(Some(M(60)), M(61), LimitMode::WarnOnly), LimitState::Warn(Duration::ZERO));
    }

    #[test]
    fn a_limit_of_zero_refuses_launch_unless_warn_only() {
        assert!(limit_blocks_launch(Some(Duration::ZERO), Duration::ZERO, LimitMode::WarnThenQuit));
        assert!(limit_blocks_launch(Some(M(30)), M(30), LimitMode::HardStop));
        assert!(!limit_blocks_launch(Some(Duration::ZERO), Duration::ZERO, LimitMode::WarnOnly));
        assert!(!limit_blocks_launch(None, M(500), LimitMode::HardStop));
    }

    #[test]
    fn switching_is_blocked_while_a_game_runs_by_default() {
        assert!(!can_switch_profile(true, false));
        assert!(can_switch_profile(true, true));
        assert!(can_switch_profile(false, false));
    }
}
