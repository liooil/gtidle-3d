//! Private pipe only. No CLI commands, save paths, network or player login.
#![allow(dead_code)]
mod boiler;
mod factory;
mod gtos;
mod import;
mod power;
mod save_file;
mod stock;

fn main() -> Result<(), String> {
    gtos::keeper::serve()
}
