//! "Somebody is calling" as a notification of the system, for the times Obsydyn is not in front (minimised,
//! behind a game). The page decides whether to say it (Do Not Disturb, mutes, a running game); here it is
//! only shown, taken back, and turned into "bring the window up" when answered. It never takes the focus.
//! Nothing about a call is written to a log.

use tauri::{AppHandle, Emitter, Manager};

/// Short, one line, no control characters: what goes into the notification.
fn line(s: &str) -> String { s.chars().filter(|c| !c.is_control()).take(120).collect::<String>().trim().to_string() }

fn in_front(app: &AppHandle) -> bool {
    app.get_webview_window("main").is_some_and(|w| crate::gamebar::focused(&w) && !w.is_minimized().unwrap_or(false))
}

/// The person pressed it: the window comes up, the page shows the ring screen (or the party).
fn answered(app: &AppHandle, party: bool) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
    }
    let _ = app.emit("call-answer", party);
}

#[cfg(windows)]
fn xml(title: &str, button: &str) -> String {
    let esc = |s: &str| s.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;").replace('"', "&quot;").replace('\'', "&apos;");
    // silent: the page plays its own ringing
    format!(r#"<toast scenario="incomingCall" launch="answer"><visual><binding template="ToastGeneric"><text>{}</text><text>Obsydyn</text></binding></visual><actions><action content="{}" arguments="answer" activationType="foreground"/></actions><audio silent="true"/></toast>"#, esc(title), esc(button))
}

#[cfg(windows)]
mod os {
    use super::*;
    use std::sync::Mutex;
    use windows::core::{IInspectable, HSTRING};
    use windows::Data::Xml::Dom::XmlDocument;
    use windows::Foundation::TypedEventHandler;
    use windows::UI::Notifications::{ToastNotification, ToastNotificationManager, ToastNotifier};

    static SHOWN: Mutex<Option<(ToastNotifier, ToastNotification)>> = Mutex::new(None);

    /// Windows shows notifications only for a known app id; an installed Obsydyn has one through its shortcut,
    /// this makes the portable and development builds known too.
    fn register(id: &str) {
        use windows_sys::Win32::System::Registry::{RegSetKeyValueW, HKEY_CURRENT_USER, REG_SZ};
        let wide = |s: &str| s.encode_utf16().chain(std::iter::once(0)).collect::<Vec<u16>>();
        let value = wide("Obsydyn");
        unsafe {
            RegSetKeyValueW(HKEY_CURRENT_USER, wide(&format!("Software\\Classes\\AppUserModelId\\{id}")).as_ptr(),
                wide("DisplayName").as_ptr(), REG_SZ, value.as_ptr().cast(), (value.len() * 2) as u32);
        }
    }

    pub fn show(app: &AppHandle, title: &str, button: &str, party: bool) -> windows::core::Result<()> {
        hide();
        let id = app.config().identifier.clone();
        register(&id);
        let doc = XmlDocument::new()?;
        doc.LoadXml(&HSTRING::from(xml(title, button)))?;
        let toast = ToastNotification::CreateToastNotification(&doc)?;
        let app = app.clone();
        toast.Activated(&TypedEventHandler::<ToastNotification, IInspectable>::new(move |_, _| { answered(&app, party); Ok(()) }))?;
        let notifier = ToastNotificationManager::CreateToastNotifierWithId(&HSTRING::from(id))?;
        notifier.Show(&toast)?;
        *SHOWN.lock().unwrap_or_else(|e| e.into_inner()) = Some((notifier, toast));
        Ok(())
    }

    pub fn hide() {
        if let Some((n, t)) = SHOWN.lock().unwrap_or_else(|e| e.into_inner()).take() { let _ = n.Hide(&t); }
    }
}

/// Linux: the desktop's notification through `notify-send` (with its button where the version has one).
#[cfg(not(windows))]
mod os {
    use super::*;
    use std::io::{BufRead, BufReader};
    use std::process::Stdio;
    use std::sync::Mutex;

    static SHOWN: Mutex<Option<String>> = Mutex::new(None);

    pub fn show(app: &AppHandle, title: &str, button: &str, party: bool) -> std::io::Result<()> {
        hide();
        let mut child = obsydyn_core::host::command("notify-send")
            .args(["-a", "Obsydyn", "-t", "30000", "-p", "-A", &format!("answer={button}"), "Obsydyn", title])
            .stdout(Stdio::piped()).spawn()?;
        let out = child.stdout.take();
        let app = app.clone();
        std::thread::spawn(move || {
            let mut lines = out.map(BufReader::new).into_iter().flat_map(BufRead::lines).map_while(Result::ok);
            *SHOWN.lock().unwrap_or_else(|e| e.into_inner()) = lines.next();
            if lines.next().as_deref() == Some("answer") { answered(&app, party); }
            let _ = child.wait();
        });
        Ok(())
    }

    pub fn hide() {
        let Some(id) = SHOWN.lock().unwrap_or_else(|e| e.into_inner()).take() else { return };
        if id.parse::<u32>().is_err() { return }
        let _ = obsydyn_core::host::command("gdbus").args(["call", "--session", "--dest", "org.freedesktop.Notifications",
            "--object-path", "/org/freedesktop/Notifications", "--method", "org.freedesktop.Notifications.CloseNotification", &id]).status();
    }
}

/// Nothing while Obsydyn is in front (the ring screen is there), nothing for a profile whose chat is off or
/// that the parents locked.
#[tauri::command(async)]
pub fn call_notify(app: AppHandle, title: String, button: String, party: bool) -> Result<(), String> {
    crate::callx::call_allowed(&app)?;
    if !in_front(&app) {
        os::show(&app, &line(&title), &line(&button), party).map_err(|_| "message")?;
    }
    Ok(())
}

#[tauri::command(async)]
pub fn call_unnotify() { os::hide(); }

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_name_stays_text_and_one_short_line() {
        assert_eq!(line("  Ada\n\u{7}B  "), "AdaB");
        assert_eq!(line(&"x".repeat(500)).len(), 120);
        #[cfg(windows)]
        {
            let x = xml("</text><evil a=\"1\">", "Answer");
            assert!(x.contains("&lt;/text&gt;&lt;evil a=&quot;1&quot;&gt;") && !x.contains("<evil"));
            // the system's own XML reader takes it (nothing is shown)
            let doc = windows::Data::Xml::Dom::XmlDocument::new().unwrap();
            doc.LoadXml(&windows::core::HSTRING::from(xml("Ada & <Bo> is calling", "Answer"))).unwrap();
        }
    }
}
