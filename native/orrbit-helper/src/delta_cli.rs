//! `orrbit-helper delta <index|plan|build|apply> ...`: prints one JSON line, exit 0 on success.

use crate::delta;
use std::collections::HashMap;
use std::path::{Path, PathBuf};

fn options(args: &[String]) -> Result<HashMap<String, String>, String> {
    let mut out = HashMap::new();
    let mut index = 0;
    while index < args.len() {
        let key = args[index]
            .strip_prefix("--")
            .ok_or_else(|| format!("unexpected argument: {}", args[index]))?;
        let value = args
            .get(index + 1)
            .ok_or_else(|| format!("--{key} needs a value"))?;
        out.insert(key.to_string(), value.clone());
        index += 2;
    }
    Ok(out)
}

fn path(options: &HashMap<String, String>, key: &str) -> Result<PathBuf, String> {
    options
        .get(key)
        .map(PathBuf::from)
        .ok_or_else(|| format!("--{key} is required"))
}

fn write_result(file: Option<&String>, value: &serde_json::Value) {
    if let Some(file) = file {
        let _ = std::fs::write(file, value.to_string());
    }
}

/// Waits for Orrbit to exit before touching its files.
#[cfg(windows)]
fn wait_for_pid(pid: u32) {
    use windows::Win32::Foundation::CloseHandle;
    use windows::Win32::System::Threading::{
        OpenProcess, WaitForSingleObject, PROCESS_SYNCHRONIZE,
    };
    unsafe {
        if let Ok(handle) = OpenProcess(PROCESS_SYNCHRONIZE, false, pid) {
            WaitForSingleObject(handle, 120_000);
            let _ = CloseHandle(handle);
        }
    }
}

#[cfg(not(windows))]
fn wait_for_pid(_pid: u32) {}

/// Keeps "Apps & features" showing the installed version after a delta update.
#[cfg(windows)]
fn update_uninstall_version(install: &Path, version: &str) {
    use windows::core::{HSTRING, PCWSTR};
    use windows::Win32::System::Registry::{
        RegCloseKey, RegEnumKeyExW, RegOpenKeyExW, RegQueryValueExW, RegSetValueExW, HKEY,
        HKEY_CURRENT_USER, KEY_READ, KEY_SET_VALUE, REG_SZ,
    };
    let wanted = install
        .to_string_lossy()
        .trim_end_matches('\\')
        .to_lowercase();
    let root = HSTRING::from("Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall");
    unsafe {
        let mut uninstall = HKEY::default();
        if RegOpenKeyExW(HKEY_CURRENT_USER, &root, Some(0), KEY_READ, &mut uninstall).is_err() {
            return;
        }
        let mut index = 0u32;
        loop {
            let mut name = [0u16; 256];
            let mut length = name.len() as u32;
            if RegEnumKeyExW(
                uninstall,
                index,
                Some(windows::core::PWSTR(name.as_mut_ptr())),
                &mut length,
                None,
                None,
                None,
                None,
            )
            .is_err()
            {
                break;
            }
            index += 1;
            let mut key = HKEY::default();
            if RegOpenKeyExW(
                uninstall,
                PCWSTR(name.as_ptr()),
                Some(0),
                KEY_READ | KEY_SET_VALUE,
                &mut key,
            )
            .is_err()
            {
                continue;
            }
            // electron-builder leaves InstallLocation empty: match the uninstaller's folder.
            let matches = ["InstallLocation", "UninstallString"]
                .iter()
                .any(|value_name| {
                    let mut buffer = [0u16; 1024];
                    let mut size = (buffer.len() * 2) as u32;
                    RegQueryValueExW(
                        key,
                        &HSTRING::from(*value_name),
                        None,
                        None,
                        Some(buffer.as_mut_ptr() as *mut u8),
                        Some(&mut size),
                    )
                    .is_ok()
                        && {
                            let chars = (size as usize / 2).min(buffer.len());
                            let text = String::from_utf16_lossy(&buffer[..chars]);
                            let text = text
                                .trim_end_matches('\0')
                                .trim()
                                .trim_start_matches('"')
                                .to_lowercase();
                            text.trim_end_matches('\\') == wanted
                                || text.starts_with(&format!("{wanted}\\"))
                        }
                });
            if matches {
                let value: Vec<u16> = version.encode_utf16().chain(std::iter::once(0)).collect();
                let bytes =
                    std::slice::from_raw_parts(value.as_ptr() as *const u8, value.len() * 2);
                let _ = RegSetValueExW(
                    key,
                    &HSTRING::from("DisplayVersion"),
                    Some(0),
                    REG_SZ,
                    Some(bytes),
                );
            }
            let _ = RegCloseKey(key);
        }
        let _ = RegCloseKey(uninstall);
    }
}

#[cfg(not(windows))]
fn update_uninstall_version(_install: &Path, _version: &str) {}

fn relaunch(exe: &str) {
    let _ = std::process::Command::new(exe).spawn();
}

pub fn run(args: &[String]) -> i32 {
    let Some(command) = args.first() else {
        eprintln!("usage: orrbit-helper delta <index|plan|build|apply> --key value ...");
        return 2;
    };
    let options = match options(&args[1..]) {
        Ok(options) => options,
        Err(error) => {
            println!("{}", serde_json::json!({ "ok": false, "error": error }));
            return 2;
        }
    };
    let outcome = (|| -> Result<serde_json::Value, String> {
        match command.as_str() {
            "index" => {
                let level = options
                    .get("level")
                    .and_then(|v| v.parse().ok())
                    .unwrap_or(12);
                let version = options.get("version").ok_or("--version is required")?;
                delta::index(
                    &path(&options, "dir")?,
                    &path(&options, "out")?,
                    &path(&options, "chunks")?,
                    version,
                    level,
                )
            }
            "plan" => delta::plan(&path(&options, "index")?, &path(&options, "install")?),
            "build" => delta::build(
                &path(&options, "index")?,
                &path(&options, "install")?,
                &path(&options, "chunks")?,
                &path(&options, "staging")?,
            ),
            "apply" => {
                if let Some(pid) = options.get("wait-pid").and_then(|v| v.parse().ok()) {
                    wait_for_pid(pid);
                }
                let install = path(&options, "install")?;
                let applied = delta::apply(
                    &path(&options, "staging")?,
                    &install,
                    &path(&options, "backup")?,
                );
                if applied.is_ok() {
                    if let Some(version) = options.get("version") {
                        update_uninstall_version(&install, version);
                    }
                }
                // Reopen Orrbit either way: the new version, or the untouched old one.
                if let Some(exe) = options.get("relaunch") {
                    relaunch(exe);
                }
                applied
            }
            other => Err(format!("unknown delta command: {other}")),
        }
    })();
    let (code, value) = match outcome {
        Ok(mut value) => {
            value["ok"] = serde_json::Value::Bool(true);
            (0, value)
        }
        Err(error) => (1, serde_json::json!({ "ok": false, "error": error })),
    };
    write_result(options.get("result"), &value);
    println!("{value}");
    code
}
