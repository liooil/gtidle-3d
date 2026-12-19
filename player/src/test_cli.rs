//! Standalone player benchmark. Writes the selected save without creating a backup.
mod boiler;
#[allow(dead_code)]
mod factory;
mod import;
mod player;
#[allow(dead_code)]
mod power;
mod save_file;
#[allow(dead_code)]
mod stock;

fn main() -> std::process::ExitCode {
    player::main()
}
