//! Delivery marks aside, what the chat can do beside sending: clear it for yourself, groups, reports, game
//! nights. One command for the page; the test bridge uses the same [`run`].

use obsydyn_online::social::PlanText;
use obsydyn_online::Client;
use serde_json::{json, Value};
use tauri::AppHandle;

use crate::{chatx, onlinex};

/// `child`: a child or guest profile. It may answer a game night, report and leave; it starts no group and
/// proposes no game night here.
pub(crate) fn run(c: &Client, child: bool, what: &str, a: &Value) -> Result<Value, String> {
    let s = |k: &str| a.get(k).and_then(Value::as_str).unwrap_or_default().to_string();
    let list = |k: &str| a.get(k).and_then(Value::as_array).map(|l| l.iter().filter_map(Value::as_str).map(str::to_string).collect::<Vec<_>>()).unwrap_or_default();
    let flag = |k: &str| a.get(k).and_then(Value::as_bool) == Some(true);
    let e = onlinex::code;
    if child && matches!(what, "group_create" | "plan_save" | "plan_cancel") { return Err("child".into()) }
    Ok(match what {
        "clear" => { c.clear_conversation(&s("conv")).map_err(e)?; Value::Null }
        "group_create" => json!(c.create_group(&s("name"), &list("members")).map_err(e)?),
        "group_leave" => { c.leave_group(&s("conv")).map_err(e)?; Value::Null }
        "report_people" => c.report_people().map_err(e)?,
        "report" => {
            let messages: Vec<(i64, bool, String)> = a.get("messages").and_then(Value::as_array).map(|l| l.iter().filter_map(|m| {
                Some((m.get("at")?.as_i64()?, m.get("mine")?.as_bool()?, m.get("text")?.as_str()?.to_string()))
            }).collect()).unwrap_or_default();
            json!(c.report(&s("user"), &s("reason"), &s("note"), &messages, flag("toParent")).map_err(e)?)
        }
        "plans" => json!(c.plans().map_err(e)?),
        "plan_save" => {
            let text = PlanText { title: s("title"), games: list("games"), note: s("note") };
            let id = s("id");
            let at = a.get("at").and_then(Value::as_i64).ok_or("message")?;
            c.save_plan(&s("conv"), flag("group"), &text, at, (!id.is_empty()).then_some(id.as_str())).map_err(e)?;
            Value::Null
        }
        "plan_answer" => { c.answer_plan(&s("id"), &s("conv"), flag("group"), &s("answer")).map_err(e)?; Value::Null }
        "plan_cancel" => { c.cancel_plan(&s("id")).map_err(e)?; Value::Null }
        _ => return Err("message".into()),
    })
}

#[tauri::command(async)]
pub fn chat_social(app: AppHandle, what: String, args: Value) -> Result<Value, String> {
    let (profile, c) = onlinex::chat_client(&app)?;
    if chatx::parents_lock(&c, profile) { return Err("locked".into()) }
    let out = run(&c, onlinex::is_child(&app, profile), &what, &args)?;
    if what == "clear" { crate::handx::cleared(&app, &c, profile, args["conv"].as_str().unwrap_or_default()) }
    if matches!(what.as_str(), "group_create" | "group_leave" | "clear") { onlinex::reload_now(&app, &c, profile); }
    Ok(out)
}
