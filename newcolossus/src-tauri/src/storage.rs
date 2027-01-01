use std::{
    env, fs,
    io::{self, Write},
    os::windows::fs::MetadataExt,
    path::{Path, PathBuf},
    time::{SystemTime, UNIX_EPOCH},
};

const PRODUCT: &str = "IdleGreg New Colossus";
const DATA: &str = "IdleGregIndependent";
const WEB: &str = "WebView2";
type Result<T> = std::result::Result<T, String>;
pub struct Storage {
    pub data: PathBuf,
    pub web: PathBuf,
}

fn root(key: &str) -> Result<PathBuf> {
    env::var_os(key)
        .map(PathBuf::from)
        .filter(|p| p.is_absolute())
        .map(|p| p.join(PRODUCT))
        .ok_or_else(|| format!("{key} 未设置为绝对路径"))
}
fn at(p: &Path, e: io::Error) -> String {
    format!("{}：{e}", p.display())
}
fn exists(p: &Path) -> Result<bool> {
    p.try_exists().map_err(|e| at(p, e))
}
fn probe(p: &Path) -> Result<()> {
    fs::create_dir_all(p).map_err(|e| at(p, e))?;
    let f = p.join(format!(".probe-{}-{}", std::process::id(), stamp()));
    let mut file = fs::File::create_new(&f).map_err(|e| at(&f, e))?;
    let test = file.write_all(b"ok").and_then(|_| file.sync_all());
    drop(file);
    fs::remove_file(&f).and(test).map_err(|e| at(&f, e))
}
fn stamp() -> u128 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_nanos()
}
fn occupied(p: &Path) -> Result<bool> {
    if !exists(p)? {
        return Ok(false);
    }
    Ok(fs::read_dir(p).map_err(|e| at(p, e))?.next().is_some())
}
fn log(root: &Path, event: &str) -> Result<()> {
    let p = root.join("migration.log");
    let mut f = fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(&p)
        .map_err(|e| at(&p, e))?;
    writeln!(f, "{} {event}", stamp()).map_err(|e| at(&p, e))
}
// Copy the profile as opaque files, never follow junctions or links.
fn copy_tree(src: &Path, dst: &Path) -> Result<()> {
    let meta = fs::symlink_metadata(src).map_err(|e| at(src, e))?;
    if meta.file_attributes() & 0x400 != 0 {
        return Err(format!("旧数据包含链接，停止迁移：{}", src.display()));
    }
    if meta.is_dir() {
        fs::create_dir(dst).map_err(|e| at(dst, e))?;
        for ent in fs::read_dir(src).map_err(|e| at(src, e))? {
            let ent = ent.map_err(|e| at(src, e))?;
            copy_tree(&ent.path(), &dst.join(ent.file_name()))?;
        }
    } else {
        let mut input = fs::File::open(src).map_err(|e| at(src, e))?;
        let mut output = fs::File::create_new(dst).map_err(|e| at(dst, e))?;
        let n = io::copy(&mut input, &mut output).map_err(|e| at(dst, e))?;
        if n != meta.len()
            || input.metadata().map_err(|e| at(src, e))?.modified().ok() != meta.modified().ok()
        {
            return Err(format!("复制期间旧数据发生变化：{}", src.display()));
        }
        output.sync_all().map_err(|e| at(dst, e))?;
    }
    Ok(())
}
fn publish(stage: &Path, dst: &Path) -> Result<()> {
    // Windows directory rename never replaces an existing nonempty directory.
    if exists(dst)? {
        fs::remove_dir(dst).map_err(|e| at(dst, e))?;
    }
    fs::rename(stage, dst).map_err(|e| at(dst, e))
}
fn migrate(old: &Path, paths: &Storage, pending: &Path) -> Result<()> {
    let suffix = format!(".import-{}-{}", std::process::id(), stamp());
    let data = paths.data.with_file_name(format!("{DATA}{suffix}"));
    let web = paths.web.with_file_name(format!("{WEB}{suffix}"));
    // Stage on each target volume. A failed copy never exposes partial data.
    fs::create_dir(&data).map_err(|e| at(&data, e))?;
    for entry in fs::read_dir(old).map_err(|e| at(old, e))? {
        let entry = entry.map_err(|e| at(old, e))?;
        if !entry
            .file_name()
            .to_string_lossy()
            .eq_ignore_ascii_case(WEB)
        {
            copy_tree(&entry.path(), &data.join(entry.file_name()))?;
        }
    }
    let profile = old.join(WEB);
    if exists(&profile)? {
        copy_tree(&profile, &web)?;
    }
    probe(&web)?;
    probe(&data)?;
    if occupied(&paths.data)? || occupied(&paths.web)? {
        return Err("目标已有数据，停止迁移".into());
    }
    // A power loss between the two renames must not start an empty profile.
    let mut marker = fs::File::create_new(pending).map_err(|e| at(pending, e))?;
    writeln!(
        marker,
        "{}\n{}\n{}",
        old.display(),
        data.display(),
        web.display()
    )
    .and_then(|_| marker.sync_all())
    .map_err(|e| at(pending, e))?;
    drop(marker);
    let result = publish(&data, &paths.data).and_then(|_| {
        if let Err(reason) = publish(&web, &paths.web) {
            fs::rename(&paths.data, &data).map_err(|e| format!("{reason}；回退失败：{e}"))?;
            return Err(reason);
        }
        Ok(())
    });
    if result.is_ok() || exists(&data)? {
        fs::remove_file(pending).map_err(|e| at(pending, e))?;
    }
    result
}
fn resolve(old: PathBuf, roaming: PathBuf, local: PathBuf) -> Result<Storage> {
    probe(&roaming)?;
    probe(&local)?;
    let paths = Storage {
        data: roaming.join(DATA),
        web: local.join(WEB),
    };
    let pending = local.join("migration.pending");
    if exists(&pending)? {
        return Err(format!(
            "上次迁移意外中断。请备份并核对两处目标，确认完整或移走两处目标后再移走标记：{}",
            pending.display()
        ));
    }
    if occupied(&paths.data)? || occupied(&paths.web)? {
        if old.is_dir() {
            log(
                &local,
                "existing: using new paths; legacy directory untouched",
            )?;
        }
    } else if exists(&old)? {
        let mut found = false;
        for name in [
            WEB,
            "snapshot.json",
            "display.txt",
            "snapshot.bak",
            "display.bak",
        ] {
            if exists(&old.join(name))? {
                found = true;
                break;
            }
        }
        if found {
            log(&local, "starting: copy legacy data")?;
            if let Err(e) = migrate(&old, &paths, &pending) {
                let _ = log(&local, &format!("failed: {e}"));
                return Err(e);
            }
            log(&local, "imported: legacy directory retained")?;
        }
    }
    ready(paths)
}
fn ready(paths: Storage) -> Result<Storage> {
    probe(&paths.data)?;
    probe(&paths.web)?;
    Ok(paths)
}
pub fn open() -> Result<Storage> {
    let exe = env::current_exe().map_err(|e| e.to_string())?;
    let old = exe
        .parent()
        .ok_or("无法确定程序目录")?
        .join("UserData")
        .join(DATA);
    if env::args_os().skip(1).any(|a| a == "--portable") {
        return ready(Storage {
            web: old.join(WEB),
            data: old,
        });
    }
    resolve(old, root("APPDATA")?, root("LOCALAPPDATA")?)
}
pub fn fatal(reason: &str) -> ! {
    #[link(name = "user32")]
    extern "system" {
        fn MessageBoxW(hwnd: isize, text: *const u16, title: *const u16, flags: u32) -> i32;
    }
    let wide = |s: &str| s.encode_utf16().chain(Some(0)).collect::<Vec<_>>();
    let text=wide(&format!("启动失败，未载入存档。\n{reason}\n请检查路径、写权限、可用空间及旧版是否已关闭。旧目录仍可通过 --portable 单独使用。"));
    unsafe {
        MessageBoxW(0, text.as_ptr(), wide("放置格雷：新巨像").as_ptr(), 0x10);
    }
    std::process::exit(1)
}
