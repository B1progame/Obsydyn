use std::collections::HashMap;
use std::sync::Mutex;
use thiserror::Error;
use zeroize::Zeroizing;

#[derive(Debug, Error)]
#[error("{0}")]
pub struct StoreError(pub String);

/// Where the device token and the private key live. Implement it on the operating system's
/// credential store; never on a plain file. Values are small (well under 1 KB).
pub trait SecretStore: Send + Sync {
    fn get(&self, name: &str) -> Result<Option<Vec<u8>>, StoreError>;
    fn set(&self, name: &str, value: &[u8]) -> Result<(), StoreError>;
    /// Deleting something that is not there is not an error.
    fn delete(&self, name: &str) -> Result<(), StoreError>;
}

/// Keeps secrets in memory only. For tests: the link is gone when the process ends.
#[derive(Default)]
pub struct MemoryStore(Mutex<HashMap<String, Zeroizing<Vec<u8>>>>);

impl MemoryStore {
    fn map(&self) -> std::sync::MutexGuard<'_, HashMap<String, Zeroizing<Vec<u8>>>> {
        self.0.lock().unwrap_or_else(|e| e.into_inner())
    }
}

impl SecretStore for MemoryStore {
    fn get(&self, name: &str) -> Result<Option<Vec<u8>>, StoreError> {
        Ok(self.map().get(name).map(|v| v.to_vec()))
    }
    fn set(&self, name: &str, value: &[u8]) -> Result<(), StoreError> {
        self.map().insert(name.into(), Zeroizing::new(value.to_vec()));
        Ok(())
    }
    fn delete(&self, name: &str) -> Result<(), StoreError> {
        self.map().remove(name);
        Ok(())
    }
}

/// The two entries this crate uses.
pub(crate) const DEVICE_KEY: &str = "obsydyn-online.device-key";
pub(crate) const SESSION: &str = "obsydyn-online.session";
/// The device id of a session that ended while the server could not say whether the device was removed.
pub(crate) const LOST: &str = "obsydyn-online.lost-device";

/// False once this device was removed from the account: what it kept goes with its key.
pub fn has_device_key(store: &dyn SecretStore) -> bool {
    !matches!(store.get(DEVICE_KEY), Ok(None))
}
