//! Stage a checked replacement alongside the save; never truncate the input.

use std::fs::{self, File, OpenOptions};
use std::io::{self, Read, Seek, Write};
use std::path::{Path, PathBuf};

const ERR_PATH: &str = "无法核对原始存档，请检查文件和访问权限。";
const ERR_LINK: &str = "拒绝写入链接文件。";
const ERR_READ_ONLY: &str = "存档为只读文件。";
const ERR_CHANGED: &str = "存档已被其他程序修改，请重新载入。";
const ERR_TEMP: &str = "无法创建或核验临时存档，请检查是否已在其他窗口写入。";
const ERR_REPLACE: &str = "无法原子替换存档，请检查文件是否被占用。";
const TEMP: &str = ".gtidle.tmp";

fn sibling(path: &Path, suffix: &str) -> PathBuf {
    let mut name = path.as_os_str().to_owned();
    name.push(suffix);
    PathBuf::from(name)
}

// Read at most the expected length plus one, even if the file keeps growing.
fn matches_bytes(file: &mut File, expected: &[u8]) -> io::Result<bool> {
    if file.metadata()?.len() != expected.len() as u64 {
        return Ok(false);
    }
    let mut buf = [0; 32 * 1024];
    for chunk in expected.chunks(buf.len()) {
        let part = &mut buf[..chunk.len()];
        file.read_exact(part)?;
        if part != chunk {
            return Ok(false);
        }
    }
    Ok(file.read(&mut buf[..1])? == 0)
}

// Stable std does not yet expose Windows MetadataExt::number_of_links.
#[cfg(windows)]
fn single_link(file: &File) -> Result<bool, &'static str> {
    use std::os::windows::io::{AsRawHandle, RawHandle};
    #[repr(C)]
    #[derive(Default)]
    struct FileInfo {
        attributes: u32,
        times: [[u32; 2]; 3],
        volume: u32,
        size: [u32; 2],
        links: u32,
        index: [u32; 2],
    }
    #[link(name = "kernel32")]
    extern "system" {
        fn GetFileInformationByHandle(file: RawHandle, info: *mut FileInfo) -> i32;
    }
    let mut info = FileInfo::default();
    // SAFETY: the live file owns the handle; FileInfo matches BY_HANDLE_FILE_INFORMATION.
    if unsafe { GetFileInformationByHandle(file.as_raw_handle(), &mut info) } == 0 {
        return Err(ERR_PATH);
    }
    Ok(info.links == 1)
}

fn check_input(path: &Path, original: &[u8]) -> Result<(), &'static str> {
    let meta = fs::symlink_metadata(path).map_err(|_| ERR_PATH)?;
    if meta.is_symlink() {
        return Err(ERR_LINK);
    }
    if !meta.is_file() {
        return Err(ERR_PATH);
    }
    if meta.permissions().readonly() {
        return Err(ERR_READ_ONLY);
    }
    let mut options = OpenOptions::new();
    options.read(true);
    #[cfg(windows)]
    {
        use std::os::windows::fs::{MetadataExt, OpenOptionsExt};
        // Reject reparse points, including those not classified as symlinks.
        if meta.file_attributes() & 0x400 != 0 {
            return Err(ERR_LINK);
        }
        options.share_mode(1); // FILE_SHARE_READ only while comparing.
    }
    let mut file = options.open(path).map_err(|_| ERR_PATH)?;
    #[cfg(windows)]
    if !single_link(&file)? {
        return Err(ERR_LINK);
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        if file.metadata().map_err(|_| ERR_PATH)?.nlink() != 1 {
            return Err(ERR_LINK);
        }
    }
    if !matches_bytes(&mut file, original).map_err(|_| ERR_PATH)? {
        return Err(ERR_CHANGED);
    }
    Ok(())
}

fn create(path: &Path) -> io::Result<File> {
    let mut options = OpenOptions::new();
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    #[cfg(windows)]
    {
        use std::os::windows::fs::OpenOptionsExt;
        options.share_mode(0);
    }
    options.read(true).write(true).create_new(true).open(path)
}

fn write_checked(file: &mut File, bytes: &[u8]) -> io::Result<()> {
    file.write_all(bytes)?;
    file.flush()?;
    file.sync_all()?;
    file.rewind()?;
    if !matches_bytes(file, bytes)? {
        return Err(io::ErrorKind::InvalidData.into());
    }
    Ok(())
}

/// Publish an already verified new save without ever replacing an existing path.
pub fn publish_new(path: &Path, bytes: &[u8]) -> Result<(), String> {
    let temp = sibling(path, TEMP);
    let mut file = create(&temp).map_err(|_| ERR_TEMP)?;
    let result = write_checked(&mut file, bytes).map_err(|_| ERR_TEMP.to_string());
    drop(file);
    let result = result.and_then(|_| {
        fs::hard_link(&temp, path).map_err(|e| format!("无法新建存档，拒绝覆盖已有文件。{e}"))
    });
    let _ = fs::remove_file(&temp);
    result
}

// On Windows a reader can temporarily deny FILE_SHARE_DELETE. Retry only
// the rename, never the game command. Recheck both generations after waiting.
#[cfg(windows)]
fn replace_after_read(
    temp: &Path,
    path: &Path,
    original: &[u8],
    updated: &[u8],
    mut wait: impl FnMut(std::time::Duration),
) -> Result<(), &'static str> {
    let mut delays = [10, 25, 50, 100, 200, 400, 800].into_iter();
    loop {
        match fs::rename(temp, path) {
            Ok(()) => return Ok(()),
            Err(e) if matches!(e.raw_os_error(), Some(5 | 32 | 33 | 80 | 183 | 1224)) => {
                let ms = delays.next().ok_or(ERR_REPLACE)?;
                wait(std::time::Duration::from_millis(ms));
                check_input(temp, updated).map_err(|_| ERR_TEMP)?;
                check_input(path, original)?;
            }
            Err(_) => return Err(ERR_REPLACE),
        }
    }
}

/// Atomically replace exactly the generation we last read or wrote.
pub fn commit(path: &Path, original: &[u8], updated: &[u8]) -> Result<(), String> {
    check_input(path, original)?;
    // A fixed, exclusively created sibling also serializes other CLI writers.
    // Never clean up a pre-existing temporary file, even if it looks stale.
    let temp = sibling(path, TEMP);
    let mut file = create(&temp).map_err(|_| ERR_TEMP)?;
    let prepared = write_checked(&mut file, updated)
        .map_err(|_| ERR_TEMP)
        .and_then(|_| check_input(path, original));
    drop(file); // Windows requires the exclusive handle closed before rename/removal.
    #[cfg(windows)]
    let result = prepared
        .and_then(|_| replace_after_read(&temp, path, original, updated, std::thread::sleep));
    #[cfg(not(windows))]
    let result = prepared.and_then(|_| fs::rename(&temp, path).map_err(|_| ERR_REPLACE));
    if result.is_err() {
        // A staged file changed during a retry no longer belongs to us.
        if prepared.is_err() || result != Err(ERR_TEMP) {
            let _ = fs::remove_file(&temp);
        }
    }
    result.map_err(String::from)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicUsize, Ordering};

    struct Fixture(PathBuf);
    impl Fixture {
        fn new() -> Self {
            static ID: AtomicUsize = AtomicUsize::new(0);
            let dir = std::env::temp_dir().join(format!(
                "gtidle-save-{}-{}",
                std::process::id(),
                ID.fetch_add(1, Ordering::Relaxed)
            ));
            fs::create_dir(&dir).unwrap();
            Self(dir)
        }
        fn save(&self) -> PathBuf {
            self.0.join("玩家 存档.json")
        }
    }
    impl Drop for Fixture {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn successive_saves_create_no_backups() {
        let dir = Fixture::new();
        let p = dir.save();
        let old = b"\xef\xbb\xbf{ }\r\n";
        fs::write(&p, old).unwrap();
        commit(&p, old, b"{}").unwrap();
        commit(&p, b"{}", b"[]").unwrap();
        assert_eq!(fs::read(&p).unwrap(), b"[]");
        assert_eq!(fs::read_dir(&dir.0).unwrap().count(), 1);
        assert!(!sibling(&p, TEMP).exists());
    }

    #[test]
    fn rejects_stale_bytes_and_read_only_input() {
        let dir = Fixture::new();
        let p = dir.save();
        fs::write(&p, b"actual").unwrap();
        for stale in [b"actual!".as_slice(), b"ac", b"secret"] {
            assert_eq!(commit(&p, stale, b"new").unwrap_err(), ERR_CHANGED);
        }
        let perm = fs::metadata(&p).unwrap().permissions();
        let mut ro = perm.clone();
        ro.set_readonly(true);
        fs::set_permissions(&p, ro).unwrap();
        let error = commit(&p, b"actual", b"new").unwrap_err();
        fs::set_permissions(&p, perm).unwrap();
        assert_eq!(error, ERR_READ_ONLY);
        assert_eq!(fs::read(&p).unwrap(), b"actual");
        assert!(!sibling(&p, ".bak").exists());
    }

    #[test]
    fn leaves_another_writers_temp_untouched() {
        let dir = Fixture::new();
        let p = dir.save();
        fs::write(&p, b"old").unwrap();
        fs::write(sibling(&p, TEMP), b"busy").unwrap();
        assert_eq!(commit(&p, b"old", b"new").unwrap_err(), ERR_TEMP);
        assert_eq!(fs::read(&p).unwrap(), b"old");
        assert_eq!(fs::read(sibling(&p, TEMP)).unwrap(), b"busy");
        assert!(!sibling(&p, ".bak").exists());
    }

    #[cfg(windows)]
    #[test]
    fn retry_rechecks_original_and_staged_generations_after_reader_exits() {
        use std::os::windows::fs::OpenOptionsExt;
        for edit in ["none", "original", "staged"] {
            let dir = Fixture::new();
            let p = dir.save();
            let temp = sibling(&p, TEMP);
            fs::write(&p, b"old").unwrap();
            fs::write(&temp, b"new").unwrap();
            let mut lock = Some(
                OpenOptions::new()
                    .read(true)
                    .share_mode(1)
                    .open(&p)
                    .unwrap(),
            );
            let result = replace_after_read(&temp, &p, b"old", b"new", |_| {
                drop(lock.take());
                match edit {
                    "original" => fs::write(&p, b"ext").unwrap(),
                    "staged" => fs::write(&temp, b"ext").unwrap(),
                    _ => {}
                }
            });
            assert!(lock.is_none());
            match edit {
                "original" => {
                    assert_eq!(result, Err(ERR_CHANGED));
                    assert_eq!(fs::read(&p).unwrap(), b"ext");
                }
                "staged" => {
                    assert_eq!(result, Err(ERR_TEMP));
                    assert_eq!(fs::read(&p).unwrap(), b"old");
                    assert_eq!(fs::read(&temp).unwrap(), b"ext");
                }
                _ => {
                    result.unwrap();
                    assert_eq!(fs::read(&p).unwrap(), b"new");
                    assert!(!temp.exists());
                }
            }
        }
    }

    #[cfg(windows)]
    #[test]
    fn blocked_rename_keeps_input_but_removes_temp() {
        use std::os::windows::fs::OpenOptionsExt;
        let dir = Fixture::new();
        let p = dir.save();
        fs::write(&p, b"old").unwrap();
        let lock = OpenOptions::new()
            .read(true)
            .share_mode(1)
            .open(&p)
            .unwrap();
        let result = commit(&p, b"old", b"new");
        drop(lock);
        assert_eq!(result.unwrap_err(), ERR_REPLACE);
        assert_eq!(fs::read(&p).unwrap(), b"old");
        assert_eq!(fs::read_dir(&dir.0).unwrap().count(), 1);
        assert!(!sibling(&p, TEMP).exists());
    }

    #[cfg(any(unix, windows))]
    #[test]
    fn rejects_hard_links() {
        let dir = Fixture::new();
        let p = dir.save();
        fs::write(&p, b"old").unwrap();
        fs::hard_link(&p, dir.0.join("alias")).unwrap();
        assert_eq!(commit(&p, b"old", b"new").unwrap_err(), ERR_LINK);
        assert_eq!(fs::read(&p).unwrap(), b"old");
    }

    #[cfg(unix)]
    #[test]
    fn rejects_symlinks() {
        let dir = Fixture::new();
        let p = dir.save();
        let link = dir.0.join("alias");
        fs::write(&p, b"old").unwrap();
        std::os::unix::fs::symlink(&p, &link).unwrap();
        assert_eq!(commit(&link, b"old", b"new").unwrap_err(), ERR_LINK);
        assert_eq!(fs::read(&p).unwrap(), b"old");
    }
}
