//! What Windows shows in its media controls (title, artist, player, position).
//!
//! Windows tells us when something changes; a slow check every few seconds is
//! only a safety net for players that forget to. One JSON line is written when
//! what we would report changes, and every 30 seconds otherwise, in the format
//! `now-playing-core.ts` reads. Each session carries its cover as a small
//! base64 JPEG (`art`, empty when the player gives none): see `artwork.rs`.

use std::collections::HashMap;
use std::sync::mpsc::{self, RecvTimeoutError, Sender};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use serde_json::{json, Value};
use windows::core::{Result, HSTRING, PWSTR};
use windows::Foundation::TypedEventHandler;
use windows::Media::Control::{
    GlobalSystemMediaTransportControlsSession as Session,
    GlobalSystemMediaTransportControlsSessionManager as Manager,
    GlobalSystemMediaTransportControlsSessionMediaProperties as MediaProperties,
};

use crate::artwork;
use windows::Win32::Foundation::{CloseHandle, HWND, LPARAM};
use windows::Win32::System::Threading::{
    OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION,
};
use windows::Win32::System::WinRT::{RoInitialize, RO_INIT_MULTITHREADED};
use windows::Win32::UI::WindowsAndMessaging::{
    EnumWindows, GetWindowTextLengthW, GetWindowTextW, GetWindowThreadProcessId, IsWindowVisible,
};

const SAFETY_CHECK: Duration = Duration::from_secs(5);
const KEEPALIVE: Duration = Duration::from_secs(30);
/// Players send several events for one change (title, then artist, then timeline).
const SETTLE: Duration = Duration::from_millis(120);
const MAX_SESSIONS: u32 = 12;
/// 100 ns ticks between 1601-01-01 (Windows) and 1970-01-01 (Unix).
const EPOCH_DIFF_TICKS: i64 = 116_444_736_000_000_000;
const PLAYING: i32 = 4;
/// Covers kept in memory (one per track recently seen).
const MAX_COVERS: usize = 48;
/// Players often set the cover a moment after the title: try again a few times.
const COVER_ATTEMPTS: u8 = 4;

/// Covers already encoded, by track. `None` = not available (yet).
#[derive(Default)]
pub(crate) struct Covers {
    entries: HashMap<String, (Option<String>, u8)>,
}

impl Covers {
    fn get(&mut self, track: &str, properties: &MediaProperties) -> String {
        if let Some((Some(art), _)) = self.entries.get(track) {
            return art.clone();
        }
        let attempts = self.entries.get(track).map(|entry| entry.1).unwrap_or(0);
        if attempts >= COVER_ATTEMPTS {
            return String::new();
        }
        let art = properties
            .Thumbnail()
            .ok()
            .and_then(|reference| artwork::cover_jpeg(&reference))
            .map(|jpeg| artwork::base64(&jpeg));
        if self.entries.len() >= MAX_COVERS && !self.entries.contains_key(track) {
            self.entries.clear();
        }
        self.entries
            .insert(track.to_string(), (art.clone(), attempts + 1));
        art.unwrap_or_default()
    }
}

enum Event {
    SessionsChanged,
    SessionChanged,
}

struct Subscription {
    session: Session,
    tokens: [i64; 3],
}

impl Drop for Subscription {
    fn drop(&mut self) {
        let _ = self.session.RemoveMediaPropertiesChanged(self.tokens[0]);
        let _ = self.session.RemovePlaybackInfoChanged(self.tokens[1]);
        let _ = self.session.RemoveTimelinePropertiesChanged(self.tokens[2]);
    }
}

fn sessions(manager: &Manager) -> Vec<Session> {
    let Ok(list) = manager.GetSessions() else {
        return Vec::new();
    };
    let size = list.Size().unwrap_or(0).min(MAX_SESSIONS);
    (0..size)
        .filter_map(|index| list.GetAt(index).ok())
        .collect()
}

fn subscribe(session: Session, tx: &Sender<Event>) -> Result<Subscription> {
    // One handler per event kind: each has its own argument type.
    let (a, b, c) = (tx.clone(), tx.clone(), tx.clone());
    let properties = session.MediaPropertiesChanged(&TypedEventHandler::new(move |_, _| {
        let _ = a.send(Event::SessionChanged);
        Ok(())
    }))?;
    let playback = session.PlaybackInfoChanged(&TypedEventHandler::new(move |_, _| {
        let _ = b.send(Event::SessionChanged);
        Ok(())
    }))?;
    let timeline = session.TimelinePropertiesChanged(&TypedEventHandler::new(move |_, _| {
        let _ = c.send(Event::SessionChanged);
        Ok(())
    }))?;
    Ok(Subscription {
        session,
        tokens: [properties, playback, timeline],
    })
}

fn now_ticks() -> i64 {
    let since_unix = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default();
    (since_unix.as_nanos() / 100) as i64 + EPOCH_DIFF_TICKS
}

/**
 * Where a track is now, in ms. Players report where they were at their last
 * update (`stamp`, in Windows ticks), which can be long ago while playing.
 */
pub(crate) fn position_now(status: i32, position: i64, end: i64, stamp: i64, now: i64) -> i64 {
    let mut position = position.max(0);
    if status == PLAYING && stamp > 0 {
        let since = (now - stamp) / 10_000;
        // A stamp that would put us far past the end is not believable: keep the report.
        if since >= 0 && (end <= 0 || position + since <= end + 2_000) {
            position += since;
        }
    }
    if end > 0 && position > end {
        position = end;
    }
    position
}

fn text(value: Result<HSTRING>) -> String {
    value.map(|s| s.to_string_lossy()).unwrap_or_default()
}

/// Name of the program whose window shows `title` (e.g. "Spotify"), if any.
fn process_showing(title: &str) -> Option<String> {
    struct Search {
        needle: Vec<u16>,
        pid: u32,
    }
    unsafe extern "system" fn visit(hwnd: HWND, lparam: LPARAM) -> windows::core::BOOL {
        let search = &mut *(lparam.0 as *mut Search);
        if !IsWindowVisible(hwnd).as_bool() {
            return true.into();
        }
        let length = GetWindowTextLengthW(hwnd);
        if length <= 0 || (length as usize) < search.needle.len() {
            return true.into();
        }
        let mut buffer = vec![0u16; length as usize + 1];
        let copied = GetWindowTextW(hwnd, &mut buffer) as usize;
        let window_title = &buffer[..copied.min(buffer.len())];
        if window_title
            .windows(search.needle.len())
            .any(|part| part == search.needle.as_slice())
        {
            let mut pid = 0u32;
            GetWindowThreadProcessId(hwnd, Some(&mut pid));
            if pid != 0 {
                search.pid = pid;
                return false.into();
            }
        }
        true.into()
    }

    let needle: Vec<u16> = title.encode_utf16().collect();
    if needle.len() < 2 {
        return None;
    }
    let mut search = Search { needle, pid: 0 };
    unsafe {
        let _ = EnumWindows(Some(visit), LPARAM(&mut search as *mut Search as isize));
    }
    if search.pid == 0 {
        return None;
    }
    unsafe {
        let handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, search.pid).ok()?;
        let mut buffer = vec![0u16; 1024];
        let mut size = buffer.len() as u32;
        let named = QueryFullProcessImageNameW(
            handle,
            PROCESS_NAME_WIN32,
            PWSTR(buffer.as_mut_ptr()),
            &mut size,
        );
        let _ = CloseHandle(handle);
        named.ok()?;
        let path = String::from_utf16_lossy(&buffer[..size as usize]);
        let file = path.rsplit(['\\', '/']).next()?;
        let stem = file
            .strip_suffix(".exe")
            .or_else(|| file.strip_suffix(".EXE"))
            .unwrap_or(file);
        Some(stem.to_string())
    }
}

/// One session as the app expects it, plus the timeline stamp for change detection.
fn describe(
    session: &Session,
    names: &mut HashMap<String, String>,
    covers: &mut Covers,
) -> Option<(Value, i64)> {
    let properties = session.TryGetMediaPropertiesAsync().ok()?.get().ok()?;
    let app = text(session.SourceAppUserModelId());
    let title = text(properties.Title());
    let info = session.GetPlaybackInfo().ok()?;
    let status = info.PlaybackStatus().map(|s| s.0).unwrap_or(0);
    let kind = info
        .PlaybackType()
        .ok()
        .and_then(|value| value.Value().ok())
        .map(|value| value.0)
        .unwrap_or(0);

    let (position, end, stamp) = match session.GetTimelineProperties() {
        Ok(timeline) => (
            timeline
                .Position()
                .map(|t| t.Duration / 10_000)
                .unwrap_or(0),
            timeline.EndTime().map(|t| t.Duration / 10_000).unwrap_or(0),
            timeline
                .LastUpdatedTime()
                .map(|t| t.UniversalTime)
                .unwrap_or(0),
        ),
        Err(_) => (0, 0, 0),
    };
    let position = position_now(status, position, end, stamp, now_ticks());

    let process = match names.get(&app) {
        Some(name) => name.clone(),
        None => match process_showing(&title) {
            Some(name) => {
                names.insert(app.clone(), name.clone());
                name
            }
            None => String::new(),
        },
    };

    let artist = text(properties.Artist());
    let album = text(properties.AlbumTitle());
    let art = if title.is_empty() {
        String::new()
    } else {
        covers.get(
            &format!("{app}\u{0}{title}\u{0}{artist}\u{0}{album}"),
            &properties,
        )
    };
    let value = json!({
        "app": app,
        "proc": process,
        "title": title,
        "artist": artist,
        "album": album,
        "art": art,
        "status": status,
        "type": kind,
        "pos": position,
        "end": end.max(0),
    });
    Some((value, stamp))
}

pub fn run() -> i32 {
    unsafe {
        let _ = RoInitialize(RO_INIT_MULTITHREADED);
    }
    let manager = match Manager::RequestAsync().and_then(|operation| operation.get()) {
        Ok(manager) => manager,
        // This Windows has no media controls API.
        Err(_) => return 3,
    };

    let (tx, rx) = mpsc::channel::<Event>();
    let sessions_tx = tx.clone();
    let sessions_token = manager.SessionsChanged(&TypedEventHandler::new(move |_, _| {
        let _ = sessions_tx.send(Event::SessionsChanged);
        Ok(())
    }));

    let mut subscriptions: Vec<Subscription> = Vec::new();
    let mut names: HashMap<String, String> = HashMap::new();
    let mut covers = Covers::default();
    let mut last_signature: Option<String> = None;
    let mut last_written = Instant::now();
    let mut resubscribe = true;

    loop {
        if resubscribe {
            subscriptions.clear();
            subscriptions = sessions(&manager)
                .into_iter()
                .filter_map(|session| subscribe(session, &tx).ok())
                .collect();
            resubscribe = false;
        }

        let mut list = Vec::new();
        let mut signature = String::new();
        for subscription in &subscriptions {
            if let Some((value, stamp)) = describe(&subscription.session, &mut names, &mut covers) {
                // A seek, pause or play changes the stamp: report it at once. So does a
                // cover arriving after the title.
                signature.push_str(&format!(
                    "{}|{}|{}|{}|{}|{}|{}|{}|{}\n",
                    value["app"],
                    value["title"],
                    value["artist"],
                    value["album"],
                    value["status"],
                    value["type"],
                    value["end"],
                    stamp,
                    value["art"].as_str().map(str::len).unwrap_or(0)
                ));
                list.push(value);
            }
        }

        if last_signature.as_deref() != Some(signature.as_str())
            || last_written.elapsed() >= KEEPALIVE
        {
            println!("{}", Value::Array(list));
            last_signature = Some(signature);
            last_written = Instant::now();
        }

        // Wait for Windows to tell us something changed, then let it settle.
        match rx.recv_timeout(SAFETY_CHECK) {
            Ok(event) => {
                resubscribe |= matches!(event, Event::SessionsChanged);
                let settle_until = Instant::now() + SETTLE;
                while let Some(left) = settle_until.checked_duration_since(Instant::now()) {
                    match rx.recv_timeout(left) {
                        Ok(event) => resubscribe |= matches!(event, Event::SessionsChanged),
                        Err(_) => break,
                    }
                }
            }
            Err(RecvTimeoutError::Timeout) => {}
            Err(RecvTimeoutError::Disconnected) => break,
        }
    }

    if let Ok(token) = sessions_token {
        let _ = manager.RemoveSessionsChanged(token);
    }
    0
}

#[cfg(test)]
mod tests {
    use super::*;

    const SECOND: i64 = 10_000_000;

    #[test]
    fn playing_tracks_move_on_from_the_last_report() {
        let stamp = 1_000 * SECOND;
        assert_eq!(
            position_now(PLAYING, 30_000, 200_000, stamp, stamp + 5 * SECOND),
            35_000
        );
    }

    #[test]
    fn paused_tracks_stay_where_they_stopped() {
        let stamp = 1_000 * SECOND;
        assert_eq!(
            position_now(5, 30_000, 200_000, stamp, stamp + 60 * SECOND),
            30_000
        );
    }

    #[test]
    fn unbelievable_stamps_are_ignored_and_the_end_is_a_limit() {
        // Stamp from long before: would land far past the end.
        assert_eq!(
            position_now(PLAYING, 30_000, 200_000, 1, 1_000_000 * SECOND),
            30_000
        );
        // Slightly past the end: stop at the end.
        let stamp = 1_000 * SECOND;
        assert_eq!(
            position_now(PLAYING, 199_000, 200_000, stamp, stamp + 2 * SECOND),
            200_000
        );
        // No stamp at all.
        assert_eq!(
            position_now(PLAYING, 30_000, 200_000, 0, 5 * SECOND),
            30_000
        );
    }
}
