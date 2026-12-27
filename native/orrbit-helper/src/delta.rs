//! Delta updates: only the parts of the app that changed are downloaded.
//!
//! Files are cut into content-defined chunks (FastCDC), so an edit only changes the chunks
//! around it, and a chunk keeps its name (its SHA-256) wherever it moves. A release publishes
//! an index (files and their chunks) and the compressed chunks. An installation:
//!
//! 1. `plan`: chunks its own files and lists the chunks it does not have;
//! 2. (the app downloads those chunks);
//! 3. `build`: rebuilds every changed file in a staging folder and checks each file's hash;
//! 4. `apply`: once Orrbit has exited, swaps the files in, keeping the old ones so any
//!    failure puts everything back. The kept files can undo the update later.
//!
//! The index is trusted because its hash is in the signed update manifest; every chunk and
//! every rebuilt file is checked against it.

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::{HashMap, HashSet};
use std::fs::{self, File};
use std::io::{BufReader, Read, Seek, SeekFrom, Write};
use std::path::{Component, Path, PathBuf};
use std::time::{Duration, Instant};

const MIN_CHUNK: usize = 32 * 1024;
const AVG_CHUNK: usize = 128 * 1024;
const MAX_CHUNK: usize = 512 * 1024;
const PLAN_FILE: &str = ".orrbit-delta.json";

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct ChunkRef {
    /// SHA-256 of the uncompressed chunk, hex.
    pub h: String,
    /// Uncompressed size.
    pub s: u64,
    /// Compressed size on the server.
    pub z: u64,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct FileEntry {
    pub path: String,
    pub size: u64,
    pub sha256: String,
    pub chunks: Vec<ChunkRef>,
}

#[derive(Serialize, Deserialize, Debug)]
pub struct Index {
    pub format: u32,
    pub version: String,
    pub chunker: [usize; 3],
    pub files: Vec<FileEntry>,
}

/// What `apply` does: files to put in place from the staging folder, files to take away.
#[derive(Serialize, Deserialize, Default, Debug)]
pub struct ApplyPlan {
    pub version: String,
    pub replace: Vec<String>,
    #[serde(default)]
    pub delete: Vec<String>,
}

pub type Result<T> = std::result::Result<T, String>;

fn err<E: std::fmt::Display>(context: &str) -> impl Fn(E) -> String + '_ {
    move |error| format!("{context}: {error}")
}

pub fn hex(bytes: &[u8]) -> String {
    const DIGITS: &[u8; 16] = b"0123456789abcdef";
    let mut out = String::with_capacity(bytes.len() * 2);
    for byte in bytes {
        out.push(DIGITS[(byte >> 4) as usize] as char);
        out.push(DIGITS[(byte & 15) as usize] as char);
    }
    out
}

fn is_hash(value: &str) -> bool {
    value.len() == 64
        && value
            .bytes()
            .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}

/// Index paths are relative, forward-slash, and never climb out of the folder.
pub fn safe_relative(path: &str) -> Result<PathBuf> {
    if path.is_empty() || path.contains('\\') || path.contains(':') {
        return Err(format!("unsafe path in index: {path}"));
    }
    let candidate = Path::new(path);
    let mut out = PathBuf::new();
    for component in candidate.components() {
        match component {
            Component::Normal(part) => out.push(part),
            _ => return Err(format!("unsafe path in index: {path}")),
        }
    }
    if out.as_os_str().is_empty() {
        return Err(format!("unsafe path in index: {path}"));
    }
    Ok(out)
}

struct LocalChunk {
    path: PathBuf,
    offset: u64,
    length: usize,
}

/// Cuts one file into chunks; calls `each` with (hash, offset, data) and returns the file hash.
fn chunk_file(
    path: &Path,
    mut each: impl FnMut(String, u64, &[u8]) -> Result<()>,
) -> Result<(String, u64)> {
    let file = File::open(path).map_err(err(&path.display().to_string()))?;
    let reader = BufReader::with_capacity(1 << 20, file);
    let mut whole = Sha256::new();
    let mut size = 0u64;
    for chunk in fastcdc::v2020::StreamCDC::new(reader, MIN_CHUNK, AVG_CHUNK, MAX_CHUNK) {
        let chunk = chunk.map_err(err(&path.display().to_string()))?;
        whole.update(&chunk.data);
        size += chunk.length as u64;
        let hash = hex(&Sha256::digest(&chunk.data));
        each(hash, chunk.offset, &chunk.data)?;
    }
    Ok((hex(&whole.finalize()), size))
}

fn walk(root: &Path, dir: &Path, out: &mut Vec<String>) -> Result<()> {
    let mut entries: Vec<_> = fs::read_dir(dir)
        .map_err(err(&dir.display().to_string()))?
        .filter_map(|entry| entry.ok())
        .collect();
    entries.sort_by_key(|entry| entry.file_name());
    for entry in entries {
        let path = entry.path();
        let kind = entry
            .file_type()
            .map_err(err(&path.display().to_string()))?;
        if kind.is_symlink() {
            continue;
        }
        if kind.is_dir() {
            walk(root, &path, out)?;
        } else if kind.is_file() {
            let relative = path.strip_prefix(root).map_err(err("walk"))?;
            let text = relative
                .components()
                .map(|part| part.as_os_str().to_string_lossy().into_owned())
                .collect::<Vec<_>>()
                .join("/");
            out.push(text);
        }
    }
    Ok(())
}

fn chunk_store_path(store: &Path, hash: &str, nested: bool) -> PathBuf {
    if nested {
        store.join(&hash[..2]).join(format!("{hash}.zst"))
    } else {
        store.join(format!("{hash}.zst"))
    }
}

/// Release side: index a built app folder and add its missing chunks to a chunk store.
pub fn index(
    dir: &Path,
    out: &Path,
    store: &Path,
    version: &str,
    level: i32,
) -> Result<serde_json::Value> {
    let mut paths = Vec::new();
    walk(dir, dir, &mut paths)?;
    let mut files = Vec::new();
    let mut seen = HashSet::new();
    let (mut total, mut new_chunks, mut new_bytes, mut chunk_count) = (0u64, 0u64, 0u64, 0u64);
    for relative in &paths {
        let mut chunks = Vec::new();
        let (sha256, size) = chunk_file(
            &dir.join(safe_relative(relative)?),
            |hash, _offset, data| {
                let target = chunk_store_path(store, &hash, true);
                let compressed = if let Ok(meta) = fs::metadata(&target) {
                    meta.len()
                } else {
                    let packed = zstd::bulk::compress(data, level).map_err(err("compress"))?;
                    fs::create_dir_all(target.parent().unwrap()).map_err(err("chunk store"))?;
                    let temporary = target.with_extension("tmp");
                    fs::write(&temporary, &packed).map_err(err("chunk store"))?;
                    fs::rename(&temporary, &target).map_err(err("chunk store"))?;
                    if seen.insert(hash.clone()) {
                        new_chunks += 1;
                        new_bytes += packed.len() as u64;
                    }
                    packed.len() as u64
                };
                chunk_count += 1;
                chunks.push(ChunkRef {
                    h: hash,
                    s: data.len() as u64,
                    z: compressed,
                });
                Ok(())
            },
        )?;
        total += size;
        files.push(FileEntry {
            path: relative.clone(),
            size,
            sha256,
            chunks,
        });
    }
    let index = Index {
        format: 1,
        version: version.to_string(),
        chunker: [MIN_CHUNK, AVG_CHUNK, MAX_CHUNK],
        files,
    };
    let text = serde_json::to_vec(&index).map_err(err("index"))?;
    fs::write(out, text).map_err(err("index"))?;
    Ok(serde_json::json!({
        "files": index.files.len(),
        "chunks": chunk_count,
        "newChunks": new_chunks,
        "newCompressedBytes": new_bytes,
        "totalBytes": total,
    }))
}

pub fn load_index(path: &Path) -> Result<Index> {
    let text = fs::read(path).map_err(err("index"))?;
    let index: Index = serde_json::from_slice(&text).map_err(err("index"))?;
    if index.format != 1 || index.chunker != [MIN_CHUNK, AVG_CHUNK, MAX_CHUNK] {
        return Err("index format is not supported".into());
    }
    let mut paths = HashSet::new();
    for file in &index.files {
        safe_relative(&file.path)?;
        if !paths.insert(file.path.to_ascii_lowercase()) || !is_hash(&file.sha256) {
            return Err(format!("invalid index entry: {}", file.path));
        }
        if file
            .chunks
            .iter()
            .any(|chunk| !is_hash(&chunk.h) || chunk.s as usize > MAX_CHUNK)
        {
            return Err(format!("invalid chunk in index: {}", file.path));
        }
        if file.chunks.iter().map(|chunk| chunk.s).sum::<u64>() != file.size {
            return Err(format!("chunk sizes do not add up: {}", file.path));
        }
    }
    Ok(index)
}

struct LocalScan {
    chunks: HashMap<String, LocalChunk>,
    /// Index paths whose installed file already matches.
    unchanged: HashSet<String>,
}

/// Chunks the installed copies of the files the index knows about.
fn scan_install(index: &Index, install: &Path) -> Result<LocalScan> {
    let mut chunks = HashMap::new();
    let mut unchanged = HashSet::new();
    for file in &index.files {
        let path = install.join(safe_relative(&file.path)?);
        let Ok(meta) = fs::metadata(&path) else {
            continue;
        };
        if !meta.is_file() {
            continue;
        }
        let (sha256, _) = chunk_file(&path, |hash, offset, data| {
            chunks.entry(hash).or_insert(LocalChunk {
                path: path.clone(),
                offset,
                length: data.len(),
            });
            Ok(())
        })?;
        if sha256 == file.sha256 {
            unchanged.insert(file.path.clone());
        }
    }
    Ok(LocalScan { chunks, unchanged })
}

/// Installation side: which chunks must be downloaded.
pub fn plan(index_path: &Path, install: &Path) -> Result<serde_json::Value> {
    let index = load_index(index_path)?;
    let scan = scan_install(&index, install)?;
    let mut missing: Vec<&ChunkRef> = Vec::new();
    let mut listed = HashSet::new();
    let (mut reused, mut changed) = (0u64, 0u64);
    for file in index
        .files
        .iter()
        .filter(|file| !scan.unchanged.contains(&file.path))
    {
        changed += 1;
        for chunk in &file.chunks {
            if scan.chunks.contains_key(&chunk.h) {
                reused += chunk.s;
            } else if listed.insert(chunk.h.clone()) {
                missing.push(chunk);
            }
        }
    }
    let download: u64 = missing.iter().map(|chunk| chunk.z).sum();
    Ok(serde_json::json!({
        "version": index.version,
        "changedFiles": changed,
        "unchangedFiles": scan.unchanged.len(),
        "reusedBytes": reused,
        "downloadBytes": download,
        "missing": missing.iter().map(|chunk| serde_json::json!({ "h": chunk.h, "z": chunk.z })).collect::<Vec<_>>(),
    }))
}

fn read_local(chunk: &LocalChunk) -> Result<Vec<u8>> {
    let mut file = File::open(&chunk.path).map_err(err("local chunk"))?;
    file.seek(SeekFrom::Start(chunk.offset))
        .map_err(err("local chunk"))?;
    let mut data = vec![0u8; chunk.length];
    file.read_exact(&mut data).map_err(err("local chunk"))?;
    Ok(data)
}

/// Installation side: rebuild changed files into `staging` and check every one.
pub fn build(
    index_path: &Path,
    install: &Path,
    store: &Path,
    staging: &Path,
) -> Result<serde_json::Value> {
    let index = load_index(index_path)?;
    let scan = scan_install(&index, install)?;
    if staging.exists() {
        fs::remove_dir_all(staging).map_err(err("staging"))?;
    }
    fs::create_dir_all(staging).map_err(err("staging"))?;
    let mut replace = Vec::new();
    let mut written = 0u64;
    for file in index
        .files
        .iter()
        .filter(|file| !scan.unchanged.contains(&file.path))
    {
        let target = staging.join(safe_relative(&file.path)?);
        if let Some(parent) = target.parent() {
            fs::create_dir_all(parent).map_err(err("staging"))?;
        }
        let mut out = File::create(&target).map_err(err("staging"))?;
        let mut whole = Sha256::new();
        for chunk in &file.chunks {
            let data = match scan.chunks.get(&chunk.h) {
                Some(local) => read_local(local)?,
                None => {
                    let packed = fs::read(chunk_store_path(store, &chunk.h, false))
                        .map_err(|e| format!("missing chunk {}: {e}", chunk.h))?;
                    zstd::bulk::decompress(&packed, MAX_CHUNK).map_err(err("decompress"))?
                }
            };
            if data.len() as u64 != chunk.s || hex(&Sha256::digest(&data)) != chunk.h {
                return Err(format!("chunk {} is damaged", chunk.h));
            }
            whole.update(&data);
            out.write_all(&data).map_err(err("staging"))?;
        }
        out.sync_all().map_err(err("staging"))?;
        if hex(&whole.finalize()) != file.sha256 {
            return Err(format!("rebuilt file does not match: {}", file.path));
        }
        written += file.size;
        replace.push(file.path.clone());
    }
    let plan = ApplyPlan {
        version: index.version.clone(),
        replace,
        delete: Vec::new(),
    };
    fs::write(
        staging.join(PLAN_FILE),
        serde_json::to_vec(&plan).map_err(err("plan"))?,
    )
    .map_err(err("plan"))?;
    Ok(
        serde_json::json!({ "version": index.version, "files": plan.replace.len(), "bytes": written }),
    )
}

fn move_file(from: &Path, to: &Path) -> std::io::Result<()> {
    if let Some(parent) = to.parent() {
        fs::create_dir_all(parent)?;
    }
    match fs::rename(from, to) {
        Ok(()) => Ok(()),
        // Another drive: copy, then remove.
        Err(_) => {
            fs::copy(from, to)?;
            fs::remove_file(from)
        }
    }
}

/// Removes folders a removal left empty, up to (not including) `root`.
fn prune_empty_dirs(root: &Path, relative: &Path) {
    let mut current = relative.parent();
    while let Some(dir) = current {
        if dir.as_os_str().is_empty() || fs::remove_dir(root.join(dir)).is_err() {
            break;
        }
        current = dir.parent();
    }
}

/// A file Orrbit just closed can stay locked for a moment (antivirus, the system).
fn with_retries(
    deadline: Instant,
    mut action: impl FnMut() -> std::io::Result<()>,
) -> std::io::Result<()> {
    loop {
        match action() {
            Ok(()) => return Ok(()),
            Err(error) if Instant::now() >= deadline => return Err(error),
            Err(_) => std::thread::sleep(Duration::from_millis(250)),
        }
    }
}

enum Done {
    /// The old file went to the backup, the new one is in place.
    Replaced(String),
    /// There was no old file; the new one is in place.
    Added(String),
    /// The file went to the backup.
    Deleted(String),
}

/// Swap files in, keeping what it replaces in `backup`. All or nothing.
pub fn apply(staging: &Path, install: &Path, backup: &Path) -> Result<serde_json::Value> {
    let plan_text = fs::read(staging.join(PLAN_FILE)).map_err(err("apply plan"))?;
    let plan: ApplyPlan = serde_json::from_slice(&plan_text).map_err(err("apply plan"))?;
    if backup.exists() {
        fs::remove_dir_all(backup).map_err(err("backup"))?;
    }
    fs::create_dir_all(backup).map_err(err("backup"))?;
    let deadline = Instant::now() + Duration::from_secs(45);
    let mut done: Vec<Done> = Vec::new();

    let step = |done: &mut Vec<Done>| -> Result<()> {
        for path in &plan.replace {
            let relative = safe_relative(path)?;
            let target = install.join(&relative);
            let source = staging.join(&relative);
            let existed = target.exists();
            if existed {
                with_retries(deadline, || move_file(&target, &backup.join(&relative)))
                    .map_err(|e| format!("{path} is in use: {e}"))?;
            }
            if let Err(error) = with_retries(deadline, || move_file(&source, &target)) {
                if existed {
                    let _ = move_file(&backup.join(&relative), &target);
                }
                return Err(format!("could not place {path}: {error}"));
            }
            done.push(if existed {
                Done::Replaced(path.clone())
            } else {
                Done::Added(path.clone())
            });
        }
        for path in &plan.delete {
            let relative = safe_relative(path)?;
            let target = install.join(&relative);
            if target.exists() {
                with_retries(deadline, || move_file(&target, &backup.join(&relative)))
                    .map_err(|e| format!("{path} is in use: {e}"))?;
                prune_empty_dirs(install, &relative);
                done.push(Done::Deleted(path.clone()));
            }
        }
        Ok(())
    };

    if let Err(error) = step(&mut done) {
        // Put everything back, newest first.
        let mut restore_failed = Vec::new();
        for item in done.iter().rev() {
            let outcome = match item {
                Done::Replaced(path) => {
                    let relative = safe_relative(path)?;
                    let target = install.join(&relative);
                    fs::remove_file(&target)
                        .and_then(|_| move_file(&backup.join(&relative), &target))
                }
                Done::Added(path) => {
                    let relative = safe_relative(path)?;
                    let removed = fs::remove_file(install.join(&relative));
                    prune_empty_dirs(install, &relative);
                    removed
                }
                Done::Deleted(path) => {
                    let relative = safe_relative(path)?;
                    move_file(&backup.join(&relative), &install.join(&relative))
                }
            };
            if outcome.is_err() {
                restore_failed.push(match item {
                    Done::Replaced(p) | Done::Added(p) | Done::Deleted(p) => p.clone(),
                });
            }
        }
        return Err(if restore_failed.is_empty() {
            format!("{error} (nothing was changed)")
        } else {
            format!("{error}; could not restore: {}", restore_failed.join(", "))
        });
    }

    // The backup undoes this update: put back what was replaced, take away what was added.
    let undo = ApplyPlan {
        version: String::new(),
        replace: done
            .iter()
            .filter_map(|item| match item {
                Done::Replaced(path) | Done::Deleted(path) => Some(path.clone()),
                Done::Added(_) => None,
            })
            .collect(),
        delete: done
            .iter()
            .filter_map(|item| match item {
                Done::Added(path) => Some(path.clone()),
                _ => None,
            })
            .collect(),
    };
    fs::write(
        backup.join(PLAN_FILE),
        serde_json::to_vec(&undo).map_err(err("backup plan"))?,
    )
    .map_err(err("backup plan"))?;
    Ok(
        serde_json::json!({ "version": plan.version, "replaced": undo.replace.len(), "added": undo.delete.len() }),
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("orrbit-delta-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn noise(len: usize, seed: u64) -> Vec<u8> {
        let mut state = seed;
        (0..len)
            .map(|_| {
                state ^= state << 13;
                state ^= state >> 7;
                state ^= state << 17;
                state as u8
            })
            .collect()
    }

    #[test]
    fn rejects_paths_that_leave_the_folder() {
        assert!(safe_relative("resources/app.asar").is_ok());
        for bad in ["../x", "/etc/passwd", "C:/x", "a/../../b", "a\\b", ""] {
            assert!(safe_relative(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn an_edit_downloads_little_and_apply_can_be_undone() {
        let root = temp("e2e");
        let (old, new, store, staging, backup, chunks) = (
            root.join("old"),
            root.join("new"),
            root.join("store"),
            root.join("staging"),
            root.join("backup"),
            root.join("chunks"),
        );
        let big = noise(3 * 1024 * 1024, 7);
        let mut edited = big.clone();
        edited[1_500_000..1_500_010].copy_from_slice(b"0123456789");
        for (dir, content) in [(&old, &big), (&new, &edited)] {
            fs::create_dir_all(dir.join("resources")).unwrap();
            fs::write(dir.join("resources/app.asar"), content).unwrap();
            fs::write(dir.join("same.dll"), noise(200_000, 3)).unwrap();
        }
        fs::write(new.join("added.txt"), b"hello").unwrap();
        fs::create_dir_all(new.join("extra/bin")).unwrap();
        fs::write(new.join("extra/bin/tool.exe"), b"tool").unwrap();
        fs::write(old.join("Uninstall Orrbit.exe"), b"kept").unwrap();

        let summary = index(&new, &root.join("index.json"), &store, "9.9.9", 3).unwrap();
        assert_eq!(summary["files"], 4);

        let planned = plan(&root.join("index.json"), &old).unwrap();
        assert_eq!(planned["unchangedFiles"], 1);
        let missing = planned["missing"].as_array().unwrap();
        // One edit in 3 MB touches a couple of chunks, not the file.
        assert!(missing.len() <= 4, "{}", missing.len());
        fs::create_dir_all(&chunks).unwrap();
        for item in missing {
            let hash = item["h"].as_str().unwrap();
            fs::copy(
                chunk_store_path(&store, hash, true),
                chunk_store_path(&chunks, hash, false),
            )
            .unwrap();
        }

        let built = build(&root.join("index.json"), &old, &chunks, &staging).unwrap();
        assert_eq!(built["files"], 3);
        apply(&staging, &old, &backup).unwrap();
        assert_eq!(fs::read(old.join("resources/app.asar")).unwrap(), edited);
        assert_eq!(fs::read(old.join("added.txt")).unwrap(), b"hello");
        assert_eq!(fs::read(old.join("Uninstall Orrbit.exe")).unwrap(), b"kept");

        // The backup is itself an update that goes back.
        apply(&backup, &old, &root.join("backup2")).unwrap();
        assert_eq!(fs::read(old.join("resources/app.asar")).unwrap(), big);
        assert!(!old.join("added.txt").exists());
        assert!(!old.join("extra").exists(), "emptied folders go too");
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn a_damaged_chunk_stops_the_build() {
        let root = temp("damaged");
        let (old, new, store, chunks) = (
            root.join("old"),
            root.join("new"),
            root.join("store"),
            root.join("chunks"),
        );
        fs::create_dir_all(&old).unwrap();
        fs::create_dir_all(&new).unwrap();
        fs::write(new.join("a.bin"), noise(300_000, 11)).unwrap();
        index(&new, &root.join("index.json"), &store, "1.0.0", 1).unwrap();
        let planned = plan(&root.join("index.json"), &old).unwrap();
        fs::create_dir_all(&chunks).unwrap();
        for item in planned["missing"].as_array().unwrap() {
            let hash = item["h"].as_str().unwrap();
            let wrong = zstd::bulk::compress(b"not the right bytes", 1).unwrap();
            fs::write(chunk_store_path(&chunks, hash, false), wrong).unwrap();
        }
        let error = build(
            &root.join("index.json"),
            &old,
            &chunks,
            &root.join("staging"),
        )
        .unwrap_err();
        assert!(error.contains("damaged"), "{error}");
        let _ = fs::remove_dir_all(&root);
    }
}
