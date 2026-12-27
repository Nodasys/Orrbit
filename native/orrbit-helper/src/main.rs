//! Small native helpers for the Orrbit desktop app.
//!
//! Each helper is a subcommand that talks to the app through JSON lines on
//! stdout. Nothing here opens a network connection: the app downloads, the
//! helper checks and assembles.

#[cfg(windows)]
mod artwork;
mod delta;
mod delta_cli;
mod local_core;
#[cfg(windows)]
mod media;

use std::io::Read;

const USAGE: &str = "usage: orrbit-helper media [--exit-with-stdin]\n       orrbit-helper delta <index|plan|build|apply> --key value ...\n       orrbit-helper core (JSON lines on stdin)\n       orrbit-helper --version";

/// When the app goes away (even if it crashes), its end of our stdin closes.
fn exit_when_stdin_closes() {
    std::thread::spawn(|| {
        let mut sink = [0u8; 64];
        let mut stdin = std::io::stdin();
        loop {
            match stdin.read(&mut sink) {
                Ok(0) | Err(_) => std::process::exit(0),
                Ok(_) => {}
            }
        }
    });
}

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    if args.iter().any(|arg| arg == "--exit-with-stdin") {
        exit_when_stdin_closes();
    }
    match args.first().map(String::as_str) {
        Some("--version") => println!("orrbit-helper {}", env!("CARGO_PKG_VERSION")),
        #[cfg(windows)]
        Some("media") => std::process::exit(media::run()),
        #[cfg(not(windows))]
        Some("media") => std::process::exit(3),
        Some("delta") => std::process::exit(delta_cli::run(&args[1..])),
        Some("core") => std::process::exit(local_core::run()),
        _ => {
            eprintln!("{USAGE}");
            std::process::exit(2);
        }
    }
}
