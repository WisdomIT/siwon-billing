//! 영수증 파일 저장 (RECEIPT.md 출력 형식).
//! 화면이 만든 PDF·PNG 바이트를 `<문서>/시원국반찬 영수증/<YYYY-MM>/` 아래에만 쓴다.
//! 파일 이름은 화면이 정하지만 폴더 밖으로 나가는 이름(`/`, `..`)은 거절한다.

use crate::db::AppError;
use base64::Engine;
use serde::Deserialize;
use std::path::{Path, PathBuf};

pub const ROOT_NAME: &str = "시원국반찬 영수증";

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OutFile {
    pub name: String,
    /// base64로 담은 파일 내용
    pub data_b64: String,
}

fn invalid(detail: impl Into<String>) -> AppError {
    AppError::new(
        "INVALID_INPUT",
        "영수증 파일 이름이 올바르지 않아요. 앱을 껐다가 다시 열어 주세요.",
        detail,
    )
}

fn io_err(e: std::io::Error) -> AppError {
    AppError::new(
        "SAVE_FAILED",
        "영수증 파일을 저장하지 못했어요. 문서 폴더에 저장할 공간이 있는지 확인해 주세요.",
        e.to_string(),
    )
}

/// 'YYYY-MM'
pub fn check_month(month: &str) -> Result<(), AppError> {
    let b = month.as_bytes();
    let ok = b.len() == 7
        && b[4] == b'-'
        && b.iter()
            .enumerate()
            .all(|(i, c)| i == 4 || c.is_ascii_digit());
    if ok {
        Ok(())
    } else {
        Err(invalid(format!("month {month}")))
    }
}

/// 폴더 구분자·상위 폴더·숨김 파일 없이, .pdf/.png만
pub fn check_name(name: &str) -> Result<(), AppError> {
    let bad = name.is_empty()
        || name.len() > 200
        || name.starts_with('.')
        || name.contains(['/', '\\', ':', '\0'])
        || name.contains("..")
        || !(name.ends_with(".pdf") || name.ends_with(".png"));
    if bad {
        Err(invalid(format!("name {name}")))
    } else {
        Ok(())
    }
}

/// 파일들을 `root/month/`에 쓴다. 같은 이름이 있으면 덮어쓴다(같은 달 같은 고객 = 같은 내용의 새 출력).
pub fn write_files(root: &Path, month: &str, files: &[OutFile]) -> Result<PathBuf, AppError> {
    check_month(month)?;
    for f in files {
        check_name(&f.name)?;
    }
    let dir = root.join(month);
    std::fs::create_dir_all(&dir).map_err(io_err)?;
    for f in files {
        let bytes = base64::engine::general_purpose::STANDARD
            .decode(&f.data_b64)
            .map_err(|e| invalid(e.to_string()))?;
        // 임시 파일에 쓴 뒤 이름을 바꿔, 쓰다 멈춰도 반쯤 쓴 파일이 남지 않게
        let tmp = dir.join(format!(".{}.tmp", f.name));
        std::fs::write(&tmp, &bytes).map_err(io_err)?;
        std::fs::rename(&tmp, dir.join(&f.name)).map_err(io_err)?;
    }
    Ok(dir)
}

/// 영수증 폴더 안쪽인지 (폴더 열기를 아무 경로에나 쓰지 못하게)
pub fn is_inside(root: &Path, path: &Path) -> bool {
    match (root.canonicalize(), path.canonicalize()) {
        (Ok(r), Ok(p)) => p.starts_with(r),
        _ => false,
    }
}

/// 파일 탐색기(Finder)로 폴더 열기
pub fn reveal(path: &Path) -> Result<(), AppError> {
    #[cfg(target_os = "windows")]
    let mut cmd = std::process::Command::new("explorer");
    #[cfg(target_os = "macos")]
    let mut cmd = std::process::Command::new("open");
    #[cfg(not(any(target_os = "windows", target_os = "macos")))]
    let mut cmd = std::process::Command::new("xdg-open");
    cmd.arg(path).spawn().map(|_| ()).map_err(|e| {
        AppError::new(
            "OPEN_FAILED",
            "폴더를 열지 못했어요. 문서 폴더의 '시원국반찬 영수증'에서 직접 찾아 주세요.",
            e.to_string(),
        )
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tmp_root(tag: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("siwon-files-{tag}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        std::fs::create_dir_all(&d).unwrap();
        d
    }

    fn file(name: &str, text: &str) -> OutFile {
        OutFile {
            name: name.into(),
            data_b64: base64::engine::general_purpose::STANDARD.encode(text),
        }
    }

    #[test]
    fn names_and_months() {
        assert!(check_month("2026-12").is_ok());
        for m in ["2026-1", "2026/12", "../2026", "2026-12/x"] {
            assert!(check_month(m).is_err(), "{m}");
        }
        assert!(check_name("2026-12_김씨네.pdf").is_ok());
        assert!(check_name("2026-12_(주)OO_거래명세서.png").is_ok());
        for n in [
            "",
            "../a.pdf",
            "a/b.pdf",
            "a\\b.png",
            ".hidden.pdf",
            "a.exe",
            "C:a.pdf",
        ] {
            assert!(check_name(n).is_err(), "{n}");
        }
    }

    #[test]
    fn writes_into_month_folder_and_overwrites() {
        let root = tmp_root("write");
        let dir = write_files(&root, "2026-12", &[file("a.pdf", "1"), file("b.png", "2")]).unwrap();
        assert_eq!(dir, root.join("2026-12"));
        assert_eq!(std::fs::read_to_string(dir.join("a.pdf")).unwrap(), "1");
        write_files(&root, "2026-12", &[file("a.pdf", "3")]).unwrap();
        assert_eq!(std::fs::read_to_string(dir.join("a.pdf")).unwrap(), "3");
        // 임시 파일이 남지 않는다
        let names: Vec<_> = std::fs::read_dir(&dir)
            .unwrap()
            .map(|e| e.unwrap().file_name().to_string_lossy().into_owned())
            .collect();
        assert!(names.iter().all(|n| !n.ends_with(".tmp")), "{names:?}");
        assert!(is_inside(&root, &dir));
        assert!(!is_inside(&root, &std::env::temp_dir()));
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn rejects_bad_name_before_writing_anything() {
        let root = tmp_root("bad");
        assert!(
            write_files(
                &root,
                "2026-12",
                &[file("ok.pdf", "1"), file("../x.pdf", "2")]
            )
            .is_err()
        );
        assert!(!root.join("2026-12").exists());
        let _ = std::fs::remove_dir_all(&root);
    }
}
