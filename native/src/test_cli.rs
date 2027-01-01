//! Unified real-time player. Both frontends drive the same world.
mod boiler;
#[allow(dead_code)]
mod factory;
mod gtos;
mod import;
#[allow(dead_code)]
mod power;
mod save_file;
#[allow(dead_code)]
mod stock;

fn main() -> std::process::ExitCode {
    gtos::player::main()
}
