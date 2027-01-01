//! Keeper and the 0.13.12 packager select the original pair together.
pub(crate) const PRE2: bool = !cfg!(feature = "legacy-player");
#[cfg(feature = "legacy-player")]
mod data {
    pub const VERSION: &str = "0.13.12";
    pub const TITLE: &str = "GTIdle 0.13.12 · CLI T3.0 · 实时游戏终端";
    pub const GTOS: &[u8] = include_bytes!("../../data/gtos.z");
    pub const FACTORY: &[u8] = include_bytes!("../../data/t2-catalog.z");
    pub const LICENSES: &str = include_str!("../../data/t2-licenses.txt");
}
#[cfg(not(feature = "legacy-player"))]
mod data {
    pub const VERSION: &str = "1.0.0-pre2";
    pub const TITLE: &str = "GTIdle 1.0.0-pre2 · CLI T3.1 · 实时游戏终端";
    pub const GTOS: &[u8] = include_bytes!("../../data/pre2/gtos.z");
    pub const FACTORY: &[u8] = include_bytes!("../../data/pre2/t2-catalog.z");
    pub const LICENSES: &str = include_str!("../../data/pre2/t2-licenses.txt");
}
pub(crate) use data::*;
pub(crate) const BUILD: &str = "15e0b3d7d45d2dad5388ef8029355dd7e7bfbce75098e9ff60f80cc94f319f3a";

pub(crate) fn checked(db: super::V) -> super::Result<super::V> {
    if db["version"] != VERSION || (PRE2 && db["buildId"] != BUILD) {
        return Err("内置游戏数据版本不匹配".into());
    }
    Ok(db)
}
