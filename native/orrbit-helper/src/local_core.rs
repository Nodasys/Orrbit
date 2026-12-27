//! Orrbit's local core: what this computer has seen, readable and searchable
//! at once, even offline.
//!
//! Two in-memory SQLite databases on one connection, each saved as its own
//! encrypted file (AES-256-GCM):
//! - `main`: the search index (FTS5, accents and case ignored);
//! - `cache`: the latest pages of each conversation and the navigation, as the
//!   app last showed them, so it can show them again before the server answers
//!   (or when it cannot be reached).
//!
//! Each is rewritten only when it changed, so opening a conversation never
//! rewrites the search index. The key comes from the app, which keeps it with
//! Windows' own protection (DPAPI); it is passed on stdin, never on the command
//! line. Nothing in plain text ever touches the disk.
//!
//! Protocol: one JSON request per line on stdin, one JSON answer per line on
//! stdout, matched by `id`. Ops: open, index, remove, removeScope, search,
//! clearSearch, clearCache, cacheGet, cachePut, cacheDrop, stats, flush, clear. Closing
//! stdin saves and exits.

use std::fs;
use std::io::{BufRead, Write};
use std::path::{Path, PathBuf};
use std::sync::mpsc::{self, RecvTimeoutError};
use std::time::{Duration, Instant};

use aes_gcm::aead::{Aead, KeyInit};
use aes_gcm::{Aes256Gcm, Key, Nonce};
use rusqlite::{params, Connection, OptionalExtension, MAIN_DB};
use serde::Deserialize;
use serde_json::{json, Value};

const MAGIC: &[u8; 6] = b"ORLX1\0";
const NONCE_LEN: usize = 12;
/// Save at most this often while messages keep coming.
const SAVE_EVERY: Duration = Duration::from_secs(20);
const IDLE_CHECK: Duration = Duration::from_secs(5);
/// Oldest messages go first beyond this; the server still has them.
pub const MAX_MESSAGES: i64 = 250_000;
const MAX_BODY_CHARS: usize = 8_000;
const MAX_QUERY_CHARS: usize = 200;
const MAX_LIMIT: i64 = 100;
/// The cache keeps this much at most (payload bytes); the least recently read go first.
pub const MAX_CACHE_BYTES: i64 = 48 * 1024 * 1024;
/// One cached page (a conversation's latest messages, the channel list…).
pub const MAX_CACHE_ENTRY_BYTES: usize = 4 * 1024 * 1024;
const CACHE_DB: &std::ffi::CStr = c"cache";
/// Snippet markers: control characters that never appear in messages we index.
const MARK_START: &str = "\u{2}";
const MARK_END: &str = "\u{3}";

const SCHEMA: &str = r#"
CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS messages (
  id TEXT PRIMARY KEY,
  scope TEXT NOT NULL,
  scope_id TEXT NOT NULL,
  workspace_id TEXT,
  author_id TEXT,
  author_name TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  body TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS messages_scope ON messages (scope, scope_id, created_at);
CREATE INDEX IF NOT EXISTS messages_age ON messages (created_at);
CREATE VIRTUAL TABLE IF NOT EXISTS messages_fts USING fts5 (
  body, author_name,
  content = 'messages', content_rowid = 'rowid',
  tokenize = 'unicode61 remove_diacritics 2',
  prefix = '2 3'
);
CREATE TRIGGER IF NOT EXISTS messages_ai AFTER INSERT ON messages BEGIN
  INSERT INTO messages_fts (rowid, body, author_name) VALUES (new.rowid, new.body, new.author_name);
END;
CREATE TRIGGER IF NOT EXISTS messages_ad AFTER DELETE ON messages BEGIN
  INSERT INTO messages_fts (messages_fts, rowid, body, author_name)
  VALUES ('delete', old.rowid, old.body, old.author_name);
END;
CREATE TRIGGER IF NOT EXISTS messages_au AFTER UPDATE ON messages BEGIN
  INSERT INTO messages_fts (messages_fts, rowid, body, author_name)
  VALUES ('delete', old.rowid, old.body, old.author_name);
  INSERT INTO messages_fts (rowid, body, author_name) VALUES (new.rowid, new.body, new.author_name);
END;
"#;

const CACHE_SCHEMA: &str = r#"
CREATE TABLE IF NOT EXISTS cache.entries (
  key TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  target_id TEXT NOT NULL,
  workspace_id TEXT,
  updated_at INTEGER NOT NULL,
  used_at INTEGER NOT NULL,
  payload TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS cache.entries_used ON entries (used_at);
"#;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CacheEntry {
    pub key: String,
    pub kind: String,
    pub target_id: String,
    #[serde(default)]
    pub workspace_id: Option<String>,
    /// JSON text, stored as the app gave it.
    pub payload: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IndexedMessage {
    pub id: String,
    pub scope: String,
    pub scope_id: String,
    #[serde(default)]
    pub workspace_id: Option<String>,
    #[serde(default)]
    pub author_id: Option<String>,
    #[serde(default)]
    pub author_name: String,
    /// Milliseconds since 1970.
    pub created_at: i64,
    pub body: String,
}

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct SearchQuery {
    pub q: String,
    #[serde(default)]
    pub scope: Option<String>,
    #[serde(default)]
    pub scope_id: Option<String>,
    #[serde(default)]
    pub workspace_id: Option<String>,
    #[serde(default)]
    pub limit: Option<i64>,
}

pub struct Store {
    conn: Connection,
    file: Option<PathBuf>,
    cipher: Option<Aes256Gcm>,
    dirty: bool,
    cache_dirty: bool,
    saved_at: Instant,
}

/// "navigation:workspaces", "messages:channel:<id>"…: letters, digits and : _ -.
fn valid_cache_key(value: &str) -> bool {
    !value.is_empty()
        && value.len() <= 160
        && value
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b':' | b'-' | b'_'))
}

fn now_ms() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

/// Where the cache of an index file lives: `index-x.bin` → `index-x.cache.bin`.
pub fn cache_file_of(file: &Path) -> PathBuf {
    file.with_extension("cache.bin")
}

/// Reads one encrypted database file into `schema`. False: unreadable (set aside).
fn load_into(
    conn: &mut Connection,
    schema: &std::ffi::CStr,
    file: &Path,
    cipher: &Aes256Gcm,
) -> Result<bool, String> {
    let readable = match fs::read(file) {
        Ok(bytes) => match decrypt(cipher, &bytes) {
            Some(plain) => {
                let size = plain.len();
                conn.deserialize_read_exact(schema, plain.as_slice(), size, false)
                    .is_ok()
            }
            None => false,
        },
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(true),
        Err(error) => return Err(error.to_string()),
    };
    if !readable {
        let _ = fs::rename(file, file.with_extension("unreadable"));
    }
    Ok(readable)
}

fn write_sealed(file: &Path, cipher: &Aes256Gcm, plain: &[u8]) -> Result<(), String> {
    let sealed = encrypt(cipher, plain)?;
    let temporary = file.with_extension("tmp");
    if let Some(parent) = file.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    fs::write(&temporary, sealed).map_err(|e| e.to_string())?;
    fs::rename(&temporary, file).map_err(|e| e.to_string())
}

fn remove_if_present(file: &Path) -> Result<(), String> {
    match fs::remove_file(file) {
        Ok(()) => Ok(()),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(error) => Err(error.to_string()),
    }
}

fn valid_id(value: &str) -> bool {
    !value.is_empty()
        && value.len() <= 64
        && value
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

fn valid_scope(value: &str) -> bool {
    matches!(value, "channel" | "dm" | "thread")
}

/// What people type → an FTS5 query: every word must match, as a word start.
/// Quotes are doubled so nothing typed can become FTS5 syntax.
pub fn fts_query(input: &str) -> Option<String> {
    let words: Vec<String> = input
        .chars()
        .take(MAX_QUERY_CHARS)
        .collect::<String>()
        .split(|c: char| !c.is_alphanumeric() && c != '\'' && c != '-' && c != '_')
        .map(|word| word.trim_matches(|c| c == '\'' || c == '-' || c == '_'))
        .filter(|word| !word.is_empty())
        .take(12)
        .map(|word| format!("\"{}\"*", word.replace('"', "\"\"")))
        .collect();
    if words.is_empty() {
        None
    } else {
        Some(words.join(" "))
    }
}

impl Store {
    #[cfg(test)]
    pub fn in_memory() -> rusqlite::Result<Self> {
        let conn = Connection::open_in_memory()?;
        conn.execute_batch(SCHEMA)?;
        conn.execute_batch("ATTACH DATABASE ':memory:' AS cache;")?;
        conn.execute_batch(CACHE_SCHEMA)?;
        Ok(Self {
            conn,
            file: None,
            cipher: None,
            dirty: false,
            cache_dirty: false,
            saved_at: Instant::now(),
        })
    }

    /// Opens `file` with `key`. A file that cannot be read with this key is
    /// set aside and a fresh index starts (it is only a cache): `reset` says so.
    pub fn open(file: &Path, key: &[u8; 32]) -> Result<(Self, bool), String> {
        let cipher = Aes256Gcm::new(Key::<Aes256Gcm>::from_slice(key));
        let mut conn = Connection::open_in_memory().map_err(|e| e.to_string())?;
        let mut reset = !load_into(&mut conn, MAIN_DB, file, &cipher)?;
        if reset {
            // A failed load can leave the database unusable: start clean.
            conn = Connection::open_in_memory().map_err(|e| e.to_string())?;
        }
        conn.execute_batch(SCHEMA).map_err(|e| e.to_string())?;
        conn.execute_batch("ATTACH DATABASE ':memory:' AS cache;")
            .map_err(|e| e.to_string())?;
        let cache_file = cache_file_of(file);
        if !load_into(&mut conn, CACHE_DB, &cache_file, &cipher)? {
            reset = true;
            conn.execute_batch("DETACH DATABASE cache; ATTACH DATABASE ':memory:' AS cache;")
                .map_err(|e| e.to_string())?;
        }
        conn.execute_batch(CACHE_SCHEMA)
            .map_err(|e| e.to_string())?;
        Ok((
            Self {
                conn,
                file: Some(file.to_path_buf()),
                cipher: Some(cipher),
                dirty: reset,
                cache_dirty: reset,
                saved_at: Instant::now(),
            },
            reset,
        ))
    }

    /// The cached page under `key` (JSON text), marked as just read.
    pub fn cache_get(&mut self, key: &str) -> rusqlite::Result<Option<(String, i64)>> {
        if !valid_cache_key(key) {
            return Ok(None);
        }
        let found = self
            .conn
            .query_row(
                "SELECT payload, updated_at FROM cache.entries WHERE key = ?1",
                [key],
                |row| Ok((row.get::<_, String>(0)?, row.get::<_, i64>(1)?)),
            )
            .optional()?;
        if found.is_some() {
            // Only for eviction order: not worth rewriting the file for.
            self.conn.execute(
                "UPDATE cache.entries SET used_at = ?2 WHERE key = ?1",
                params![key, now_ms()],
            )?;
        }
        Ok(found)
    }

    /// Stores a page. Unchanged pages change nothing (and are not saved again).
    pub fn cache_put(&mut self, entry: &CacheEntry) -> Result<bool, String> {
        if !valid_cache_key(&entry.key)
            || !matches!(entry.kind.as_str(), "channel" | "dm")
            || !valid_id(&entry.target_id)
        {
            return Err("invalid cache entry".into());
        }
        if entry.payload.len() > MAX_CACHE_ENTRY_BYTES {
            return Err("cache entry is too large".into());
        }
        serde_json::from_str::<Value>(&entry.payload).map_err(|_| "payload is not JSON")?;
        let workspace = entry.workspace_id.as_deref().filter(|id| valid_id(id));
        let now = now_ms();
        let changed = self
            .conn
            .execute(
                "INSERT INTO cache.entries (key, kind, target_id, workspace_id, updated_at, used_at, payload)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?5, ?6)
                 ON CONFLICT (key) DO UPDATE SET
                   kind = excluded.kind, target_id = excluded.target_id,
                   workspace_id = excluded.workspace_id, updated_at = excluded.updated_at,
                   used_at = excluded.used_at, payload = excluded.payload
                 WHERE payload IS NOT excluded.payload",
                params![entry.key, entry.kind, entry.target_id, workspace, now, entry.payload],
            )
            .map_err(|e| e.to_string())?;
        if changed > 0 {
            self.cache_dirty = true;
            self.evict_cache().map_err(|e| e.to_string())?;
        }
        Ok(changed > 0)
    }

    fn evict_cache(&mut self) -> rusqlite::Result<()> {
        let total: i64 = self.conn.query_row(
            "SELECT coalesce(sum(length(payload)), 0) FROM cache.entries",
            [],
            |row| row.get(0),
        )?;
        if total <= MAX_CACHE_BYTES {
            return Ok(());
        }
        // Least recently read first, until the rest fits.
        self.conn.execute(
            "DELETE FROM cache.entries WHERE key IN (
               SELECT key FROM (
                 SELECT key, sum(length(payload)) OVER (ORDER BY used_at DESC, key) AS kept
                 FROM cache.entries
               ) WHERE kept > ?1
             )",
            [MAX_CACHE_BYTES],
        )?;
        Ok(())
    }

    pub fn cache_drop(&mut self, keys: &[String]) -> rusqlite::Result<usize> {
        let mut dropped = 0;
        for key in keys {
            dropped += self
                .conn
                .execute("DELETE FROM cache.entries WHERE key = ?1", [key])?;
        }
        self.cache_dirty |= dropped > 0;
        Ok(dropped)
    }

    pub fn index(&mut self, messages: &[IndexedMessage]) -> rusqlite::Result<usize> {
        let tx = self.conn.transaction()?;
        let mut stored = 0;
        {
            let mut upsert = tx.prepare_cached(
                "INSERT INTO messages (id, scope, scope_id, workspace_id, author_id, author_name, created_at, body)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
                 ON CONFLICT (id) DO UPDATE SET
                   body = excluded.body, author_name = excluded.author_name
                 WHERE body IS NOT excluded.body OR author_name IS NOT excluded.author_name",
            )?;
            for message in messages {
                let body: String = message.body.chars().take(MAX_BODY_CHARS).collect();
                if !valid_id(&message.id)
                    || !valid_scope(&message.scope)
                    || !valid_id(&message.scope_id)
                    || body.trim().is_empty()
                {
                    continue;
                }
                let workspace = message.workspace_id.as_deref().filter(|id| valid_id(id));
                let author = message.author_id.as_deref().filter(|id| valid_id(id));
                let name: String = message.author_name.chars().take(100).collect();
                stored += upsert.execute(params![
                    message.id,
                    message.scope,
                    message.scope_id,
                    workspace,
                    author,
                    name,
                    message.created_at,
                    body
                ])?;
            }
        }
        tx.commit()?;
        if stored > 0 {
            self.dirty = true;
            self.prune()?;
        }
        Ok(stored)
    }

    fn prune(&mut self) -> rusqlite::Result<()> {
        let count: i64 = self
            .conn
            .query_row("SELECT count(*) FROM messages", [], |row| row.get(0))?;
        if count > MAX_MESSAGES {
            self.conn.execute(
                "DELETE FROM messages WHERE rowid IN (SELECT rowid FROM messages ORDER BY created_at LIMIT ?1)",
                [count - MAX_MESSAGES],
            )?;
        }
        Ok(())
    }

    pub fn remove(&mut self, ids: &[String]) -> rusqlite::Result<usize> {
        let tx = self.conn.transaction()?;
        let mut removed = 0;
        {
            let mut delete = tx.prepare_cached("DELETE FROM messages WHERE id = ?1")?;
            for id in ids {
                removed += delete.execute([id])?;
            }
        }
        tx.commit()?;
        self.dirty |= removed > 0;
        Ok(removed)
    }

    pub fn remove_scope(&mut self, scope: &str, scope_id: &str) -> rusqlite::Result<usize> {
        let removed = self.conn.execute(
            "DELETE FROM messages WHERE scope = ?1 AND scope_id = ?2",
            [scope, scope_id],
        )?;
        self.dirty |= removed > 0;
        Ok(removed)
    }

    pub fn search(&self, query: &SearchQuery) -> rusqlite::Result<Vec<Value>> {
        let Some(fts) = fts_query(&query.q) else {
            return Ok(Vec::new());
        };
        let limit = query.limit.unwrap_or(20).clamp(1, MAX_LIMIT);
        // Best matches first; among equals, the most recent.
        let mut statement = self.conn.prepare_cached(
            "SELECT m.id, m.scope, m.scope_id, m.workspace_id, m.author_id, m.author_name, m.created_at,
                    snippet(messages_fts, 0, ?2, ?3, '…', 14)
             FROM messages_fts
             JOIN messages m ON m.rowid = messages_fts.rowid
             WHERE messages_fts MATCH ?1
               AND (?4 IS NULL OR m.scope = ?4)
               AND (?5 IS NULL OR m.scope_id = ?5)
               AND (?6 IS NULL OR m.workspace_id = ?6)
             ORDER BY bm25(messages_fts, 1.0, 0.4) - (m.created_at / 86400000.0) * 0.002, m.created_at DESC
             LIMIT ?7",
        )?;
        let rows = statement.query_map(
            params![
                fts,
                MARK_START,
                MARK_END,
                query.scope,
                query.scope_id,
                query.workspace_id,
                limit
            ],
            |row| {
                Ok(json!({
                    "id": row.get::<_, String>(0)?,
                    "scope": row.get::<_, String>(1)?,
                    "scopeId": row.get::<_, String>(2)?,
                    "workspaceId": row.get::<_, Option<String>>(3)?,
                    "authorId": row.get::<_, Option<String>>(4)?,
                    "authorName": row.get::<_, String>(5)?,
                    "createdAt": row.get::<_, i64>(6)?,
                    "snippet": row.get::<_, String>(7)?,
                }))
            },
        )?;
        rows.collect()
    }

    pub fn stats(&self) -> rusqlite::Result<Value> {
        let messages: i64 = self
            .conn
            .query_row("SELECT count(*) FROM messages", [], |row| row.get(0))?;
        let conversations: i64 = self.conn.query_row(
            "SELECT count(*) FROM (SELECT DISTINCT scope, scope_id FROM messages)",
            [],
            |row| row.get(0),
        )?;
        let pages: i64 = self
            .conn
            .query_row("PRAGMA page_count", [], |row| row.get(0))?;
        let page_size: i64 = self
            .conn
            .query_row("PRAGMA page_size", [], |row| row.get(0))?;
        let (cache_entries, cache_bytes): (i64, i64) = self.conn.query_row(
            "SELECT count(*), coalesce(sum(length(payload)), 0) FROM cache.entries",
            [],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )?;
        Ok(json!({
            "messages": messages,
            "conversations": conversations,
            "bytes": pages * page_size,
            "cacheEntries": cache_entries,
            "cacheBytes": cache_bytes,
        }))
    }

    /// Forgets the search index (local search switched off). The cache stays.
    pub fn clear_search(&mut self) -> Result<(), String> {
        self.conn
            .execute_batch("DELETE FROM messages; INSERT INTO messages_fts (messages_fts) VALUES ('rebuild'); VACUUM main;")
            .map_err(|e| e.to_string())?;
        if let Some(file) = &self.file {
            remove_if_present(file)?;
        }
        self.dirty = false;
        Ok(())
    }

    /// Forgets the kept pages. The search index stays.
    pub fn clear_cache(&mut self) -> Result<(), String> {
        self.conn
            .execute_batch("DELETE FROM cache.entries; VACUUM cache;")
            .map_err(|e| e.to_string())?;
        if let Some(file) = &self.file {
            remove_if_present(&cache_file_of(file))?;
        }
        self.cache_dirty = false;
        Ok(())
    }

    /// Forgets everything: the index and the cache.
    pub fn clear(&mut self) -> Result<(), String> {
        self.clear_search()?;
        self.clear_cache()
    }

    /// Writes whichever encrypted file changed (both with `force`).
    pub fn save(&mut self, force: bool) -> Result<bool, String> {
        let (Some(file), Some(cipher)) = (self.file.clone(), self.cipher.clone()) else {
            return Ok(false);
        };
        let mut saved = false;
        if self.dirty || force {
            let plain = self.conn.serialize(MAIN_DB).map_err(|e| e.to_string())?;
            write_sealed(&file, &cipher, &plain)?;
            self.dirty = false;
            saved = true;
        }
        if self.cache_dirty || force {
            let plain = self.conn.serialize(CACHE_DB).map_err(|e| e.to_string())?;
            write_sealed(&cache_file_of(&file), &cipher, &plain)?;
            self.cache_dirty = false;
            saved = true;
        }
        if saved {
            self.saved_at = Instant::now();
        }
        Ok(saved)
    }

    fn unsaved(&self) -> bool {
        self.dirty || self.cache_dirty
    }
}

fn encrypt(cipher: &Aes256Gcm, plain: &[u8]) -> Result<Vec<u8>, String> {
    let mut nonce = [0u8; NONCE_LEN];
    getrandom::getrandom(&mut nonce).map_err(|e| e.to_string())?;
    let sealed = cipher
        .encrypt(Nonce::from_slice(&nonce), plain)
        .map_err(|_| "encryption failed".to_string())?;
    let mut out = Vec::with_capacity(MAGIC.len() + NONCE_LEN + sealed.len());
    out.extend_from_slice(MAGIC);
    out.extend_from_slice(&nonce);
    out.extend_from_slice(&sealed);
    Ok(out)
}

fn decrypt(cipher: &Aes256Gcm, bytes: &[u8]) -> Option<Vec<u8>> {
    let body = bytes.strip_prefix(MAGIC.as_slice())?;
    if body.len() < NONCE_LEN {
        return None;
    }
    let (nonce, sealed) = body.split_at(NONCE_LEN);
    cipher.decrypt(Nonce::from_slice(nonce), sealed).ok()
}

fn parse_key(hex: &str) -> Option<[u8; 32]> {
    if hex.len() != 64 {
        return None;
    }
    let mut key = [0u8; 32];
    for (index, byte) in key.iter_mut().enumerate() {
        *byte = u8::from_str_radix(hex.get(index * 2..index * 2 + 2)?, 16).ok()?;
    }
    Some(key)
}

fn answer(id: &Value, result: Result<Value, String>) {
    let line = match result {
        Ok(mut value) => {
            if let Value::Object(map) = &mut value {
                map.insert("id".into(), id.clone());
                map.insert("ok".into(), Value::Bool(true));
            }
            value
        }
        Err(error) => json!({ "id": id, "ok": false, "error": error }),
    };
    let mut out = std::io::stdout().lock();
    let _ = writeln!(out, "{line}");
    let _ = out.flush();
}

fn handle(store: &mut Option<Store>, request: &Value) -> Result<Value, String> {
    let op = request["op"].as_str().unwrap_or_default();
    if op == "open" {
        let path = request["path"].as_str().ok_or("path is required")?;
        let key = parse_key(request["key"].as_str().unwrap_or_default())
            .ok_or("key must be 64 hex characters")?;
        if let Some(previous) = store.as_mut() {
            previous.save(false)?;
        }
        let (opened, reset) = Store::open(Path::new(path), &key)?;
        let stats = opened.stats().map_err(|e| e.to_string())?;
        *store = Some(opened);
        return Ok(json!({ "reset": reset, "stats": stats }));
    }
    let store = store.as_mut().ok_or("no index is open")?;
    match op {
        "index" => {
            let messages: Vec<IndexedMessage> =
                serde_json::from_value(request["messages"].clone()).map_err(|e| e.to_string())?;
            let stored = store.index(&messages).map_err(|e| e.to_string())?;
            Ok(json!({ "stored": stored }))
        }
        "remove" => {
            let ids: Vec<String> =
                serde_json::from_value(request["ids"].clone()).map_err(|e| e.to_string())?;
            let removed = store.remove(&ids).map_err(|e| e.to_string())?;
            Ok(json!({ "removed": removed }))
        }
        "removeScope" => {
            let scope = request["scope"].as_str().unwrap_or_default();
            let scope_id = request["scopeId"].as_str().unwrap_or_default();
            let removed = store
                .remove_scope(scope, scope_id)
                .map_err(|e| e.to_string())?;
            Ok(json!({ "removed": removed }))
        }
        "search" => {
            let started = Instant::now();
            let query: SearchQuery =
                serde_json::from_value(request["query"].clone()).map_err(|e| e.to_string())?;
            let hits = store.search(&query).map_err(|e| e.to_string())?;
            Ok(json!({ "hits": hits, "tookMs": started.elapsed().as_secs_f64() * 1000.0 }))
        }
        "clearSearch" => {
            store.clear_search()?;
            Ok(json!({}))
        }
        "clearCache" => {
            store.clear_cache()?;
            Ok(json!({}))
        }
        "cacheGet" => {
            let key = request["key"].as_str().unwrap_or_default();
            Ok(match store.cache_get(key).map_err(|e| e.to_string())? {
                Some((payload, updated_at)) => json!({ "payload": payload, "updatedAt": updated_at }),
                None => json!({ "payload": null }),
            })
        }
        "cachePut" => {
            let entry: CacheEntry =
                serde_json::from_value(request["entry"].clone()).map_err(|e| e.to_string())?;
            Ok(json!({ "changed": store.cache_put(&entry)? }))
        }
        "cacheDrop" => {
            let keys: Vec<String> =
                serde_json::from_value(request["keys"].clone()).map_err(|e| e.to_string())?;
            let dropped = store.cache_drop(&keys).map_err(|e| e.to_string())?;
            Ok(json!({ "dropped": dropped }))
        }
        "stats" => store.stats().map_err(|e| e.to_string()),
        "flush" => Ok(json!({ "saved": store.save(false)? })),
        "clear" => {
            store.clear()?;
            Ok(json!({}))
        }
        _ => Err(format!("unknown op {op:?}")),
    }
}

pub fn run() -> i32 {
    let (tx, rx) = mpsc::channel::<String>();
    std::thread::spawn(move || {
        for line in std::io::stdin().lock().lines() {
            let Ok(line) = line else { break };
            if tx.send(line).is_err() {
                break;
            }
        }
    });

    let mut store: Option<Store> = None;
    loop {
        match rx.recv_timeout(IDLE_CHECK) {
            Ok(line) => {
                let request: Value = match serde_json::from_str(&line) {
                    Ok(value) => value,
                    Err(error) => {
                        answer(&Value::Null, Err(format!("bad request: {error}")));
                        continue;
                    }
                };
                let result = handle(&mut store, &request);
                answer(&request["id"], result);
            }
            Err(RecvTimeoutError::Timeout) => {}
            // stdin closed: the app quit (or crashed). Save and go.
            Err(RecvTimeoutError::Disconnected) => break,
        }
        if let Some(open) = store.as_mut() {
            if open.unsaved() && open.saved_at.elapsed() >= SAVE_EVERY {
                if let Err(error) = open.save(false) {
                    eprintln!("save failed: {error}");
                }
            }
        }
    }
    if let Some(open) = store.as_mut() {
        if let Err(error) = open.save(false) {
            eprintln!("save failed: {error}");
            return 1;
        }
    }
    0
}

#[cfg(test)]
mod tests {
    use super::*;

    fn message(id: &str, scope_id: &str, at: i64, body: &str) -> IndexedMessage {
        IndexedMessage {
            id: id.into(),
            scope: "channel".into(),
            scope_id: scope_id.into(),
            workspace_id: Some("w1".into()),
            author_id: Some("u1".into()),
            author_name: "Alex Martin".into(),
            created_at: at,
            body: body.into(),
        }
    }

    fn search(store: &Store, q: &str) -> Vec<String> {
        store
            .search(&SearchQuery {
                q: q.into(),
                ..Default::default()
            })
            .unwrap()
            .into_iter()
            .map(|hit| hit["id"].as_str().unwrap().to_string())
            .collect()
    }

    #[test]
    fn queries_cannot_inject_fts_syntax() {
        assert_eq!(fts_query("hello world").unwrap(), "\"hello\"* \"world\"*");
        assert_eq!(
            fts_query("a\"b OR c*").unwrap(),
            "\"a\"* \"b\"* \"OR\"* \"c\"*"
        );
        assert_eq!(fts_query("  ;; ** "), None);
        assert_eq!(fts_query("l'été").unwrap(), "\"l'été\"*");
    }

    #[test]
    fn finds_words_ignoring_accents_case_and_word_endings() {
        let mut store = Store::in_memory().unwrap();
        store
            .index(&[
                message("m1", "c1", 1, "On se retrouve à la Fête de la musique ?"),
                message("m2", "c1", 2, "Le déploiement de la 0.4.4 est prêt"),
                message("m3", "c2", 3, "Rien à voir"),
            ])
            .unwrap();
        assert_eq!(search(&store, "fete"), vec!["m1"]);
        assert_eq!(search(&store, "DEPLOI"), vec!["m2"]);
        assert_eq!(search(&store, "pret deploiement"), vec!["m2"]);
        assert!(search(&store, "absent").is_empty());
        let hit = &store
            .search(&SearchQuery {
                q: "musique".into(),
                ..Default::default()
            })
            .unwrap()[0];
        assert!(hit["snippet"]
            .as_str()
            .unwrap()
            .contains("\u{2}musique\u{3}"));
    }

    #[test]
    fn edits_deletes_and_filters_keep_the_index_true() {
        let mut store = Store::in_memory().unwrap();
        store
            .index(&[message("m1", "c1", 1, "premier jet")])
            .unwrap();
        store
            .index(&[message("m1", "c1", 1, "version corrigée")])
            .unwrap();
        assert!(search(&store, "jet").is_empty());
        assert_eq!(search(&store, "corrigee"), vec!["m1"]);
        store
            .index(&[message("m2", "c2", 2, "version deux")])
            .unwrap();
        let only_c2 = store
            .search(&SearchQuery {
                q: "version".into(),
                scope_id: Some("c2".into()),
                ..Default::default()
            })
            .unwrap();
        assert_eq!(only_c2.len(), 1);
        store.remove(&["m1".into()]).unwrap();
        assert_eq!(search(&store, "version"), vec!["m2"]);
        store.remove_scope("channel", "c2").unwrap();
        assert!(search(&store, "version").is_empty());
    }

    #[test]
    fn junk_is_not_indexed() {
        let mut store = Store::in_memory().unwrap();
        let mut bad_scope = message("m1", "c1", 1, "texte");
        bad_scope.scope = "elsewhere".into();
        let stored = store
            .index(&[
                bad_scope,
                message("bad id!", "c1", 1, "texte"),
                message("m3", "c1", 1, "   "),
            ])
            .unwrap();
        assert_eq!(stored, 0);
    }

    #[test]
    fn the_saved_file_is_encrypted_and_reopens_only_with_its_key() {
        let dir = std::env::temp_dir().join(format!("orrbit-core-test-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        let file = dir.join("index.bin");
        let key = [7u8; 32];
        {
            let (mut store, reset) = Store::open(&file, &key).unwrap();
            assert!(!reset);
            store
                .index(&[message("m1", "c1", 1, "mot de passe du wifi: soleil")])
                .unwrap();
            assert!(store.save(false).unwrap());
        }
        let raw = fs::read(&file).unwrap();
        assert!(raw.starts_with(MAGIC));
        assert!(
            !raw.windows(6).any(|part| part == b"soleil"),
            "no plain text on disk"
        );

        let (store, reset) = Store::open(&file, &key).unwrap();
        assert!(!reset);
        assert_eq!(search(&store, "soleil"), vec!["m1"]);

        let (store, reset) = Store::open(&file, &[8u8; 32]).unwrap();
        assert!(reset, "a wrong key starts over instead of failing");
        assert!(search(&store, "soleil").is_empty());
        assert!(
            file.with_extension("unreadable").exists(),
            "the old file is set aside"
        );
        let _ = fs::remove_dir_all(&dir);
    }

    fn entry(key: &str, payload: &str) -> CacheEntry {
        CacheEntry {
            key: key.into(),
            kind: "channel".into(),
            target_id: "c1".into(),
            workspace_id: Some("w1".into()),
            payload: payload.into(),
        }
    }

    #[test]
    fn the_cache_keeps_pages_and_refuses_junk() {
        let mut store = Store::in_memory().unwrap();
        assert!(store.cache_put(&entry("messages:channel:c1", r#"[{"id":"m1"}]"#)).unwrap());
        assert!(
            !store.cache_put(&entry("messages:channel:c1", r#"[{"id":"m1"}]"#)).unwrap(),
            "the same page twice changes nothing"
        );
        let (payload, _) = store.cache_get("messages:channel:c1").unwrap().unwrap();
        assert_eq!(payload, r#"[{"id":"m1"}]"#);
        assert!(store.cache_get("messages:channel:missing").unwrap().is_none());
        assert!(store.cache_get("../../etc").unwrap().is_none());

        assert!(store.cache_put(&entry("bad key!", "[]")).is_err());
        assert!(store.cache_put(&entry("messages:channel:c1", "not json")).is_err());
        let mut wrong_kind = entry("k", "[]");
        wrong_kind.kind = "thread".into();
        assert!(store.cache_put(&wrong_kind).is_err());
        let huge = format!("\"{}\"", "x".repeat(MAX_CACHE_ENTRY_BYTES));
        assert!(store.cache_put(&entry("k", &huge)).is_err());

        assert_eq!(store.cache_drop(&["messages:channel:c1".into()]).unwrap(), 1);
        assert!(store.cache_get("messages:channel:c1").unwrap().is_none());
    }

    #[test]
    fn the_cache_forgets_the_least_recently_read_pages_first() {
        let mut store = Store::in_memory().unwrap();
        let page = format!("\"{}\"", "x".repeat(3 * 1024 * 1024));
        // As many pages as fit, so the next one has to push something out.
        let pages = (MAX_CACHE_BYTES / page.len() as i64) as usize;
        for index in 0..pages {
            store.cache_put(&entry(&format!("p{index}"), &page)).unwrap();
            // Distinct read times, oldest first.
            store
                .conn
                .execute(
                    "UPDATE cache.entries SET used_at = ?2 WHERE key = ?1",
                    params![format!("p{index}"), index as i64],
                )
                .unwrap();
        }
        // p0 is read again: it becomes the most recent.
        store
            .conn
            .execute("UPDATE cache.entries SET used_at = 1000000 WHERE key = 'p0'", [])
            .unwrap();
        store.cache_put(&entry("new", &page)).unwrap();
        let total: i64 = store
            .conn
            .query_row("SELECT sum(length(payload)) FROM cache.entries", [], |r| r.get(0))
            .unwrap();
        assert!(total <= MAX_CACHE_BYTES);
        assert!(store.cache_get("new").unwrap().is_some());
        assert!(store.cache_get("p0").unwrap().is_some(), "recently read survives");
        assert!(store.cache_get("p1").unwrap().is_none(), "least recently read goes");
    }

    #[test]
    fn the_cache_is_saved_encrypted_on_its_own() {
        let dir = std::env::temp_dir().join(format!("orrbit-cache-test-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        let file = dir.join("index.bin");
        let key = [9u8; 32];
        {
            let (mut store, _) = Store::open(&file, &key).unwrap();
            store
                .cache_put(&entry("messages:channel:c1", r#"[{"body":"rendez-vous au phare"}]"#))
                .unwrap();
            assert!(store.save(false).unwrap());
            assert!(!file.exists(), "an untouched search index is not rewritten");
            store.cache_get("messages:channel:c1").unwrap();
            assert!(!store.save(false).unwrap(), "reading does not rewrite anything");
        }
        let raw = fs::read(cache_file_of(&file)).unwrap();
        assert!(raw.starts_with(MAGIC));
        assert!(!raw.windows(5).any(|part| part == b"phare"), "no plain text on disk");

        let (mut store, reset) = Store::open(&file, &key).unwrap();
        assert!(!reset);
        let (payload, _) = store.cache_get("messages:channel:c1").unwrap().unwrap();
        assert!(payload.contains("phare"));

        store.clear_search().unwrap();
        assert!(store.cache_get("messages:channel:c1").unwrap().is_some(), "search off keeps the cache");
        store.clear().unwrap();
        assert!(store.cache_get("messages:channel:c1").unwrap().is_none());
        assert!(!cache_file_of(&file).exists());

        fs::write(cache_file_of(&file), b"ORLX1\0garbage").unwrap();
        let (mut store, reset) = Store::open(&file, &[9u8; 32]).unwrap();
        assert!(reset, "an unreadable cache starts over");
        assert!(store.cache_put(&entry("k", "[]")).unwrap(), "and works");
        let _ = fs::remove_dir_all(&dir);
    }
}
