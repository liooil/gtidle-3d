//! Standalone player benchmark with local, backed-up save export.
mod boiler;
#[allow(dead_code)]
mod factory;
mod gtos;
mod import;
mod player;
#[allow(dead_code)]
mod power;
mod save_file;
#[allow(dead_code)]
mod stock;

fn main() -> std::process::ExitCode {
    if std::env::args_os().nth(1).as_deref() == Some(std::ffi::OsStr::new("gtos")) {
        return gtos::main();
    }
    player::main()
}
