mod db;
mod files;

use db::{AppError, MutationIn};
use serde_json::Value;
use std::path::PathBuf;
use std::sync::Mutex;
use tauri::{Manager, State};

/// 앱 데이터 폴더의 DB 연결. 열기·마이그레이션에 실패하면 그 오류를 들고 있다가
/// 화면이 처음 불러올 때 보여 준다(앱이 조용히 꺼지지 않도록).
struct AppDb {
    conn: Mutex<Result<rusqlite::Connection, AppError>>,
    data_dir: PathBuf,
    app_version: String,
}

fn stamp() -> String {
    chrono::Local::now().format("%Y%m%d_%H%M%S").to_string()
}

fn with_conn<T>(
    db: &State<'_, AppDb>,
    f: impl FnOnce(&mut rusqlite::Connection) -> Result<T, AppError>,
) -> Result<T, AppError> {
    let mut guard = db.conn.lock().map_err(|_| {
        AppError::new(
            "LOCK_FAILED",
            "잠시 문제가 생겼어요. 앱을 껐다가 다시 열어 주세요.",
            "mutex poisoned",
        )
    })?;
    match guard.as_mut() {
        Ok(conn) => f(conn),
        Err(e) => Err(e.clone()),
    }
}

/// 앱 시작 시 전체 데이터 읽기
#[tauri::command]
fn load_state(db: State<'_, AppDb>) -> Result<Value, AppError> {
    with_conn(&db, |conn| db::load_state(conn))
}

/// 명령 계층(`@siwon/commands`)이 만든 행 변경을 한 트랜잭션으로 저장. 반환값 = 다음 seq
#[tauri::command]
fn apply_mutations(
    db: State<'_, AppDb>,
    expected_next_seq: i64,
    mutations: Vec<MutationIn>,
) -> Result<i64, AppError> {
    with_conn(&db, |conn| {
        db::apply_mutations(conn, expected_next_seq, &mutations)
    })
}

/// 지금 백업. 업데이트 설치 직전(`pre-update-vX.Y.Z`) 등에서 부른다. 반환값 = 백업 파일 경로
#[tauri::command]
fn backup_now(db: State<'_, AppDb>, reason: String) -> Result<String, AppError> {
    let data_dir = db.data_dir.clone();
    with_conn(&db, |conn| {
        let dir = db::backup_dir(conn, &data_dir);
        db::backup_to(conn, &dir, &reason, &stamp()).map(|p| p.to_string_lossy().into_owned())
    })
}

/// 백업 화면에 보여 줄 것: 지금 백업 폴더와 그 안의 백업 파일(최근 것이 먼저)
#[derive(serde::Serialize)]
struct BackupList {
    dir: String,
    files: Vec<db::BackupFile>,
}

#[tauri::command]
fn list_backups(db: State<'_, AppDb>) -> Result<BackupList, AppError> {
    let data_dir = db.data_dir.clone();
    with_conn(&db, |conn| {
        let dir = db::backup_dir(conn, &data_dir);
        Ok(BackupList {
            files: db::list_backups(&dir),
            dir: dir.to_string_lossy().into_owned(),
        })
    })
}

/// 백업 폴더를 파일 탐색기로 열기 (없으면 만든 뒤)
#[tauri::command]
fn open_backup_folder(db: State<'_, AppDb>) -> Result<(), AppError> {
    let data_dir = db.data_dir.clone();
    let dir = with_conn(&db, |conn| Ok(db::backup_dir(conn, &data_dir)))?;
    std::fs::create_dir_all(&dir).map_err(|e| {
        AppError::new(
            "OPEN_FAILED",
            "백업 폴더를 열지 못했어요. 설정에서 백업 폴더를 다시 정해 주세요.",
            e.to_string(),
        )
    })?;
    files::reveal(&dir)
}

/// 지금 데이터의 요약 (복원 창의 "지금")
#[tauri::command]
fn data_summary(db: State<'_, AppDb>) -> Result<db::DataSummary, AppError> {
    with_conn(&db, |conn| db::summarize(conn))
}

/// 백업 파일 검사 + 요약 (복원 창의 "복원 후")
#[tauri::command]
fn inspect_backup(path: String) -> Result<db::DataSummary, AppError> {
    db::inspect_backup(&PathBuf::from(path))
}

/// 백업에서 복원. 지금 데이터를 먼저 백업한다. 끝나면 화면이 앱을 다시 시작한다
#[tauri::command]
fn restore_backup(db: State<'_, AppDb>, path: String) -> Result<String, AppError> {
    let data_dir = db.data_dir.clone();
    let version = db.app_version.clone();
    with_conn(&db, |conn| {
        let backups = db::backup_dir(conn, &data_dir);
        db::restore_from(conn, &PathBuf::from(&path), &version, &backups, &stamp())
            .map(|p| p.to_string_lossy().into_owned())
    })
}

/// 고른 위치에 백업 파일 만들기
#[tauri::command]
fn export_backup(db: State<'_, AppDb>, path: String) -> Result<(), AppError> {
    with_conn(&db, |conn| db::export_to(conn, &PathBuf::from(&path)))
}

/// 영수증 파일을 넣을 폴더: 문서 폴더 아래 '시원국반찬 영수증' (문서 폴더를 못 찾으면 앱 데이터 폴더)
fn receipts_root(app: &tauri::AppHandle, db: &State<'_, AppDb>) -> PathBuf {
    app.path()
        .document_dir()
        .unwrap_or_else(|_| db.data_dir.clone())
        .join(files::ROOT_NAME)
}

/// 영수증 PDF 저장. 반환값 = 저장한 폴더 경로
#[tauri::command]
fn save_receipt_files(
    app: tauri::AppHandle,
    db: State<'_, AppDb>,
    month: String,
    files: Vec<files::OutFile>,
) -> Result<String, AppError> {
    let root = receipts_root(&app, &db);
    files::write_files(&root, &month, &files).map(|p| p.to_string_lossy().into_owned())
}

/// 앱 창의 인쇄 창을 연다 (영수증 출력). 인쇄할 내용은 화면 쪽에서 준비한다
#[tauri::command]
fn print_window(window: tauri::WebviewWindow) -> Result<(), AppError> {
    window.print().map_err(|e| {
        AppError::new(
            "PRINT_FAILED",
            "인쇄 창을 열지 못했어요. 프린터가 연결되어 있는지 확인해 주세요.",
            e.to_string(),
        )
    })
}

/// 영수증 폴더를 파일 탐색기로 열기 (영수증 폴더 안쪽만)
#[tauri::command]
fn open_receipt_folder(
    app: tauri::AppHandle,
    db: State<'_, AppDb>,
    path: String,
) -> Result<(), AppError> {
    let root = receipts_root(&app, &db);
    let target = PathBuf::from(&path);
    if !files::is_inside(&root, &target) {
        return Err(AppError::new(
            "INVALID_INPUT",
            "영수증 폴더만 열 수 있어요.",
            path,
        ));
    }
    files::reveal(&target)
}

fn open_db(
    data_dir: &std::path::Path,
    app_version: &str,
) -> Result<rusqlite::Connection, AppError> {
    std::fs::create_dir_all(data_dir).map_err(|e| {
        AppError::new(
            "OPEN_FAILED",
            "데이터 폴더를 만들지 못했어요. 앱을 껐다가 다시 열어 주세요.",
            e.to_string(),
        )
    })?;
    let mut conn = db::open(&data_dir.join("siwon-billing.db"))?;
    let backups = db::backup_dir(&conn, data_dir);
    // 업데이트 후 첫 실행: 마이그레이션 직전 백업 (STORAGE_BACKUP.md)
    db::migrate(&mut conn, app_version, |c| {
        db::backup_to(
            c,
            &backups,
            &format!("pre-migrate-v{app_version}"),
            &stamp(),
        )
    })?;
    db::load_bundled_holidays(&mut conn)?;
    // 하루 한 번 자동 백업. 실패해도 앱은 연다(백업 폴더가 사라진 경우 등 — 백업 화면에서 다시 정할 수 있다)
    let backups = db::backup_dir(&conn, data_dir);
    if let Err(e) = db::daily_backup(&conn, &backups, &stamp()) {
        eprintln!("daily backup failed: {e}");
    }
    Ok(conn)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let data_dir = app.path().app_data_dir()?;
            let version = app.package_info().version.to_string();
            let conn = open_db(&data_dir, &version);
            if let Err(e) = &conn {
                eprintln!("db open failed: {e}");
            }
            app.manage(AppDb {
                conn: Mutex::new(conn),
                data_dir,
                app_version: version,
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            load_state,
            apply_mutations,
            backup_now,
            list_backups,
            open_backup_folder,
            data_summary,
            inspect_backup,
            restore_backup,
            export_backup,
            save_receipt_files,
            print_window,
            open_receipt_folder
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
