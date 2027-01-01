//! SQLite 저장소 (docs/DATA_MODEL.md, docs/STORAGE_BACKUP.md)
//!
//! 이 모듈은 계산하지 않는다. 명령 계층(`packages/commands`)이 만든 행 단위 변경을
//! 한 트랜잭션으로 저장하고, 앱 시작 시 전체 상태를 읽어 준다.
//! SQL 식별자(테이블·컬럼 이름)는 항상 아래 `TABLES` 목록에서만 가져온다.

use rusqlite::types::{Value as SqlValue, ValueRef};
use rusqlite::{Connection, OpenFlags, OptionalExtension, params_from_iter};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use std::path::{Path, PathBuf};

/// 순번 마이그레이션. 앞으로만 간다(forward-only).
pub const MIGRATIONS: &[(i64, &str)] = &[
    (1, include_str!("../migrations/0001_init.sql")),
    (2, include_str!("../migrations/0002_price_plans.sql")),
    (
        3,
        include_str!("../migrations/0003_store_day_exceptions.sql"),
    ),
    (4, include_str!("../migrations/0004_quantity_mode.sql")),
    (5, include_str!("../migrations/0005_plan_composition.sql")),
];

pub struct TableDef {
    pub name: &'static str,
    pub pk: &'static [&'static str],
    pub columns: &'static [&'static str],
}

/// `packages/commands/src/schema.ts`와 같아야 한다 (테스트로 SQL과 대조).
pub const TABLES: &[TableDef] = &[
    TableDef {
        name: "meta",
        pk: &["key"],
        columns: &["key", "value"],
    },
    TableDef {
        name: "settings",
        pk: &["key"],
        columns: &["key", "value"],
    },
    TableDef {
        name: "store_price_versions",
        pk: &["id"],
        columns: &[
            "id",
            "effective_from",
            "unit_price",
            "created_seq",
            "created_at",
        ],
    },
    TableDef {
        name: "customers",
        pk: &["id"],
        columns: &[
            "id",
            "type",
            "name",
            "unit_label",
            "phone",
            "address",
            "biz_no",
            "contact_name",
            "receipt_style",
            "memo",
            "sort_order",
            "archived_at",
            "created_at",
        ],
    },
    TableDef {
        name: "pattern_versions",
        pk: &["id"],
        columns: &[
            "id",
            "customer_id",
            "effective_from",
            "mon",
            "tue",
            "wed",
            "thu",
            "fri",
            "sat",
            "sun",
            "created_seq",
            "created_at",
            "quantity_mode",
        ],
    },
    TableDef {
        name: "customer_price_versions",
        pk: &["id"],
        columns: &[
            "id",
            "customer_id",
            "effective_from",
            "mode",
            "unit_price",
            "plan_id",
            "created_seq",
            "created_at",
        ],
    },
    TableDef {
        name: "price_plans",
        pk: &["id"],
        columns: &[
            "id",
            "name",
            "sort_order",
            "archived_at",
            "created_at",
            "kind",
            "soup_count",
            "side_count",
            "per_week",
        ],
    },
    TableDef {
        name: "price_plan_versions",
        pk: &["id"],
        columns: &[
            "id",
            "plan_id",
            "effective_from",
            "unit_price",
            "created_seq",
            "created_at",
        ],
    },
    TableDef {
        name: "holidays",
        pk: &["date"],
        columns: &["date", "name", "source"],
    },
    TableDef {
        name: "store_days",
        pk: &["date"],
        columns: &["date", "kind", "move_to", "public_note", "internal_memo"],
    },
    TableDef {
        name: "store_day_exceptions",
        pk: &["date", "customer_id"],
        columns: &["date", "customer_id", "action", "move_to"],
    },
    TableDef {
        name: "day_overrides",
        pk: &["customer_id", "date"],
        columns: &[
            "customer_id",
            "date",
            "quantity",
            "unit_price",
            "public_note",
            "internal_memo",
        ],
    },
    TableDef {
        name: "adjustments",
        pk: &["id"],
        columns: &[
            "id",
            "customer_id",
            "month",
            "kind",
            "value",
            "public_label",
            "internal_memo",
            "sort_order",
            "created_at",
        ],
    },
    TableDef {
        name: "invoices",
        pk: &["id"],
        columns: &[
            "id",
            "customer_id",
            "month",
            "version",
            "status",
            "total",
            "prev_balance",
            "snapshot_json",
            "engine_version",
            "issued_at",
            "voided_at",
            "void_reason",
        ],
    },
    TableDef {
        name: "payments",
        pk: &["id"],
        columns: &[
            "id",
            "customer_id",
            "paid_on",
            "amount",
            "method",
            "memo",
            "created_at",
        ],
    },
    TableDef {
        name: "command_log",
        pk: &["seq"],
        columns: &[
            "seq",
            "batch_id",
            "type",
            "summary",
            "payload_json",
            "inverse_json",
            "origin",
            "retroactive",
            "undone_at",
            "redo_dropped_at",
            "created_at",
        ],
    },
];

/// 화면에 보여 줄 오류. `message`는 사장님용 문장, `detail`은 개발자용(화면에 그대로 내지 않음).
#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct AppError {
    pub code: &'static str,
    pub message: String,
    pub detail: String,
}

impl AppError {
    pub fn new(code: &'static str, message: &str, detail: impl Into<String>) -> Self {
        Self {
            code,
            message: message.to_string(),
            detail: detail.into(),
        }
    }
}

impl std::fmt::Display for AppError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{}: {} ({})", self.code, self.message, self.detail)
    }
}

const MSG_OPEN: &str =
    "데이터 파일을 열지 못했어요. 앱을 껐다가 다시 열어 보고, 계속되면 백업에서 복원해 주세요.";
const MSG_TOO_NEW: &str =
    "이 데이터는 더 새 버전의 앱에서 만든 거예요. 앱을 먼저 업데이트해 주세요.";
const MSG_MIGRATE: &str = "새 버전에 맞게 데이터를 바꾸지 못했어요. 데이터는 바뀌지 않았어요. 업데이트 직전 백업이 백업 폴더에 있어요.";
const MSG_SAVE: &str = "저장하지 못했어요. 바꾼 내용은 적용되지 않았어요. 다시 해 보세요.";
const MSG_OUT_OF_SYNC: &str = "저장된 데이터가 화면과 달라요. 앱을 껐다가 다시 열어 주세요.";
const MSG_BACKUP: &str =
    "백업 파일을 만들지 못했어요. 백업 폴더가 있는지, 저장 공간이 남아 있는지 확인해 주세요.";

fn sql_err(code: &'static str, message: &'static str) -> impl Fn(rusqlite::Error) -> AppError {
    move |e| AppError::new(code, message, e.to_string())
}

pub fn open(path: &Path) -> Result<Connection, AppError> {
    let conn = Connection::open(path).map_err(sql_err("OPEN_FAILED", MSG_OPEN))?;
    configure(&conn)?;
    Ok(conn)
}

pub fn configure(conn: &Connection) -> Result<(), AppError> {
    conn.query_row("PRAGMA journal_mode=WAL", [], |_| Ok(()))
        .map_err(sql_err("OPEN_FAILED", MSG_OPEN))?;
    conn.execute_batch("PRAGMA foreign_keys=ON; PRAGMA synchronous=NORMAL;")
        .map_err(sql_err("OPEN_FAILED", MSG_OPEN))
}

#[cfg(test)]
fn latest_schema_version() -> i64 {
    MIGRATIONS.last().map(|(v, _)| *v).unwrap_or(0)
}

/// 0 = 빈 DB
pub fn schema_version(conn: &Connection) -> Result<i64, AppError> {
    let has_meta: bool = conn
        .query_row(
            "SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE type='table' AND name='meta')",
            [],
            |r| r.get(0),
        )
        .map_err(sql_err("OPEN_FAILED", MSG_OPEN))?;
    if !has_meta {
        return Ok(0);
    }
    let v: Option<String> = conn
        .query_row(
            "SELECT value FROM meta WHERE key='schema_version'",
            [],
            |r| r.get(0),
        )
        .optional()
        .map_err(sql_err("OPEN_FAILED", MSG_OPEN))?;
    Ok(v.and_then(|s| s.parse().ok()).unwrap_or(0))
}

fn set_meta(conn: &Connection, key: &str, value: &str) -> rusqlite::Result<()> {
    conn.execute(
        "INSERT INTO meta(key, value) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        [key, value],
    )
    .map(|_| ())
}

/// 마이그레이션. 이미 쓰던 DB를 바꿀 때는 먼저 `backup`을 부른다(STORAGE_BACKUP.md "업데이트와의 관계").
/// 각 마이그레이션은 트랜잭션 안에서 실행되고, 실패하면 그 단계는 롤백된다.
pub fn migrate(
    conn: &mut Connection,
    app_version: &str,
    backup: impl FnOnce(&Connection) -> Result<PathBuf, AppError>,
) -> Result<(), AppError> {
    migrate_with(conn, MIGRATIONS, app_version, backup)
}

fn migrate_with(
    conn: &mut Connection,
    migrations: &[(i64, &str)],
    app_version: &str,
    backup: impl FnOnce(&Connection) -> Result<PathBuf, AppError>,
) -> Result<(), AppError> {
    let current = schema_version(conn)?;
    let latest = migrations.last().map(|(v, _)| *v).unwrap_or(0);
    if current > latest {
        return Err(AppError::new(
            "SCHEMA_TOO_NEW",
            MSG_TOO_NEW,
            format!("db schema {current} > app schema {latest}"),
        ));
    }
    if current > 0 && current < latest {
        backup(conn)?;
    }
    for (version, sql) in migrations.iter().filter(|(v, _)| *v > current) {
        let tx = conn
            .transaction()
            .map_err(sql_err("MIGRATION_FAILED", MSG_MIGRATE))?;
        tx.execute_batch(sql)
            .and_then(|_| set_meta(&tx, "schema_version", &version.to_string()))
            .and_then(|_| tx.commit())
            .map_err(|e| {
                AppError::new(
                    "MIGRATION_FAILED",
                    MSG_MIGRATE,
                    format!("migration {version}: {e}"),
                )
            })?;
    }
    set_meta(conn, "app_version_last_run", app_version)
        .map_err(sql_err("MIGRATION_FAILED", MSG_MIGRATE))
}

fn json_to_sql(v: &Value, what: &str) -> Result<SqlValue, AppError> {
    let bad = |why: &str| AppError::new("INVALID_MUTATION", MSG_SAVE, format!("{what}: {why}"));
    Ok(match v {
        Value::Null => SqlValue::Null,
        Value::Bool(b) => SqlValue::Integer(i64::from(*b)),
        // 금액·수량은 정수만 (AGENTS.md 절대 규칙 1)
        Value::Number(n) => SqlValue::Integer(n.as_i64().ok_or_else(|| bad("정수가 아님"))?),
        Value::String(s) => SqlValue::Text(s.clone()),
        _ => return Err(bad("지원하지 않는 값")),
    })
}

fn sql_to_json(v: ValueRef<'_>) -> Value {
    match v {
        ValueRef::Null => Value::Null,
        ValueRef::Integer(i) => Value::from(i),
        ValueRef::Real(f) => Value::from(f),
        ValueRef::Text(t) => Value::String(String::from_utf8_lossy(t).into_owned()),
        ValueRef::Blob(_) => Value::Null,
    }
}

fn table_def(name: &str) -> Result<&'static TableDef, AppError> {
    TABLES.iter().find(|t| t.name == name).ok_or_else(|| {
        AppError::new(
            "INVALID_MUTATION",
            MSG_SAVE,
            format!("알 수 없는 테이블 {name}"),
        )
    })
}

fn select_sql(def: &TableDef) -> String {
    format!("SELECT {} FROM {}", def.columns.join(", "), def.name)
}

fn row_to_map(def: &TableDef, row: &rusqlite::Row<'_>) -> rusqlite::Result<Map<String, Value>> {
    let mut m = Map::new();
    for (i, col) in def.columns.iter().enumerate() {
        m.insert((*col).to_string(), sql_to_json(row.get_ref(i)?));
    }
    Ok(m)
}

/// 앱이 들고 있을 전체 상태 `{ 테이블: [행...] }`
pub fn load_state(conn: &Connection) -> Result<Value, AppError> {
    let mut out = Map::new();
    for def in TABLES {
        let sql = format!("{} ORDER BY {}", select_sql(def), def.pk.join(", "));
        let mut stmt = conn
            .prepare(&sql)
            .map_err(sql_err("LOAD_FAILED", MSG_OPEN))?;
        let rows = stmt
            .query_map([], |r| row_to_map(def, r))
            .and_then(|it| it.collect::<rusqlite::Result<Vec<_>>>())
            .map_err(sql_err("LOAD_FAILED", MSG_OPEN))?;
        out.insert(
            def.name.to_string(),
            Value::Array(rows.into_iter().map(Value::Object).collect()),
        );
    }
    Ok(Value::Object(out))
}

#[derive(Debug, Deserialize)]
pub struct MutationIn {
    pub table: String,
    pub before: Option<Map<String, Value>>,
    pub after: Option<Map<String, Value>>,
}

fn key_values(def: &TableDef, row: &Map<String, Value>) -> Result<Vec<SqlValue>, AppError> {
    def.pk
        .iter()
        .map(|k| {
            let v = row.get(*k).ok_or_else(|| {
                AppError::new(
                    "INVALID_MUTATION",
                    MSG_SAVE,
                    format!("{}: 키 {k} 없음", def.name),
                )
            })?;
            json_to_sql(v, k)
        })
        .collect()
}

fn where_pk(def: &TableDef) -> String {
    def.pk
        .iter()
        .enumerate()
        .map(|(i, k)| format!("{k} = ?{}", i + 1))
        .collect::<Vec<_>>()
        .join(" AND ")
}

fn current_row(
    conn: &Connection,
    def: &TableDef,
    key: &[SqlValue],
) -> Result<Option<Map<String, Value>>, AppError> {
    let sql = format!("{} WHERE {}", select_sql(def), where_pk(def));
    conn.query_row(&sql, params_from_iter(key.iter()), |r| row_to_map(def, r))
        .optional()
        .map_err(sql_err("SAVE_FAILED", MSG_SAVE))
}

fn next_seq(conn: &Connection) -> Result<i64, AppError> {
    conn.query_row(
        "SELECT COALESCE(MAX(seq), 0) + 1 FROM command_log",
        [],
        |r| r.get(0),
    )
    .map_err(sql_err("SAVE_FAILED", MSG_SAVE))
}

/// 명령 계층이 만든 행 변경을 순서대로, 한 트랜잭션으로 저장한다. 하나라도 실패하면 전부 취소.
/// - `expected_next_seq`: 앱이 아는 다음 seq. DB와 다르면 앱 상태가 오래된 것이므로 거부.
/// - 각 변경의 `before`가 지금 DB의 행과 다르면 거부(앱 상태와 DB가 어긋남).
pub fn apply_mutations(
    conn: &mut Connection,
    expected_next_seq: i64,
    mutations: &[MutationIn],
) -> Result<i64, AppError> {
    let tx = conn
        .transaction()
        .map_err(sql_err("SAVE_FAILED", MSG_SAVE))?;
    let actual = next_seq(&tx)?;
    if actual != expected_next_seq {
        return Err(AppError::new(
            "OUT_OF_SYNC",
            MSG_OUT_OF_SYNC,
            format!("next seq: app {expected_next_seq}, db {actual}"),
        ));
    }
    for (i, m) in mutations.iter().enumerate() {
        let def = table_def(&m.table)?;
        let key_row =
            m.after.as_ref().or(m.before.as_ref()).ok_or_else(|| {
                AppError::new("INVALID_MUTATION", MSG_SAVE, format!("#{i}: 행 없음"))
            })?;
        let key = key_values(def, key_row)?;
        if current_row(&tx, def, &key)? != m.before {
            return Err(AppError::new(
                "OUT_OF_SYNC",
                MSG_OUT_OF_SYNC,
                format!("#{i} {}: 이전 값이 DB와 다름", def.name),
            ));
        }
        match &m.after {
            None => {
                let sql = format!("DELETE FROM {} WHERE {}", def.name, where_pk(def));
                tx.execute(&sql, params_from_iter(key.iter()))
                    .map_err(sql_err("SAVE_FAILED", MSG_SAVE))?;
            }
            Some(after) => {
                if after.len() != def.columns.len()
                    || !def.columns.iter().all(|c| after.contains_key(*c))
                {
                    return Err(AppError::new(
                        "INVALID_MUTATION",
                        MSG_SAVE,
                        format!("#{i} {}: 컬럼이 맞지 않음", def.name),
                    ));
                }
                let values = def
                    .columns
                    .iter()
                    .map(|c| json_to_sql(&after[*c], c))
                    .collect::<Result<Vec<_>, _>>()?;
                let placeholders = (1..=def.columns.len())
                    .map(|n| format!("?{n}"))
                    .collect::<Vec<_>>();
                let updates = def
                    .columns
                    .iter()
                    .filter(|c| !def.pk.contains(c))
                    .map(|c| format!("{c} = excluded.{c}"))
                    .collect::<Vec<_>>();
                let sql = format!(
                    "INSERT INTO {} ({}) VALUES ({}) ON CONFLICT({}) DO UPDATE SET {}",
                    def.name,
                    def.columns.join(", "),
                    placeholders.join(", "),
                    def.pk.join(", "),
                    updates.join(", "),
                );
                tx.execute(&sql, params_from_iter(values.iter()))
                    .map_err(|e| {
                        AppError::new("SAVE_FAILED", MSG_SAVE, format!("#{i} {}: {e}", def.name))
                    })?;
            }
        }
    }
    let next = next_seq(&tx)?;
    tx.commit().map_err(sql_err("SAVE_FAILED", MSG_SAVE))?;
    Ok(next)
}

/// 앱에 포함된 연도별 공휴일 (data/holidays). 새 연도 파일이 추가되면 업데이트 후 자동 적재.
pub const BUNDLED_HOLIDAYS: &[(&str, &str)] = &[
    ("2026", include_str!("../../../../data/holidays/2026.json")),
    ("2027", include_str!("../../../../data/holidays/2027.json")),
];

#[derive(Deserialize)]
struct HolidayIn {
    date: String,
    name: String,
}

/// 아직 적재하지 않은 연도의 공휴일을 `holidays`에 넣는다(source='bundled').
/// 이미 있는 날짜(사장님이 직접 넣은 것 포함)는 건드리지 않는다. 한 번 적재한 연도는
/// `meta.holidays_loaded`에 남겨, 사장님이 지운 공휴일이 다시 생기지 않게 한다.
pub fn load_bundled_holidays(conn: &mut Connection) -> Result<usize, AppError> {
    let err = sql_err("HOLIDAYS_FAILED", MSG_OPEN);
    let loaded: String = conn
        .query_row(
            "SELECT value FROM meta WHERE key='holidays_loaded'",
            [],
            |r| r.get(0),
        )
        .optional()
        .map_err(&err)?
        .unwrap_or_default();
    let mut years: Vec<String> = loaded
        .split(',')
        .filter(|s| !s.is_empty())
        .map(str::to_string)
        .collect();
    let tx = conn.transaction().map_err(&err)?;
    let mut inserted = 0;
    for (year, json) in BUNDLED_HOLIDAYS {
        if years.iter().any(|y| y == year) {
            continue;
        }
        let list: Vec<HolidayIn> = serde_json::from_str(json).map_err(|e| {
            AppError::new("HOLIDAYS_FAILED", MSG_OPEN, format!("holidays {year}: {e}"))
        })?;
        for h in list {
            inserted += tx
                .execute(
                    "INSERT INTO holidays(date, name, source) VALUES (?1, ?2, 'bundled') ON CONFLICT(date) DO NOTHING",
                    [&h.date, &h.name],
                )
                .map_err(&err)?;
        }
        years.push((*year).to_string());
    }
    set_meta(&tx, "holidays_loaded", &years.join(",")).map_err(&err)?;
    tx.commit().map_err(&err)?;
    Ok(inserted)
}

/// 백업 파일 이름에 쓰는 사유: 영문 소문자·숫자·`.`·`-`만
fn clean_reason(reason: &str) -> String {
    let s: String = reason
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '.' || c == '-' {
                c.to_ascii_lowercase()
            } else {
                '-'
            }
        })
        .take(40)
        .collect();
    if s.is_empty() {
        "manual".to_string()
    } else {
        s
    }
}

/// `VACUUM INTO`로 실행 중에도 일관된 사본을 만들고, 열어서 무결성·스키마 버전을 확인한다.
/// `stamp`는 'YYYYMMDD_HHMMSS' (호출하는 쪽의 현지 시각).
pub fn backup_to(
    conn: &Connection,
    dir: &Path,
    reason: &str,
    stamp: &str,
) -> Result<PathBuf, AppError> {
    std::fs::create_dir_all(dir).map_err(|e| {
        AppError::new(
            "BACKUP_FAILED",
            MSG_BACKUP,
            format!("{}: {e}", dir.display()),
        )
    })?;
    let base = format!("siwon-billing_{stamp}_{}", clean_reason(reason));
    let mut path = dir.join(format!("{base}.db"));
    let mut n = 2;
    while path.exists() {
        path = dir.join(format!("{base}_{n}.db"));
        n += 1;
    }
    let target = path.to_string_lossy().into_owned();
    conn.execute("VACUUM INTO ?1", [&target])
        .map_err(sql_err("BACKUP_FAILED", MSG_BACKUP))?;

    let check = Connection::open_with_flags(&path, OpenFlags::SQLITE_OPEN_READ_ONLY)
        .map_err(sql_err("BACKUP_FAILED", MSG_BACKUP))?;
    let ok: String = check
        .query_row("PRAGMA integrity_check", [], |r| r.get(0))
        .map_err(sql_err("BACKUP_FAILED", MSG_BACKUP))?;
    if ok != "ok" || schema_version(&check)? != schema_version(conn)? {
        return Err(AppError::new(
            "BACKUP_FAILED",
            MSG_BACKUP,
            format!("검사 실패: {ok}"),
        ));
    }
    Ok(path)
}

/// 설정의 백업 폴더(비어 있으면 앱 데이터 폴더/backups)
pub fn backup_dir(conn: &Connection, data_dir: &Path) -> PathBuf {
    let custom: Option<String> = conn
        .query_row(
            "SELECT value FROM settings WHERE key='backup_dir'",
            [],
            |r| r.get(0),
        )
        .optional()
        .ok()
        .flatten()
        .filter(|s: &String| !s.trim().is_empty());
    custom
        .map(PathBuf::from)
        .unwrap_or_else(|| data_dir.join("backups"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn fresh() -> Connection {
        let mut conn = Connection::open_in_memory().unwrap();
        conn.execute_batch("PRAGMA foreign_keys=ON;").unwrap();
        migrate(&mut conn, "0.0.0-test", |_| {
            panic!("빈 DB는 백업하지 않는다")
        })
        .unwrap();
        conn
    }

    fn obj(v: Value) -> Map<String, Value> {
        v.as_object().unwrap().clone()
    }

    fn m(table: &str, before: Option<Value>, after: Option<Value>) -> MutationIn {
        MutationIn {
            table: table.into(),
            before: before.map(obj),
            after: after.map(obj),
        }
    }

    fn customer(id: i64, name: &str) -> Value {
        json!({"id": id, "type": "household", "name": name, "unit_label": "회", "phone": null,
               "address": null, "biz_no": null, "contact_name": null, "receipt_style": "auto",
               "memo": null, "sort_order": 0, "archived_at": null, "created_at": "2026-12-01T10:00:00+09:00"})
    }

    fn log(seq: i64) -> Value {
        json!({"seq": seq, "batch_id": format!("b{seq}"), "type": "customer.create", "summary": "",
               "payload_json": "{}", "inverse_json": "[]", "origin": "ui", "retroactive": 0,
               "undone_at": null, "redo_dropped_at": null, "created_at": "2026-12-01T10:00:00+09:00"})
    }

    #[test]
    fn bundled_holidays_load_once_and_keep_manual() {
        let mut conn = fresh();
        conn.execute(
            "INSERT INTO holidays(date, name, source) VALUES ('2026-12-25', '가게 행사', 'manual')",
            [],
        )
        .unwrap();
        let n = load_bundled_holidays(&mut conn).unwrap();
        assert!(n > 30, "{n}");
        let name: String = conn
            .query_row(
                "SELECT name FROM holidays WHERE date='2026-12-25'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(name, "가게 행사");
        // 사장님이 지운 공휴일은 다시 생기지 않는다
        conn.execute("DELETE FROM holidays WHERE date='2026-01-01'", [])
            .unwrap();
        assert_eq!(load_bundled_holidays(&mut conn).unwrap(), 0);
        let count: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM holidays WHERE date='2026-01-01'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(count, 0);
    }

    #[test]
    fn bundled_holiday_files_are_valid() {
        for (year, json) in BUNDLED_HOLIDAYS {
            let list: Vec<HolidayIn> = serde_json::from_str(json).unwrap();
            assert!(!list.is_empty());
            for h in list {
                assert!(h.date.starts_with(&format!("{year}-")), "{}", h.date);
                assert_eq!(h.date.len(), 10);
                assert!(!h.name.trim().is_empty());
            }
        }
    }

    #[test]
    fn tables_match_migrated_schema() {
        let conn = fresh();
        let mut names: Vec<String> = conn
            .prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name")
            .unwrap()
            .query_map([], |r| r.get(0))
            .unwrap()
            .map(Result::unwrap)
            .collect();
        let mut expected: Vec<String> = TABLES.iter().map(|t| t.name.to_string()).collect();
        names.sort();
        expected.sort();
        assert_eq!(names, expected);
        for def in TABLES {
            let cols: Vec<(String, i64)> = conn
                .prepare(&format!("PRAGMA table_info({})", def.name))
                .unwrap()
                .query_map([], |r| Ok((r.get(1)?, r.get(5)?)))
                .unwrap()
                .map(Result::unwrap)
                .collect();
            let names: Vec<&str> = cols.iter().map(|(n, _)| n.as_str()).collect();
            assert_eq!(names, def.columns, "{} 컬럼", def.name);
            let mut pk: Vec<(i64, &str)> = cols
                .iter()
                .filter(|(_, p)| *p > 0)
                .map(|(n, p)| (*p, n.as_str()))
                .collect();
            pk.sort();
            let pk: Vec<&str> = pk.into_iter().map(|(_, n)| n).collect();
            assert_eq!(pk, def.pk, "{} 기본키", def.name);
        }
    }

    #[test]
    fn migrate_sets_meta_and_is_idempotent() {
        let mut conn = fresh();
        assert_eq!(schema_version(&conn).unwrap(), latest_schema_version());
        migrate(&mut conn, "0.2.0", |_| panic!("최신이면 백업하지 않는다")).unwrap();
        let v: String = conn
            .query_row(
                "SELECT value FROM meta WHERE key='app_version_last_run'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(v, "0.2.0");
    }

    #[test]
    fn refuses_newer_schema() {
        let mut conn = fresh();
        set_meta(&conn, "schema_version", "999").unwrap();
        let err = migrate(&mut conn, "0.2.0", |_| unreachable!()).unwrap_err();
        assert_eq!(err.code, "SCHEMA_TOO_NEW");
    }

    #[test]
    fn insert_update_delete_roundtrip() {
        let mut conn = fresh();
        let next = apply_mutations(
            &mut conn,
            1,
            &[
                m("customers", None, Some(customer(1, "김씨네"))),
                m("command_log", None, Some(log(1))),
            ],
        )
        .unwrap();
        assert_eq!(next, 2);
        apply_mutations(
            &mut conn,
            2,
            &[
                m(
                    "customers",
                    Some(customer(1, "김씨네")),
                    Some(customer(1, "김씨 댁")),
                ),
                m("command_log", None, Some(log(2))),
            ],
        )
        .unwrap();
        let state = load_state(&conn).unwrap();
        assert_eq!(state["customers"][0]["name"], "김씨 댁");
        assert_eq!(state["command_log"].as_array().unwrap().len(), 2);

        apply_mutations(
            &mut conn,
            3,
            &[m("customers", Some(customer(1, "김씨 댁")), None)],
        )
        .unwrap();
        assert_eq!(load_state(&conn).unwrap()["customers"], json!([]));
    }

    #[test]
    fn rejects_stale_seq_and_stale_before() {
        let mut conn = fresh();
        apply_mutations(&mut conn, 1, &[m("command_log", None, Some(log(1)))]).unwrap();
        let err =
            apply_mutations(&mut conn, 1, &[m("command_log", None, Some(log(2)))]).unwrap_err();
        assert_eq!(err.code, "OUT_OF_SYNC");

        let err = apply_mutations(
            &mut conn,
            2,
            &[m(
                "customers",
                Some(customer(1, "없는 행")),
                Some(customer(1, "x")),
            )],
        )
        .unwrap_err();
        assert_eq!(err.code, "OUT_OF_SYNC");
    }

    #[test]
    fn failure_rolls_back_whole_batch() {
        let mut conn = fresh();
        // 두 번째 행이 CHECK 제약(type)을 어김 → 첫 번째 행도 저장되지 않아야 한다
        let mut bad = customer(2, "잘못");
        bad["type"] = json!("shop");
        let err = apply_mutations(
            &mut conn,
            1,
            &[
                m("customers", None, Some(customer(1, "김씨네"))),
                m("customers", None, Some(bad)),
            ],
        )
        .unwrap_err();
        assert_eq!(err.code, "SAVE_FAILED");
        assert_eq!(load_state(&conn).unwrap()["customers"], json!([]));
    }

    #[test]
    fn rejects_unknown_table_columns_and_floats() {
        let mut conn = fresh();
        let err = apply_mutations(
            &mut conn,
            1,
            &[m("sqlite_master", None, Some(json!({"id": 1})))],
        )
        .unwrap_err();
        assert_eq!(err.code, "INVALID_MUTATION");

        let mut extra = customer(1, "김씨네");
        extra["evil"] = json!("1); DROP TABLE customers; --");
        let err = apply_mutations(&mut conn, 1, &[m("customers", None, Some(extra))]).unwrap_err();
        assert_eq!(err.code, "INVALID_MUTATION");

        let mut float = customer(1, "김씨네");
        float["sort_order"] = json!(1.5);
        let err = apply_mutations(&mut conn, 1, &[m("customers", None, Some(float))]).unwrap_err();
        assert_eq!(err.code, "INVALID_MUTATION");
    }

    #[test]
    fn foreign_keys_enforced() {
        let mut conn = fresh();
        let pattern = json!({"id": 1, "customer_id": 42, "effective_from": "2026-12-01", "mon": 1,
            "tue": 0, "wed": 0, "thu": 0, "fri": 0, "sat": 0, "sun": 0, "quantity_mode": "fixed", "created_seq": 1,
            "created_at": "2026-12-01T10:00:00+09:00"});
        let err = apply_mutations(&mut conn, 1, &[m("pattern_versions", None, Some(pattern))])
            .unwrap_err();
        assert_eq!(err.code, "SAVE_FAILED");
    }

    #[test]
    fn backup_creates_checked_copy() {
        let dir = std::env::temp_dir().join(format!("siwon-billing-test-{}", std::process::id()));
        let db_path = dir.join("siwon-billing.db");
        std::fs::create_dir_all(&dir).unwrap();
        let _ = std::fs::remove_file(&db_path);
        let mut conn = open(&db_path).unwrap();
        migrate(&mut conn, "0.2.0", |_| unreachable!()).unwrap();
        apply_mutations(
            &mut conn,
            1,
            &[m("customers", None, Some(customer(1, "김씨네")))],
        )
        .unwrap();

        let out = backup_to(
            &conn,
            &dir.join("backups"),
            "pre-update v0.2.0!",
            "20261201_100000",
        )
        .unwrap();
        assert!(
            out.file_name()
                .unwrap()
                .to_string_lossy()
                .ends_with("_pre-update-v0.2.0-.db")
        );
        let copy = Connection::open(&out).unwrap();
        assert_eq!(load_state(&copy).unwrap()["customers"][0]["name"], "김씨네");
        // 같은 초에 또 만들면 덮어쓰지 않고 번호를 붙인다
        let out2 = backup_to(
            &conn,
            &dir.join("backups"),
            "pre-update v0.2.0!",
            "20261201_100000",
        )
        .unwrap();
        assert_ne!(out, out2);
        assert_eq!(backup_dir(&conn, &dir), dir.join("backups"));
        drop(conn);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn existing_db_is_backed_up_before_migration_and_failed_step_rolls_back() {
        let mut conn = fresh();
        let l = latest_schema_version();
        let with = |extra: &[(i64, &'static str)]| {
            let mut v = MIGRATIONS.to_vec();
            v.extend_from_slice(extra);
            v
        };
        // 정상: 이미 쓰던 DB에 새 마이그레이션이 추가되면 먼저 백업
        let mut backed_up = 0;
        migrate_with(
            &mut conn,
            &with(&[(l + 1, "CREATE TABLE extra (x INTEGER);")]),
            "0.3.0",
            |_| {
                backed_up += 1;
                Ok(PathBuf::from("backup.db"))
            },
        )
        .unwrap();
        assert_eq!(backed_up, 1);
        assert_eq!(schema_version(&conn).unwrap(), l + 1);

        // 실패: 다음 단계가 중간에 실패하면 그 단계 전체가 롤백되고 스키마 버전은 그대로
        let err = migrate_with(
            &mut conn,
            &with(&[
                (l + 1, ""),
                (
                    l + 2,
                    "CREATE TABLE extra3 (x INTEGER); SELECT * FROM no_such_table;",
                ),
            ]),
            "0.4.0",
            |_| Ok(PathBuf::from("backup.db")),
        )
        .unwrap_err();
        assert_eq!(err.code, "MIGRATION_FAILED");
        assert_eq!(schema_version(&conn).unwrap(), l + 1);
        let has_extra3: bool = conn
            .query_row(
                "SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE name='extra3')",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert!(!has_extra3);

        // 백업이 실패하면 마이그레이션하지 않는다
        let err = migrate_with(
            &mut conn,
            &with(&[(l + 1, ""), (l + 2, "CREATE TABLE extra3 (x);")]),
            "0.4.0",
            |_| Err(AppError::new("BACKUP_FAILED", MSG_BACKUP, "disk full")),
        )
        .unwrap_err();
        assert_eq!(err.code, "BACKUP_FAILED");
        assert_eq!(schema_version(&conn).unwrap(), l + 1);
    }

    #[test]
    fn migration_0005_replaces_old_plans_with_price_list() {
        // 0004까지 쓰던 DB: 예전 기준 가격과 그것을 고른 고객 단가는 지워지고, 가격표 11줄이 id 1부터 생긴다
        let mut conn = Connection::open_in_memory().unwrap();
        conn.execute_batch("PRAGMA foreign_keys=ON;").unwrap();
        migrate_with(&mut conn, &MIGRATIONS[..4], "0.3.0", |_| unreachable!()).unwrap();
        conn.execute_batch(
            "INSERT INTO price_plans (id, name, sort_order, created_at)
               VALUES (1, '가정 주3회', 1, '2026-12-01T10:00:00+09:00');
             INSERT INTO price_plan_versions
               (id, plan_id, effective_from, unit_price, created_seq, created_at)
               VALUES (1, 1, '2000-01-01', 4000, 1, '2026-12-01T10:00:00+09:00');
             INSERT INTO customers (id, type, name, unit_label, created_at)
               VALUES (1, 'household', '김씨네', '회', '2026-12-01T10:00:00+09:00'),
                      (2, 'household', '박씨네', '회', '2026-12-01T10:00:00+09:00');
             INSERT INTO customer_price_versions
               (id, customer_id, effective_from, mode, unit_price, plan_id, created_seq, created_at)
               VALUES (1, 1, '2026-01-01', 'plan', NULL, 1, 2, '2026-12-01T10:00:00+09:00'),
                      (2, 2, '2026-01-01', 'fixed', 3500, NULL, 3, '2026-12-01T10:00:00+09:00');
             INSERT INTO command_log
               (seq, batch_id, type, summary, payload_json, inverse_json, origin, created_at)
               VALUES (7, 'b1', 'plan.create', '예전 작업', '{}', '[]', 'ui', '2026-12-01T10:00:00+09:00');",
        )
        .unwrap();
        migrate(&mut conn, "0.4.0", |_| Ok(PathBuf::from("backup.db"))).unwrap();
        let state = load_state(&conn).unwrap();
        let plans = state["price_plans"].as_array().unwrap();
        assert_eq!(plans.len(), 11);
        assert_eq!(plans[0]["id"], 1);
        assert_eq!(plans[0]["name"], "국2 반찬4 · 주1회");
        assert_eq!(plans[4]["per_week"], 3);
        assert_eq!(plans[10]["kind"], "company");
        assert_eq!(plans[10]["soup_count"], Value::Null);
        assert!(plans.iter().all(|p| p["archived_at"].is_null()));
        // 기준 가격을 골랐던 고객 단가만 지워진다
        let prices = state["customer_price_versions"].as_array().unwrap();
        assert_eq!(prices.len(), 1);
        assert_eq!(prices[0]["mode"], "fixed");
        let versions = state["price_plan_versions"].as_array().unwrap();
        assert_eq!(versions.len(), 11);
        let price_of = |plan_id: i64| {
            versions
                .iter()
                .find(|v| v["plan_id"] == plan_id)
                .map(|v| v["unit_price"].as_i64().unwrap())
        };
        assert_eq!(price_of(1), Some(23000));
        assert_eq!(price_of(9), Some(17500));
        assert_eq!(price_of(11), Some(6500));
        // 그 전 작업은 실행 취소 대상에서 빠진다
        let floor = state["meta"]
            .as_array()
            .unwrap()
            .iter()
            .find(|m| m["key"] == "undo_floor_seq")
            .unwrap();
        assert_eq!(floor["value"], "7");
    }

    #[test]
    fn migration_0005_on_new_db_sets_no_undo_floor() {
        let conn = fresh();
        let state = load_state(&conn).unwrap();
        assert_eq!(state["price_plans"].as_array().unwrap().len(), 11);
        assert!(
            state["meta"]
                .as_array()
                .unwrap()
                .iter()
                .all(|m| m["key"] != "undo_floor_seq")
        );
    }

    #[test]
    fn migration_0002_keeps_existing_customer_prices() {
        // 0001까지만 적용된 DB에 고객 단가가 있을 때 0002가 그대로 옮기는지
        let mut conn = Connection::open_in_memory().unwrap();
        conn.execute_batch("PRAGMA foreign_keys=ON;").unwrap();
        migrate_with(&mut conn, &MIGRATIONS[..1], "0.1.1", |_| unreachable!()).unwrap();
        // 옛 스키마이므로 SQL로 직접 넣는다
        conn.execute_batch(
            "INSERT INTO customers (id, type, name, unit_label, created_at)
               VALUES (1, 'household', '김씨네', '회', '2026-12-01T10:00:00+09:00');
             INSERT INTO customer_price_versions
               (id, customer_id, effective_from, mode, unit_price, created_seq, created_at)
               VALUES (1, 1, '2026-01-01', 'fixed', 3500, 1, '2026-12-01T10:00:00+09:00');",
        )
        .unwrap();
        let mut backed_up = false;
        migrate(&mut conn, "0.2.0", |_| {
            backed_up = true;
            Ok(PathBuf::from("backup.db"))
        })
        .unwrap();
        assert!(backed_up);
        let state = load_state(&conn).unwrap();
        assert_eq!(state["customer_price_versions"][0]["unit_price"], 3500);
        assert_eq!(state["customer_price_versions"][0]["plan_id"], Value::Null);
    }
}
