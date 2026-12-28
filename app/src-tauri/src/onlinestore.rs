//! Where the online account's token and private key live: the Windows Credential Manager, or the Linux Secret
//! Service (through `secret-tool`). Only Obsydyn's own entries are ever named, one set per installation and
//! Obsydyn profile. There is no file fallback: without a secure store nothing is linked.

use obsydyn_online::{SecretStore, StoreError};

pub struct OsStore {
    /// `<installation>/p<profile>`
    scope: String,
}

/// The only entries Obsydyn makes per profile (see the obsydyn-online crate).
pub const ENTRIES: [&str; 3] = ["obsydyn-online.device-key", "obsydyn-online.session", "obsydyn-online.lost-device"];

impl OsStore {
    pub fn new(install: &str, profile: i64) -> Self { Self { scope: format!("{install}/p{profile}") } }

    /// Whether secrets can be kept here: writes, reads and removes a test entry of our own.
    pub fn check(&self) -> Result<(), StoreError> {
        let name = "obsydyn-online.check";
        self.set(name, b"ok")?;
        let back = self.get(name);
        let gone = self.delete(name);
        if back?.as_deref() != Some(b"ok".as_slice()) { return Err(StoreError("the secure store did not give the value back".into())) }
        gone
    }

    pub fn forget(&self) { for e in ENTRIES { let _ = self.delete(e); } }
}

#[cfg(windows)]
mod os {
    use super::*;
    use windows_sys::Win32::Foundation::{GetLastError, ERROR_NOT_FOUND};
    use windows_sys::Win32::Security::Credentials::{CredDeleteW, CredFree, CredReadW, CredWriteW, CREDENTIALW, CRED_PERSIST_LOCAL_MACHINE, CRED_TYPE_GENERIC};

    fn wide(s: &str) -> Vec<u16> { s.encode_utf16().chain([0]).collect() }
    fn target(scope: &str, name: &str) -> Vec<u16> { wide(&format!("Obsydyn/{scope}/{name}")) }
    fn failed(what: &str) -> StoreError { StoreError(format!("Credential Manager: {what} failed ({})", unsafe { GetLastError() })) }

    impl SecretStore for OsStore {
        fn get(&self, name: &str) -> Result<Option<Vec<u8>>, StoreError> {
            let t = target(&self.scope, name);
            let mut p: *mut CREDENTIALW = std::ptr::null_mut();
            unsafe {
                if CredReadW(t.as_ptr(), CRED_TYPE_GENERIC, 0, &mut p) == 0 {
                    return if GetLastError() == ERROR_NOT_FOUND { Ok(None) } else { Err(failed("reading")) };
                }
                let c = &*p;
                let v = if c.CredentialBlob.is_null() { Vec::new() } else { std::slice::from_raw_parts(c.CredentialBlob, c.CredentialBlobSize as usize).to_vec() };
                CredFree(p as *const _);
                Ok(Some(v))
            }
        }
        fn set(&self, name: &str, value: &[u8]) -> Result<(), StoreError> {
            let mut t = target(&self.scope, name);
            let mut user = wide("Obsydyn");
            let mut c: CREDENTIALW = unsafe { std::mem::zeroed() };
            c.Type = CRED_TYPE_GENERIC;
            c.TargetName = t.as_mut_ptr();
            c.UserName = user.as_mut_ptr();
            c.CredentialBlobSize = value.len() as u32;
            c.CredentialBlob = value.as_ptr() as *mut u8;
            c.Persist = CRED_PERSIST_LOCAL_MACHINE;
            if unsafe { CredWriteW(&c, 0) } == 0 { return Err(failed("writing")) }
            Ok(())
        }
        fn delete(&self, name: &str) -> Result<(), StoreError> {
            let t = target(&self.scope, name);
            if unsafe { CredDeleteW(t.as_ptr(), CRED_TYPE_GENERIC, 0) } == 0 && unsafe { GetLastError() } != ERROR_NOT_FOUND { return Err(failed("removing")) }
            Ok(())
        }
    }
}

#[cfg(not(windows))]
mod os {
    use super::*;
    use base64::{engine::general_purpose::STANDARD, Engine};
    use std::io::{Read, Write};
    use std::process::Stdio;
    use std::time::{Duration, Instant};

    /// Runs `secret-tool` (on the host in a Flatpak). The value goes in on stdin, never on the command line.
    fn tool(args: &[&str], input: Option<&[u8]>) -> Result<(bool, Vec<u8>, bool), StoreError> {
        let mut cmd = obsydyn_core::host::command("secret-tool");
        cmd.args(args).stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped());
        let mut child = cmd.spawn().map_err(|_| StoreError("secret-tool is not installed".into()))?;
        if let Some(mut pipe) = child.stdin.take() {
            if let Some(v) = input { pipe.write_all(v).map_err(|_| StoreError("secret-tool did not take the value".into()))?; }
        }
        // a locked keyring may ask for its password; give up after a while instead of hanging for ever
        let start = Instant::now();
        let status = loop {
            if let Some(s) = child.try_wait().map_err(|e| StoreError(e.to_string()))? { break s }
            if start.elapsed() > Duration::from_secs(60) { let _ = child.kill(); let _ = child.wait(); return Err(StoreError("the keyring did not answer".into())) }
            std::thread::sleep(Duration::from_millis(30));
        };
        let (mut out, mut errors) = (Vec::new(), Vec::new());
        if let Some(mut o) = child.stdout.take() { let _ = o.read_to_end(&mut out); }
        if let Some(mut e) = child.stderr.take() { let _ = e.read_to_end(&mut errors); }
        Ok((status.success(), out, !errors.is_empty()))
    }

    impl SecretStore for OsStore {
        fn get(&self, name: &str) -> Result<Option<Vec<u8>>, StoreError> {
            let (ok, out, complained) = tool(&["lookup", "application", "dev.obsydyn.app", "scope", &self.scope, "entry", name], None)?;
            if !ok { return if complained { Err(StoreError("the Secret Service is not available".into())) } else { Ok(None) } }
            STANDARD.decode(String::from_utf8_lossy(&out).trim()).map(Some).map_err(|_| StoreError("unreadable keyring entry".into()))
        }
        fn set(&self, name: &str, value: &[u8]) -> Result<(), StoreError> {
            let text = STANDARD.encode(value);
            let (ok, _, _) = tool(&["store", "--label=Obsydyn Online", "application", "dev.obsydyn.app", "scope", &self.scope, "entry", name], Some(text.as_bytes()))?;
            if ok { Ok(()) } else { Err(StoreError("the Secret Service is not available".into())) }
        }
        fn delete(&self, name: &str) -> Result<(), StoreError> {
            let (ok, _, complained) = tool(&["clear", "application", "dev.obsydyn.app", "scope", &self.scope, "entry", name], None)?;
            if !ok && complained { Err(StoreError("the Secret Service is not available".into())) } else { Ok(()) }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Touches the real store of this PC, with a test scope of its own: `cargo test -- --ignored os_store`.
    #[test]
    #[ignore]
    fn os_store_round_trip() {
        let a = OsStore::new("test-installation", 990001);
        let b = OsStore::new("test-installation", 990002);
        a.check().unwrap();
        a.set(ENTRIES[1], b"one").unwrap();
        assert_eq!(a.get(ENTRIES[1]).unwrap().as_deref(), Some(b"one".as_slice()));
        assert_eq!(b.get(ENTRIES[1]).unwrap(), None, "profiles do not share entries");
        a.forget();
        assert_eq!(a.get(ENTRIES[1]).unwrap(), None);
    }
}
