//! Tauri-Befehle, 1:1 zu den Methoden des TypeScript-Interfaces `Backend`.

use crate::error::{CmdError, CmdResult};
use crate::versions::{self, VersionInfo};
use crate::{keychain, paths};
use base64::Engine;
use mw_media::{
    analyze as mw_analyze, default_h264_encoder, extract_frames as mw_extract_frames, gemini,
    probe, proxy_args, read_with_backup, run_ffmpeg as mw_run_ffmpeg, write_atomic, Measurements,
    MediaInfo, Segment, Tools, UrlCheck,
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::fs;
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_dialog::DialogExt;

const BACKUPS: usize = 10;
const PROJECT_FILE: &str = "projekt.mwp";
/// Dokument eines Bild-Projekts (Ebenen, Größe, Hintergrund); Pixelebenen liegen als `Ebenen/<id>.png` daneben.
const BILD_FILE: &str = "bild.json";
const BILD_LAYER_DIR: &str = "Ebenen";
/// Dokument eines Motion-Projekts (Komposition, Ebenen, Keyframes); Bilder liegen unter `Bilder/`, Render unter `Render/`.
const MOTION_FILE: &str = "motion.json";
/// Dokument eines Ton-Projekts (Verlauf der Arbeits-WAVs, Marken); die WAVs liegen unter `Bearbeitung/`, Ausgaben unter `Export/`.
const TON_FILE: &str = "ton.json";
/// Zwischenbilder des Renderns (PNG je Bild); werden nach dem Kodieren gelöscht.
const RENDER_FRAMES_DIR: &str = "Render/frames";
/// Größte Seitenlänge eines Bild-Dokuments in Pixeln (wie `BILD_MAX_SIDE` in TypeScript).
const BILD_MAX_SIDE: u64 = 8000;
/// Größte Bilddatei, die `read_image_file` liefert.
const MAX_IMAGE_BYTES: u64 = 256 * 1024 * 1024;

// ---------- Hilfen ----------

async fn blocking<T, F>(f: F) -> CmdResult<T>
where
    T: Send + 'static,
    F: FnOnce() -> CmdResult<T> + Send + 'static,
{
    tauri::async_runtime::spawn_blocking(f)
        .await
        .map_err(|e| CmdError::io(format!("Hintergrundaufgabe abgebrochen: {e}")))?
}

fn projects_root(app: &AppHandle) -> CmdResult<PathBuf> {
    Ok(app.path().video_dir()?.join("Medienwerkstatt"))
}

fn cache_root(app: &AppHandle) -> CmdResult<PathBuf> {
    Ok(app.path().cache_dir()?.join("Medienwerkstatt"))
}

/// Effekt-Bibliothek (eigene LUTs und Sounds, erzeugte Soundeffekte) unter dem Projekt-Stamm: ffmpeg und die
/// Importe dürfen dort lesen, ohne dass die Pfadprüfung gelockert wird.
fn library_root(app: &AppHandle) -> CmdResult<PathBuf> {
    Ok(projects_root(app)?.join(paths::LIBRARY_DIR))
}

fn state_path(app: &AppHandle) -> CmdResult<PathBuf> {
    Ok(app
        .path()
        .data_dir()?
        .join("Medienwerkstatt")
        .join("state.json"))
}

fn project_dir_checked(app: &AppHandle, dir: &str) -> CmdResult<PathBuf> {
    paths::validate_project_dir(&projects_root(app)?, dir)
}

/// Erlaubt dem Asset-Protokoll, die Datei zu lesen (Vorschau im Fenster).
fn allow_asset(app: &AppHandle, path: &Path) {
    let _ = app.asset_protocol_scope().allow_file(path);
}

fn emit_progress(app: &AppHandle, job_id: &str, p: f64) {
    let _ = app.emit(
        "mw://progress",
        json!({ "jobId": job_id, "p": p.clamp(0.0, 1.0) }),
    );
}

fn path_string(p: &Path) -> String {
    p.to_string_lossy().into_owned()
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Loaded {
    value: Option<Value>,
    restored_from_backup: bool,
}

fn json_has(v: &Value, key: &str, check: impl Fn(&Value) -> bool) -> bool {
    v.get(key).is_some_and(check)
}

fn valid_state_shape(bytes: &[u8]) -> bool {
    let Ok(v) = serde_json::from_slice::<Value>(bytes) else {
        return false;
    };
    v.get("version") == Some(&json!(1))
        && json_has(&v, "installId", Value::is_string)
        && json_has(&v, "createdAt", Value::is_number)
        && json_has(&v, "schedule", Value::is_object)
        && json_has(&v, "assignments", Value::is_array)
        && json_has(&v, "evaluations", Value::is_array)
        && json_has(&v, "settings", Value::is_object)
}

fn valid_project_shape(bytes: &[u8]) -> bool {
    let Ok(v) = serde_json::from_slice::<Value>(bytes) else {
        return false;
    };
    // Auftragsprojekt (`assignmentId`) oder freies Projekt (`freeProjectId`, Phase 1.1).
    v.get("version") == Some(&json!(1))
        && (json_has(&v, "assignmentId", Value::is_string)
            || json_has(&v, "freeProjectId", Value::is_string))
        && json_has(&v, "media", Value::is_array)
        && json_has(&v, "sequences", Value::is_array)
}

fn load_json(path: &Path, validate: fn(&[u8]) -> bool) -> CmdResult<Loaded> {
    match read_with_backup(path, validate) {
        Ok((bytes, restored)) => Ok(Loaded {
            value: Some(
                serde_json::from_slice(&bytes)
                    .map_err(|e| CmdError::new("parse", e.to_string()))?,
            ),
            restored_from_backup: restored,
        }),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(Loaded {
            value: None,
            restored_from_backup: false,
        }),
        Err(e) => Err(e.into()),
    }
}

fn save_json(path: &Path, value: &Value) -> CmdResult<()> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    let bytes =
        serde_json::to_vec_pretty(value).map_err(|e| CmdError::new("parse", e.to_string()))?;
    write_atomic(path, &bytes, BACKUPS)?;
    Ok(())
}

// ---------- Zustand und Projekte ----------

#[tauri::command]
pub async fn load_state(app: AppHandle) -> CmdResult<Loaded> {
    let path = state_path(&app)?;
    blocking(move || load_json(&path, valid_state_shape)).await
}

#[tauri::command]
pub async fn save_state(app: AppHandle, state: Value) -> CmdResult<()> {
    let path = state_path(&app)?;
    blocking(move || save_json(&path, &state)).await
}

#[tauri::command]
pub async fn project_dir(app: AppHandle, folder: String) -> CmdResult<String> {
    paths::validate_folder(&folder)?;
    let dir = projects_root(&app)?.join(&folder);
    let made = dir.clone();
    blocking(move || {
        for sub in paths::PROJECT_SUBDIRS {
            fs::create_dir_all(made.join(sub))?;
        }
        Ok(())
    })
    .await?;
    Ok(path_string(&dir))
}

/// Dateipfade eines Projekts, die das Asset-Protokoll lesen darf:
/// `media[].path`, `media[].proxyPath`, `exports[].path`.
pub fn project_asset_paths(project: &Value) -> Vec<String> {
    let mut out = Vec::new();
    for (list, keys) in [
        ("media", &["path", "proxyPath"][..]),
        ("exports", &["path"][..]),
    ] {
        for item in project
            .get(list)
            .and_then(Value::as_array)
            .into_iter()
            .flatten()
        {
            for k in keys {
                if let Some(p) = item
                    .get(*k)
                    .and_then(Value::as_str)
                    .filter(|p| !p.is_empty())
                {
                    out.push(p.to_string());
                }
            }
        }
    }
    out
}

#[tauri::command]
pub async fn load_project(app: AppHandle, dir: String) -> CmdResult<Loaded> {
    let path = project_dir_checked(&app, &dir)?.join(PROJECT_FILE);
    let loaded = blocking(move || load_json(&path, valid_project_shape)).await?;
    // Das Asset-Protokoll vergisst Laufzeit-Freigaben beim Neustart: verknüpfte Medien neu freigeben.
    if let Some(v) = &loaded.value {
        for p in project_asset_paths(v) {
            let p = PathBuf::from(p);
            if p.is_absolute() && p.is_file() {
                allow_asset(&app, &p);
            }
        }
    }
    Ok(loaded)
}

#[tauri::command]
pub async fn save_project(app: AppHandle, dir: String, project: Value) -> CmdResult<()> {
    let path = project_dir_checked(&app, &dir)?.join(PROJECT_FILE);
    blocking(move || save_json(&path, &project)).await
}

// ---------- Sicherungsversionen ----------

fn project_versions_dir(app: &AppHandle, dir: &str) -> CmdResult<PathBuf> {
    Ok(project_dir_checked(app, dir)?.join(versions::VERSION_DIR))
}

/// Kopiert das aktuelle `projekt.mwp` (nur, wenn es lesbar und gültig ist) nach `Auto-Save/<name>`.
#[tauri::command]
pub async fn save_project_version(app: AppHandle, dir: String, name: String) -> CmdResult<()> {
    let project = project_dir_checked(&app, &dir)?.join(PROJECT_FILE);
    let target = project_versions_dir(&app, &dir)?;
    blocking(move || {
        if !valid_project_shape(&fs::read(&project)?) {
            return Err(CmdError::new("parse", "Projektdatei ist nicht gültig"));
        }
        versions::save_version(&project, &target, &name, versions::KEEP_VERSIONS)
    })
    .await
}

#[tauri::command]
pub async fn list_project_versions(app: AppHandle, dir: String) -> CmdResult<Vec<VersionInfo>> {
    let target = project_versions_dir(&app, &dir)?;
    blocking(move || Ok(versions::list_versions(&target))).await
}

/// Liest eine Version und gibt sie zurück; geschrieben wird nichts (das Sichern als aktueller Stand übernimmt die Oberfläche).
#[tauri::command]
pub async fn restore_project_version(
    app: AppHandle,
    dir: String,
    name: String,
) -> CmdResult<Value> {
    let target = project_versions_dir(&app, &dir)?;
    let value = blocking(move || {
        let bytes = versions::read_version(&target, &name)?;
        if !valid_project_shape(&bytes) {
            return Err(CmdError::new("parse", "Diese Version ist beschädigt"));
        }
        serde_json::from_slice::<Value>(&bytes).map_err(|e| CmdError::new("parse", e.to_string()))
    })
    .await?;
    for p in project_asset_paths(&value) {
        let p = PathBuf::from(p);
        if p.is_absolute() && p.is_file() {
            allow_asset(&app, &p);
        }
    }
    Ok(value)
}

/// Wie `save_project_version` für den App-Zustand: `<App-Daten>/Auto-Save/<name>`.
#[tauri::command]
pub async fn save_state_version(app: AppHandle, name: String) -> CmdResult<()> {
    let state = state_path(&app)?;
    let target = state
        .parent()
        .map(|p| p.join(versions::VERSION_DIR))
        .ok_or_else(|| CmdError::io("Kein App-Datenordner"))?;
    blocking(move || {
        if !valid_state_shape(&fs::read(&state)?) {
            return Err(CmdError::new("parse", "Zustandsdatei ist nicht gültig"));
        }
        versions::save_version(&state, &target, &name, versions::KEEP_VERSIONS)
    })
    .await
}

// ---------- Bild-Projekte ----------

fn valid_bild_layer(l: &Value) -> bool {
    l.get("id")
        .and_then(Value::as_str)
        .is_some_and(|id| id.len() <= 64 && paths::validate_id(id).is_ok())
        && l.get("kind")
            .and_then(Value::as_str)
            .is_some_and(|k| matches!(k, "pixel" | "text" | "shape" | "adjustment"))
}

/// Form eines Bild-Dokuments: Version 1, Größe in ganzen Pixeln (1–8000), `ppi`, Hintergrund, Ebenen mit einfacher ID
/// (sie wird Dateiname) und bekannter Art, aktive Ebene als Text oder `null`.
fn valid_bild_value(v: &Value) -> bool {
    let side = |k: &str| {
        v.get(k)
            .and_then(Value::as_u64)
            .is_some_and(|n| (1..=BILD_MAX_SIDE).contains(&n))
    };
    v.get("version") == Some(&json!(1))
        && side("width")
        && side("height")
        && json_has(v, "ppi", Value::is_number)
        && v.get("background")
            .and_then(Value::as_str)
            .is_some_and(|b| matches!(b, "white" | "black" | "transparent"))
        && v.get("layers")
            .and_then(Value::as_array)
            .is_some_and(|ls| ls.iter().all(valid_bild_layer))
        && v.get("activeLayerId")
            .is_some_and(|a| a.is_null() || a.is_string())
}

fn valid_bild_shape(bytes: &[u8]) -> bool {
    serde_json::from_slice::<Value>(bytes).is_ok_and(|v| valid_bild_value(&v))
}

#[tauri::command]
pub async fn load_bild(app: AppHandle, dir: String) -> CmdResult<Loaded> {
    let path = project_dir_checked(&app, &dir)?.join(BILD_FILE);
    blocking(move || load_json(&path, valid_bild_shape)).await
}

/// Sichert `bild.json` atomar (mit Sicherungskopien wie `projekt.mwp`); ein ungültiges Dokument wird abgelehnt.
#[tauri::command]
pub async fn save_bild(app: AppHandle, dir: String, doc: Value) -> CmdResult<()> {
    if !valid_bild_value(&doc) {
        return Err(CmdError::new("parse", "Das Bilddokument ist nicht gültig"));
    }
    let path = project_dir_checked(&app, &dir)?.join(BILD_FILE);
    blocking(move || save_json(&path, &doc)).await
}

/// Inhalt einer Bild-Version: `{ "bildVersion": 1, "doc": …, "layers": { "<id>": "<Base64-PNG>" } }` aus `bild.json` und den
/// PNGs aller Pixelebenen und aller Ebenenmasken (Schlüssel `<id>.mask`; fehlt eine Datei, bleibt der Eintrag leer). So ist jede
/// Version für sich vollständig.
pub fn build_bild_version(dir: &Path) -> CmdResult<Vec<u8>> {
    let doc: Value = serde_json::from_slice(&fs::read(dir.join(BILD_FILE))?)
        .map_err(|e| CmdError::new("parse", e.to_string()))?;
    if !valid_bild_value(&doc) {
        return Err(CmdError::new("parse", "Das Bilddokument ist nicht gültig"));
    }
    let mut layers = serde_json::Map::new();
    let mut embed = |key: String, file: String| -> CmdResult<()> {
        match fs::read(dir.join(BILD_LAYER_DIR).join(file)) {
            Ok(bytes) => {
                layers.insert(
                    key,
                    Value::String(base64::engine::general_purpose::STANDARD.encode(bytes)),
                );
                Ok(())
            }
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
            Err(e) => Err(e.into()),
        }
    };
    for l in doc["layers"].as_array().into_iter().flatten() {
        let Some(id) = l.get("id").and_then(Value::as_str) else {
            continue;
        };
        if l.get("kind").and_then(Value::as_str) == Some("pixel") {
            embed(id.to_string(), format!("{id}.png"))?;
        }
        // Ebenenmaske (Teil E): Graustufen-PNG neben der Ebene.
        if l.get("mask").is_some_and(Value::is_object) {
            embed(format!("{id}.mask"), format!("{id}.mask.png"))?;
        }
    }
    serde_json::to_vec(&json!({ "bildVersion": 1, "doc": doc, "layers": layers }))
        .map_err(|e| CmdError::new("parse", e.to_string()))
}

fn valid_bild_version(v: &Value) -> bool {
    v.get("bildVersion") == Some(&json!(1))
        && v.get("doc").is_some_and(valid_bild_value)
        && v.get("layers")
            .and_then(Value::as_object)
            .is_some_and(|m| m.values().all(Value::is_string))
}

#[tauri::command]
pub async fn save_bild_version(app: AppHandle, dir: String, name: String) -> CmdResult<()> {
    let base = project_dir_checked(&app, &dir)?;
    let target = base.join(versions::VERSION_DIR);
    blocking(move || {
        let bytes = build_bild_version(&base)?;
        versions::save_version_bytes(&target, &name, &bytes, versions::KEEP_VERSIONS)
    })
    .await
}

/// Liest eine Bild-Version (Dokument und Ebenen-PNGs); geschrieben wird nichts.
#[tauri::command]
pub async fn restore_bild_version(app: AppHandle, dir: String, name: String) -> CmdResult<Value> {
    let target = project_versions_dir(&app, &dir)?;
    blocking(move || {
        let bytes = versions::read_version(&target, &name)?;
        let v: Value =
            serde_json::from_slice(&bytes).map_err(|e| CmdError::new("parse", e.to_string()))?;
        if !valid_bild_version(&v) {
            return Err(CmdError::new("parse", "Diese Version ist beschädigt"));
        }
        Ok(v)
    })
    .await
}

// ---------- Motion-Projekte ----------

/// Form eines Motion-Dokuments: Version 1, Größe 1–8000, ganze Bildrate und Länge, Ebenen mit einfacher ID (Teil
/// eines Dateinamens) und bekannter Art. Die Feinprüfung macht die Oberfläche beim Laden.
fn valid_motion_value(v: &Value) -> bool {
    let int = |k: &str, max: u64| {
        v.get(k)
            .and_then(Value::as_u64)
            .is_some_and(|n| (1..=max).contains(&n))
    };
    v.get("version") == Some(&json!(1))
        && int("width", BILD_MAX_SIDE)
        && int("height", BILD_MAX_SIDE)
        && int("fps", 120)
        && int("durationFrames", 72_000)
        && v.get("layers").and_then(Value::as_array).is_some_and(|ls| {
            ls.iter().all(|l| {
                l.get("id")
                    .and_then(Value::as_str)
                    .is_some_and(|id| id.len() <= 64 && paths::validate_id(id).is_ok())
                    && l.get("kind")
                        .and_then(Value::as_str)
                        .is_some_and(|k| matches!(k, "text" | "shape" | "image" | "solid"))
            })
        })
}

fn valid_motion_shape(bytes: &[u8]) -> bool {
    serde_json::from_slice::<Value>(bytes).is_ok_and(|v| valid_motion_value(&v))
}

#[tauri::command]
pub async fn load_motion(app: AppHandle, dir: String) -> CmdResult<Loaded> {
    let path = project_dir_checked(&app, &dir)?.join(MOTION_FILE);
    blocking(move || load_json(&path, valid_motion_shape)).await
}

/// Sichert `motion.json` atomar (mit Sicherungskopien); ein ungültiges Dokument wird abgelehnt.
#[tauri::command]
pub async fn save_motion(app: AppHandle, dir: String, doc: Value) -> CmdResult<()> {
    if !valid_motion_value(&doc) {
        return Err(CmdError::new(
            "parse",
            "Das Motion-Dokument ist nicht gültig",
        ));
    }
    let path = project_dir_checked(&app, &dir)?.join(MOTION_FILE);
    blocking(move || save_json(&path, &doc)).await
}

/// Inhalt einer Motion-Version: `{ "motionVersion": 1, "doc": …, "images": { "Bilder/<id>.png": "<Base64>" } }` aus `motion.json` und den
/// Bildern der Bildebenen (Dateien unter `Bilder/`; fehlt eine, bleibt der Eintrag leer). So ist jede Version für sich vollständig.
pub fn build_motion_version(dir: &Path) -> CmdResult<Vec<u8>> {
    let doc: Value = serde_json::from_slice(&fs::read(dir.join(MOTION_FILE))?)
        .map_err(|e| CmdError::new("parse", e.to_string()))?;
    if !valid_motion_value(&doc) {
        return Err(CmdError::new("parse", "Motion-Dokument ist nicht gültig"));
    }
    let mut images = serde_json::Map::new();
    for l in doc["layers"].as_array().into_iter().flatten() {
        let Some(file) = l.get("file").and_then(Value::as_str) else {
            continue;
        };
        if !valid_motion_image(file) {
            continue;
        }
        match fs::read(dir.join(file)) {
            Ok(bytes) => {
                images.insert(
                    file.to_string(),
                    Value::String(base64::engine::general_purpose::STANDARD.encode(bytes)),
                );
            }
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
            Err(e) => return Err(e.into()),
        }
    }
    serde_json::to_vec(&json!({ "motionVersion": 1, "doc": doc, "images": images }))
        .map_err(|e| CmdError::new("parse", e.to_string()))
}

/// Bilddatei einer Ebene: `Bilder/<Name>.png|jpg|jpeg` mit einfachem Namen (kein Pfadtrick).
fn valid_motion_image(file: &str) -> bool {
    let Some(name) = file.strip_prefix("Bilder/") else {
        return false;
    };
    let lower = name.to_ascii_lowercase();
    let stem = [".png", ".jpg", ".jpeg"]
        .iter()
        .find_map(|e| lower.strip_suffix(e));
    stem.is_some_and(|s| {
        !s.is_empty()
            && s.chars()
                .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
    })
}

fn valid_motion_version(v: &Value) -> bool {
    v.get("motionVersion") == Some(&json!(1))
        && v.get("doc").is_some_and(valid_motion_value)
        && v.get("images").and_then(Value::as_object).is_some_and(|m| {
            m.iter()
                .all(|(k, x)| valid_motion_image(k) && x.is_string())
        })
}

/// Sichert Dokument und Bilder als eine Datei `Auto-Save/<name>` (Bilder bleiben zusätzlich im Projektordner).
#[tauri::command]
pub async fn save_motion_version(app: AppHandle, dir: String, name: String) -> CmdResult<()> {
    let base = project_dir_checked(&app, &dir)?;
    let target = project_versions_dir(&app, &dir)?;
    blocking(move || {
        let bytes = build_motion_version(&base)?;
        versions::save_version_bytes(&target, &name, &bytes, versions::KEEP_VERSIONS)
    })
    .await
}

/// Liest eine Motion-Version (Dokument und Bilder); geschrieben wird nichts. Ältere Versionen (nur `motion.json`) kommen ohne Bilder.
#[tauri::command]
pub async fn restore_motion_version(app: AppHandle, dir: String, name: String) -> CmdResult<Value> {
    let target = project_versions_dir(&app, &dir)?;
    blocking(move || {
        let bytes = versions::read_version(&target, &name)?;
        let v: Value =
            serde_json::from_slice(&bytes).map_err(|e| CmdError::new("parse", e.to_string()))?;
        if valid_motion_value(&v) {
            return Ok(json!({ "motionVersion": 1, "doc": v, "images": {} }));
        }
        if !valid_motion_version(&v) {
            return Err(CmdError::new("parse", "Diese Version ist beschädigt"));
        }
        Ok(v)
    })
    .await
}

// ---------- Ton-Projekte ----------

/// Form eines Ton-Dokuments: Version 1, Abtastrate und Kanalzahl, `current` ein Eintrag des Verlaufs, alle Pfade
/// `Bearbeitung/<einfacher Name>.wav`, höchstens 20 Schritte. Die Feinprüfung macht die Oberfläche beim Laden.
fn valid_ton_path(p: &str) -> bool {
    p.strip_prefix("Bearbeitung/")
        .and_then(|n| n.strip_suffix(".wav"))
        .is_some_and(|n| {
            !n.is_empty()
                && n.len() <= 80
                && n.chars()
                    .all(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | '-' | '.'))
        })
}

fn valid_ton_value(v: &Value) -> bool {
    let int = |k: &str, lo: u64, hi: u64| {
        v.get(k)
            .and_then(Value::as_u64)
            .is_some_and(|n| (lo..=hi).contains(&n))
    };
    let Some(history) = v.get("history").and_then(Value::as_array) else {
        return false;
    };
    let path_of = |s: &Value| s.get("path").and_then(Value::as_str).map(str::to_owned);
    let current = v.get("current").and_then(Value::as_str);
    v.get("version") == Some(&json!(1))
        && int("sampleRate", 8000, 384_000)
        && int("channels", 1, 8)
        && !history.is_empty()
        && history.len() <= 20
        && history
            .iter()
            .all(|s| path_of(s).is_some_and(|p| valid_ton_path(&p)))
        && current.is_some_and(|c| history.iter().any(|s| path_of(s).as_deref() == Some(c)))
}

fn valid_ton_shape(bytes: &[u8]) -> bool {
    serde_json::from_slice::<Value>(bytes).is_ok_and(|v| valid_ton_value(&v))
}

#[tauri::command]
pub async fn load_ton(app: AppHandle, dir: String) -> CmdResult<Loaded> {
    let path = project_dir_checked(&app, &dir)?.join(TON_FILE);
    blocking(move || load_json(&path, valid_ton_shape)).await
}

/// Sichert `ton.json` atomar (mit Sicherungskopien); ein ungültiges Dokument wird abgelehnt.
#[tauri::command]
pub async fn save_ton(app: AppHandle, dir: String, doc: Value) -> CmdResult<()> {
    if !valid_ton_value(&doc) {
        return Err(CmdError::new("parse", "Das Ton-Dokument ist nicht gültig"));
    }
    let path = project_dir_checked(&app, &dir)?.join(TON_FILE);
    blocking(move || save_json(&path, &doc)).await
}

/// Kopiert das gespeicherte `ton.json` nach `Auto-Save/<name>`. Die WAVs des Verlaufs bleiben in `Bearbeitung/` und werden nie gelöscht.
#[tauri::command]
pub async fn save_ton_version(app: AppHandle, dir: String, name: String) -> CmdResult<()> {
    let doc = project_dir_checked(&app, &dir)?.join(TON_FILE);
    let target = project_versions_dir(&app, &dir)?;
    blocking(move || {
        if !valid_ton_shape(&fs::read(&doc)?) {
            return Err(CmdError::new("parse", "Ton-Dokument ist nicht gültig"));
        }
        versions::save_version(&doc, &target, &name, versions::KEEP_VERSIONS)
    })
    .await
}

/// Liest eine Ton-Version; geschrieben wird nichts.
#[tauri::command]
pub async fn restore_ton_version(app: AppHandle, dir: String, name: String) -> CmdResult<Value> {
    let target = project_versions_dir(&app, &dir)?;
    blocking(move || {
        let bytes = versions::read_version(&target, &name)?;
        if !valid_ton_shape(&bytes) {
            return Err(CmdError::new("parse", "Diese Version ist beschädigt"));
        }
        serde_json::from_slice::<Value>(&bytes).map_err(|e| CmdError::new("parse", e.to_string()))
    })
    .await
}

/// Löscht die Zwischenbilder `Render/frames/` eines Projekts (vor dem Rendern und nach dem Kodieren). Fehlt der Ordner: nichts.
#[tauri::command]
pub async fn clear_render_frames(app: AppHandle, dir: String) -> CmdResult<()> {
    let frames = project_dir_checked(&app, &dir)?.join(RENDER_FRAMES_DIR);
    blocking(move || match fs::remove_dir_all(&frames) {
        Ok(()) => Ok(()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(e) => Err(e.into()),
    })
    .await
}

/// Bilddatei (PNG/JPG) unter dem Projekt-Stamm: nur dort, nur diese Endungen, höchstens `MAX_IMAGE_BYTES`.
pub fn image_path_checked(root: &Path, path: &str) -> CmdResult<PathBuf> {
    let p = PathBuf::from(path);
    let ext_ok = p
        .extension()
        .and_then(|e| e.to_str())
        .is_some_and(|e| matches!(e.to_ascii_lowercase().as_str(), "png" | "jpg" | "jpeg"));
    if !paths::is_within(root, &p) || !ext_ok {
        return Err(CmdError::invalid_path(format!(
            "Kein Bild im Projekt: {path}"
        )));
    }
    Ok(p)
}

/// Bytes einer Bilddatei im Projekt (Pixelebenen `Ebenen/<id>.png`, platzierte Bilder in `Medien/`) als Binärantwort.
/// Fehlt die Datei, kommt eine leere Antwort.
#[tauri::command]
pub async fn read_image_file(app: AppHandle, path: String) -> CmdResult<tauri::ipc::Response> {
    let p = image_path_checked(&projects_root(&app)?, &path)?;
    let bytes = blocking(move || match fs::metadata(&p) {
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(Vec::new()),
        Err(e) => Err(e.into()),
        Ok(m) if m.len() > MAX_IMAGE_BYTES => Err(CmdError::invalid_path("Das Bild ist zu groß")),
        Ok(_) => Ok(fs::read(&p)?),
    })
    .await?;
    Ok(tauri::ipc::Response::new(bytes))
}

/// Auswahldialog „Bild platzieren …“ (PNG, JPG).
#[tauri::command]
pub async fn pick_image_files(app: AppHandle) -> CmdResult<Vec<String>> {
    blocking(move || {
        let picked = app
            .dialog()
            .file()
            .add_filter("Bilder (PNG, JPG)", &["png", "jpg", "jpeg"])
            .blocking_pick_files()
            .unwrap_or_default();
        picked
            .into_iter()
            .map(|p| {
                p.into_path()
                    .map(|p| path_string(&p))
                    .map_err(|e| CmdError::io(e.to_string()))
            })
            .collect()
    })
    .await
}

// ---------- Medien ----------

#[tauri::command]
pub async fn pick_media_files(app: AppHandle) -> CmdResult<Vec<String>> {
    blocking(move || {
        let picked = app
            .dialog()
            .file()
            .add_filter(
                "Medien",
                &[
                    "mov", "mp4", "m4v", "mxf", "wav", "mp3", "aac", "m4a", "aif", "aiff", "png",
                    "jpg", "jpeg", "heic",
                ],
            )
            .blocking_pick_files()
            .unwrap_or_default();
        picked
            .into_iter()
            .map(|p| {
                p.into_path()
                    .map(|p| path_string(&p))
                    .map_err(|e| CmdError::io(e.to_string()))
            })
            .collect()
    })
    .await
}

// ---------- Effekt-Bibliothek ----------

#[derive(Deserialize, Clone, Copy)]
#[serde(rename_all = "lowercase")]
pub enum LibraryKind {
    Lut,
    Sound,
}

impl LibraryKind {
    fn dir(self) -> &'static str {
        match self {
            LibraryKind::Lut => "LUTs",
            LibraryKind::Sound => "Sounds",
        }
    }
    fn extensions(self) -> &'static [&'static str] {
        match self {
            LibraryKind::Lut => &["cube"],
            LibraryKind::Sound => &["wav", "mp3", "m4a"],
        }
    }
    fn accepts(self, p: &Path) -> bool {
        p.extension()
            .and_then(|e| e.to_str())
            .is_some_and(|e| self.extensions().contains(&e.to_ascii_lowercase().as_str()))
    }
}

#[derive(Serialize)]
pub struct LibraryFile {
    rel: String,
    path: String,
    name: String,
}

/// Auswahldialog für eine LUT (`.cube`) oder einen Sound (`.wav`, `.mp3`, `.m4a`); `None` = abgebrochen.
#[tauri::command]
pub async fn pick_library_file(app: AppHandle, kind: LibraryKind) -> CmdResult<Option<String>> {
    blocking(move || {
        let (label, exts) = match kind {
            LibraryKind::Lut => ("3D-LUT (.cube)", kind.extensions()),
            LibraryKind::Sound => ("Ton (.wav, .mp3, .m4a)", kind.extensions()),
        };
        let picked = app
            .dialog()
            .file()
            .add_filter(label, exts)
            .blocking_pick_file();
        picked
            .map(|p| {
                p.into_path()
                    .map(|p| path_string(&p))
                    .map_err(|e| CmdError::io(e.to_string()))
            })
            .transpose()
    })
    .await
}

/// Kopiert eine gewählte Datei in die Bibliothek (`LUTs/` bzw. `Sounds/`, freier Name).
#[tauri::command]
pub async fn import_library_file(
    app: AppHandle,
    kind: LibraryKind,
    src: String,
) -> CmdResult<LibraryFile> {
    let root = library_root(&app)?;
    blocking(move || {
        let src = PathBuf::from(&src);
        if !kind.accepts(&src) || !src.is_file() {
            return Err(CmdError::invalid_path(format!(
                "Diese Datei passt nicht: {}",
                src.display()
            )));
        }
        if fs::metadata(&src)?.len() > paths::MAX_TEXT_BYTES * 8 {
            return Err(CmdError::invalid_path("Die Datei ist zu groß"));
        }
        let file_name = src
            .file_name()
            .and_then(|n| n.to_str())
            .ok_or_else(|| CmdError::invalid_path(format!("Kein Dateiname: {}", src.display())))?;
        // Dateiname ohne Pfad- und Filtersonderzeichen (er landet in Pfaden von ffmpeg-Filtern).
        let clean: String = file_name
            .chars()
            .map(|c| {
                if c.is_alphanumeric() || " _.()-".contains(c) {
                    c
                } else {
                    '_'
                }
            })
            .collect();
        let dir = root.join(kind.dir());
        fs::create_dir_all(&dir)?;
        let name = paths::unique_name(|n| dir.join(n).exists(), clean.trim_start_matches('.'));
        let dest = dir.join(&name);
        fs::copy(&src, &dest)?;
        Ok(LibraryFile {
            rel: format!("{}/{name}", kind.dir()),
            path: path_string(&dest),
            name,
        })
    })
    .await
}

/// Schreibt Bytes in die Bibliothek (erzeugte Soundeffekte, Verzeichnisdatei `index.json`).
#[tauri::command]
pub async fn write_library_file(app: AppHandle, rel: String, bytes: String) -> CmdResult<String> {
    let rel = paths::validate_library_rel(&rel)?;
    let target = library_root(&app)?.join(rel);
    let data = base64::engine::general_purpose::STANDARD
        .decode(bytes.as_bytes())
        .map_err(|e| CmdError::new("parse", format!("Base64: {e}")))?;
    let written = target.clone();
    blocking(move || {
        if let Some(parent) = written.parent() {
            fs::create_dir_all(parent)?;
        }
        write_atomic(&written, &data, 0)?;
        Ok(())
    })
    .await?;
    Ok(path_string(&target))
}

/// Liest eine Textdatei der Bibliothek (`index.json`, `LUTs/*.cube`); fehlt sie, kommt `None`.
#[tauri::command]
pub async fn read_library_text(app: AppHandle, rel: String) -> CmdResult<Option<String>> {
    let rel = paths::validate_library_rel(&rel)?;
    let target = library_root(&app)?.join(rel);
    blocking(move || read_text_limited(&target)).await
}

/// Entfernt eine Datei aus der Bibliothek (Dateien, die schon in Projekten liegen, bleiben).
#[tauri::command]
pub async fn remove_library_file(app: AppHandle, rel: String) -> CmdResult<()> {
    let rel = paths::validate_library_rel(&rel)?;
    let target = library_root(&app)?.join(rel);
    blocking(move || match fs::remove_file(&target) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e.into()),
        _ => Ok(()),
    })
    .await
}

/// Liest `LUTs/<Name>.cube` im Projektordner (Vorschau der eigenen LUT eines Clips).
#[tauri::command]
pub async fn read_project_text(
    app: AppHandle,
    dir: String,
    rel: String,
) -> CmdResult<Option<String>> {
    let rel = paths::validate_project_lut_rel(&rel)?;
    let target = project_dir_checked(&app, &dir)?.join(rel);
    blocking(move || read_text_limited(&target)).await
}

fn read_text_limited(target: &Path) -> CmdResult<Option<String>> {
    match fs::metadata(target) {
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(e.into()),
        Ok(m) if m.len() > paths::MAX_TEXT_BYTES => {
            Err(CmdError::invalid_path("Die Datei ist zu groß"))
        }
        Ok(_) => {
            let bytes = fs::read(target)?;
            String::from_utf8(bytes)
                .map(Some)
                .map_err(|_| CmdError::new("parse", "Die Datei ist kein Text"))
        }
    }
}

#[derive(Deserialize, Clone, Copy)]
#[serde(rename_all = "lowercase")]
pub enum ImportMode {
    Copy,
    Link,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MediaItem {
    #[serde(flatten)]
    info: MediaInfo,
    id: String,
    name: String,
    path: String,
    proxy_path: Option<String>,
    shot_size: Option<String>,
}

#[tauri::command]
pub async fn import_media(
    app: AppHandle,
    dir: String,
    paths: Vec<String>,
    mode: ImportMode,
) -> CmdResult<Vec<MediaItem>> {
    let dir = project_dir_checked(&app, &dir)?;
    let items = blocking(move || {
        let tools = Tools::from_env();
        // Erst alles prüfen, dann kopieren: ein kaputter Eintrag lässt keine halben Importe zurück.
        let mut probed = Vec::with_capacity(paths.len());
        for p in &paths {
            let src = PathBuf::from(p);
            let info = probe(&tools, &src)?;
            probed.push((src, info));
        }
        let mut items = Vec::with_capacity(probed.len());
        for (src, info) in probed {
            let file_name = src
                .file_name()
                .and_then(|n| n.to_str())
                .ok_or_else(|| {
                    CmdError::invalid_path(format!("Kein Dateiname: {}", src.display()))
                })?
                .to_string();
            let (name, path) = match mode {
                ImportMode::Link => (file_name, src),
                ImportMode::Copy => {
                    let target_dir = dir.join("Medien");
                    fs::create_dir_all(&target_dir)?;
                    let name = paths::unique_name(|n| target_dir.join(n).exists(), &file_name);
                    let dest = target_dir.join(&name);
                    fs::copy(&src, &dest)?;
                    (name, dest)
                }
            };
            items.push(MediaItem {
                info,
                id: uuid::Uuid::new_v4().to_string(),
                name,
                path: path_string(&path),
                proxy_path: None,
                shot_size: None,
            });
        }
        Ok(items)
    })
    .await?;
    for i in &items {
        allow_asset(&app, Path::new(&i.path));
    }
    Ok(items)
}

#[tauri::command]
pub async fn create_proxy(
    app: AppHandle,
    dir: String,
    media_id: String,
    path: String,
    job_id: String,
) -> CmdResult<String> {
    paths::validate_id(&media_id)?;
    let out = project_dir_checked(&app, &dir)?
        .join("Proxies")
        .join(format!("{media_id}.mp4"));
    let out_for_job = out.clone();
    let handle = app.clone();
    blocking(move || {
        let tools = Tools::from_env();
        let input = PathBuf::from(&path);
        let info = probe(&tools, &input)?;
        if let Some(parent) = out_for_job.parent() {
            fs::create_dir_all(parent)?;
        }
        let args = proxy_args(&input, &out_for_job, &info, default_h264_encoder());
        mw_run_ffmpeg(&tools, &args, info.duration_sec, |p| {
            emit_progress(&handle, &job_id, p)
        })?;
        Ok(())
    })
    .await?;
    allow_asset(&app, &out);
    Ok(path_string(&out))
}

#[tauri::command]
pub async fn write_file(
    app: AppHandle,
    dir: String,
    rel: String,
    bytes: String,
) -> CmdResult<String> {
    let rel = paths::validate_rel(&rel)?;
    let target = project_dir_checked(&app, &dir)?.join(rel);
    let data = base64::engine::general_purpose::STANDARD
        .decode(bytes.as_bytes())
        .map_err(|e| CmdError::new("parse", format!("Base64: {e}")))?;
    let written = target.clone();
    blocking(move || {
        if let Some(parent) = written.parent() {
            fs::create_dir_all(parent)?;
        }
        write_atomic(&written, &data, 0)?;
        Ok(())
    })
    .await?;
    allow_asset(&app, &target);
    Ok(path_string(&target))
}

#[tauri::command]
pub async fn run_ffmpeg(
    app: AppHandle,
    args: Vec<String>,
    duration_sec: f64,
    job_id: String,
) -> CmdResult<()> {
    paths::validate_ffmpeg_args(&[projects_root(&app)?, cache_root(&app)?], &args)?;
    let args = paths::with_protocol_whitelist(&args);
    blocking(move || {
        mw_run_ffmpeg(&Tools::from_env(), &args, duration_sec, |p| {
            emit_progress(&app, &job_id, p)
        })?;
        Ok(())
    })
    .await
}

#[tauri::command]
pub async fn analyze(path: String, segments: Vec<Segment>) -> CmdResult<Measurements> {
    blocking(move || Ok(mw_analyze(&Tools::from_env(), Path::new(&path), &segments)?)).await
}

#[tauri::command]
pub async fn extract_frames(
    app: AppHandle,
    path: String,
    times: Vec<f64>,
    max_width: u32,
) -> CmdResult<Vec<String>> {
    let out_dir = cache_root(&app)?
        .join("frames")
        .join(uuid::Uuid::new_v4().to_string());
    let frames = blocking(move || {
        Ok(mw_extract_frames(
            &Tools::from_env(),
            Path::new(&path),
            &times,
            max_width,
            &out_dir,
        )?)
    })
    .await?;
    for f in &frames {
        allow_asset(&app, f);
    }
    Ok(frames.iter().map(|p| path_string(p)).collect())
}

// ---------- Gemini (läuft nur auf ausdrücklichen Aufruf) ----------

#[tauri::command]
pub async fn has_gemini_key() -> CmdResult<bool> {
    blocking(|| Ok(keychain::get_key()?.is_some())).await
}

#[tauri::command]
pub async fn set_gemini_key(key: Option<String>) -> CmdResult<()> {
    blocking(move || keychain::set_key(key.as_deref())).await
}

fn require_key() -> CmdResult<String> {
    keychain::get_key()?
        .ok_or_else(|| CmdError::new("invalid_key", "Kein Gemini-Schlüssel gespeichert"))
}

#[tauri::command]
pub async fn gemini_list_models() -> CmdResult<Vec<String>> {
    blocking(|| Ok(gemini::gemini_models(&require_key()?)?)).await
}

#[tauri::command]
pub async fn gemini_generate(
    app: AppHandle,
    model: String,
    prompt: String,
    image_paths: Vec<String>,
    schema: Value,
) -> CmdResult<String> {
    // Bilder nur aus Zwischenspeicher oder Projektordnern lesen.
    let roots = [cache_root(&app)?, projects_root(&app)?];
    blocking(move || {
        let mut images = Vec::with_capacity(image_paths.len());
        for p in &image_paths {
            let path = PathBuf::from(p);
            if !roots.iter().any(|r| paths::is_within(r, &path)) {
                return Err(CmdError::invalid_path(format!(
                    "Bild außerhalb der Arbeitsordner: {p}"
                )));
            }
            images.push(base64::engine::general_purpose::STANDARD.encode(fs::read(&path)?));
        }
        let body = gemini::gemini_request_body(&prompt, &images, &schema);
        Ok(gemini::gemini_generate(&require_key()?, &model, &body)?)
    })
    .await
}

// ---------- Link-Prüfung (nur beim Abgeben einer Recherche) ----------

/// Prüft höchstens sechs Recherche-Links (nur http(s), keine lokalen oder privaten Adressen); siehe `mw_media::links`.
#[tauri::command]
pub async fn check_urls(urls: Vec<String>) -> CmdResult<Vec<UrlCheck>> {
    blocking(move || Ok(mw_media::check_urls(&urls))).await
}

// ---------- Finder ----------

#[tauri::command]
pub async fn reveal_in_finder(path: String) -> CmdResult<()> {
    blocking(move || {
        tauri_plugin_opener::reveal_item_in_dir(path).map_err(|e| CmdError::io(e.to_string()))
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn whitelisted_export_like_command_runs_with_real_ffmpeg() {
        let d = std::env::temp_dir().join(format!("mw-ff-{}", uuid::Uuid::new_v4()));
        fs::create_dir_all(&d).unwrap();
        let tools = Tools::from_env();
        let s = |p: &Path| path_string(p);
        let src = d.join("src.mp4");
        let make: Vec<String> = [
            "-f",
            "lavfi",
            "-i",
            "color=c=red:s=320x240:r=25:d=1",
            "-f",
            "lavfi",
            "-i",
            "anullsrc=r=48000:cl=stereo",
            "-t",
            "1",
            "-c:v",
            "mpeg4",
            "-c:a",
            "aac",
            "-shortest",
        ]
        .iter()
        .map(|x| x.to_string())
        .chain([s(&src)])
        .collect();
        mw_run_ffmpeg(&tools, &make, 1.0, |_| {}).unwrap();
        let out = d.join("out.mp4");
        let args: Vec<String> = [
            "-i", &s(&src), "-f", "lavfi", "-i", "color=black:s=320x240:r=25:d=1", "-f", "lavfi",
            "-i", "anullsrc=r=48000:cl=stereo", "-filter_complex",
            "[0:v][1:v]overlay=enable='between(t,0,1)'[v];[0:a][2:a]amix=inputs=2:duration=first[a]",
            "-map", "[v]", "-map", "[a]", "-t", "1", "-c:v", "mpeg4", "-c:a", "aac", "-r", "25",
        ].iter().map(|x| x.to_string()).chain([s(&out)]).collect();
        paths::validate_ffmpeg_args(std::slice::from_ref(&d), &args).unwrap();
        let guarded = paths::with_protocol_whitelist(&args);
        assert_eq!(
            guarded
                .iter()
                .filter(|a| *a == "-protocol_whitelist")
                .count(),
            3
        );
        mw_run_ffmpeg(&tools, &guarded, 1.0, |_| {}).unwrap();
        assert!(out.metadata().unwrap().len() > 0);
        fs::remove_dir_all(&d).unwrap();
    }

    #[test]
    fn state_shape_needs_all_core_fields() {
        let ok = json!({"version":1,"installId":"i","createdAt":1,"schedule":{},"assignments":[],"evaluations":[],"settings":{}});
        assert!(valid_state_shape(ok.to_string().as_bytes()));
        let mut bad = ok.clone();
        bad["version"] = json!(2);
        assert!(!valid_state_shape(bad.to_string().as_bytes()));
        let mut bad = ok;
        bad.as_object_mut().unwrap().remove("settings");
        assert!(!valid_state_shape(bad.to_string().as_bytes()));
        assert!(!valid_state_shape(b"{kaputt"));
    }

    #[test]
    fn asset_paths_are_collected_from_project() {
        let p = json!({
            "version": 1, "assignmentId": "a", "sequences": [],
            "media": [
                {"id": "1", "path": "/v/a.mov", "proxyPath": "/p/1.mp4"},
                {"id": "2", "path": "/v/b.wav", "proxyPath": null},
                {"id": "3"}
            ],
            "exports": [{"path": "/e/out.mp4"}, {"path": ""}, {"name": "x"}]
        });
        assert_eq!(
            project_asset_paths(&p),
            vec!["/v/a.mov", "/p/1.mp4", "/v/b.wav", "/e/out.mp4"]
        );
        assert!(project_asset_paths(&json!({"version": 1})).is_empty());
    }

    #[test]
    fn project_shape_needs_media_and_sequences() {
        let ok = json!({"version":1,"assignmentId":"a","media":[],"sequences":[]});
        assert!(valid_project_shape(ok.to_string().as_bytes()));
        let free = json!({"version":1,"freeProjectId":"p-1","media":[],"sequences":[]});
        assert!(valid_project_shape(free.to_string().as_bytes()));
        assert!(!valid_project_shape(
            json!({"version":1,"media":[],"sequences":[]})
                .to_string()
                .as_bytes()
        ));
        assert!(!valid_project_shape(
            json!({"version":1}).to_string().as_bytes()
        ));
    }

    fn bild_doc() -> Value {
        json!({
            "version": 1, "width": 1280, "height": 720, "ppi": 72, "background": "white",
            "activeLayerId": "l-1",
            "layers": [
                {"id": "l-1", "kind": "pixel", "width": 1280, "height": 720},
                {"id": "t_2", "kind": "text", "text": "Hallo"},
                {"id": "s3", "kind": "shape"},
                {"id": "a4", "kind": "adjustment", "adjustment": {"type": "curves"},
                 "mask": {"enabled": true, "ox": 0, "oy": 0, "w": 1280, "h": 720}}
            ]
        })
    }

    #[test]
    fn motion_shape_is_checked() {
        let ok = json!({"version":1,"width":1920,"height":1080,"fps":25,"durationFrames":125,"background":null,
            "layers":[{"id":"a-1","kind":"text"},{"id":"b","kind":"solid"}]});
        assert!(valid_motion_value(&ok));
        assert!(valid_motion_shape(ok.to_string().as_bytes()));
        for (key, val) in [
            ("version", json!(2)),
            ("width", json!(0)),
            ("height", json!(9000)),
            ("fps", json!(0)),
            ("durationFrames", json!(1.5)),
            ("layers", json!([{"id":"../x","kind":"text"}])),
            ("layers", json!([{"id":"a","kind":"video"}])),
            ("layers", json!({})),
        ] {
            let mut v = ok.clone();
            v[key] = val;
            assert!(!valid_motion_value(&v), "{key}");
        }
        assert!(!valid_bild_value(&ok));
    }

    #[test]
    fn bild_shape_is_checked_separately_from_projects() {
        let ok = bild_doc();
        assert!(valid_bild_value(&ok));
        assert!(valid_bild_shape(ok.to_string().as_bytes()));
        // Ein Schnitt-Projekt ist kein Bild-Dokument und umgekehrt.
        assert!(!valid_project_shape(ok.to_string().as_bytes()));
        assert!(!valid_bild_shape(
            json!({"version":1,"freeProjectId":"p-1","media":[],"sequences":[]})
                .to_string()
                .as_bytes()
        ));
        let mut empty_ok = ok.clone();
        empty_ok["layers"] = json!([]);
        empty_ok["activeLayerId"] = Value::Null;
        assert!(valid_bild_value(&empty_ok));
        for (key, bad) in [
            ("version", json!(2)),
            ("width", json!(0)),
            ("width", json!(8001)),
            ("height", json!(12.5)),
            ("ppi", json!("72")),
            ("background", json!("rot")),
            ("layers", json!({})),
            ("activeLayerId", json!(3)),
        ] {
            let mut v = ok.clone();
            v[key] = bad;
            assert!(!valid_bild_value(&v), "{key}");
        }
        for layer in [
            json!({"id": "../x", "kind": "pixel"}),
            json!({"id": "a/b", "kind": "text"}),
            json!({"id": "", "kind": "shape"}),
            json!({"id": "ok", "kind": "video"}),
            json!({"kind": "pixel"}),
        ] {
            let mut v = ok.clone();
            v["layers"] = json!([layer]);
            assert!(!valid_bild_value(&v), "{layer}");
        }
        assert!(!valid_bild_shape(b"{kaputt"));
    }

    #[test]
    fn ton_shape_is_checked() {
        let ok = json!({"version":1,"sampleRate":48000,"channels":2,"current":"Bearbeitung/schritt-2.wav",
            "history":[{"label":"Original","path":"Bearbeitung/original.wav"},{"label":"Fade","path":"Bearbeitung/schritt-2.wav"}]});
        assert!(valid_ton_value(&ok));
        assert!(valid_ton_shape(ok.to_string().as_bytes()));
        for (key, val) in [
            ("version", json!(2)),
            ("sampleRate", json!(100)),
            ("channels", json!(0)),
            ("channels", json!(9)),
            ("current", json!("Bearbeitung/anderes.wav")),
            ("history", json!([])),
            ("history", json!([{"label":"x","path":"../x.wav"}])),
            (
                "history",
                json!([{"label":"x","path":"Bearbeitung/a/b.wav"}]),
            ),
            ("history", json!([{"label":"x","path":"Bearbeitung/a.mp3"}])),
        ] {
            let mut v = ok.clone();
            v[key] = val;
            assert!(!valid_ton_value(&v), "{key}");
        }
        let long: Vec<Value> = (0..21)
            .map(|i| json!({"label":"s","path":format!("Bearbeitung/s{i}.wav")}))
            .collect();
        let mut v = ok.clone();
        v["history"] = Value::Array(long);
        v["current"] = json!("Bearbeitung/s0.wav");
        assert!(!valid_ton_value(&v), "höchstens 20 Schritte");
        assert!(!valid_motion_value(&ok));
    }

    #[test]
    fn motion_version_embeds_layer_images() {
        let d = std::env::temp_dir().join(format!("mw-motion-{}", uuid::Uuid::new_v4()));
        fs::create_dir_all(d.join("Bilder")).unwrap();
        assert!(build_motion_version(&d).is_err());
        let doc = json!({"version":1,"width":1920,"height":1080,"fps":25,"durationFrames":125,"background":null,
            "layers":[{"id":"a","kind":"image","file":"Bilder/a.png"},{"id":"b","kind":"image","file":"Bilder/fehlt.jpg"},
                      {"id":"c","kind":"image","file":"Bilder/../x.png"},{"id":"d","kind":"text"}]});
        save_json(&d.join(MOTION_FILE), &doc).unwrap();
        fs::write(d.join("Bilder").join("a.png"), [137u8, 80, 78, 71]).unwrap();
        fs::write(d.join("Bilder").join("alt.png"), [1u8]).unwrap();
        let v: Value = serde_json::from_slice(&build_motion_version(&d).unwrap()).unwrap();
        assert!(valid_motion_version(&v));
        let images = v["images"].as_object().unwrap();
        assert_eq!(images.len(), 1, "nur vorhandene, gültige Bilder der Ebenen");
        assert_eq!(images["Bilder/a.png"], json!("iVBORw=="));
        let mut broken = v.clone();
        broken["images"]["../x.png"] = json!("AA==");
        assert!(!valid_motion_version(&broken));
        assert!(valid_motion_image("Bilder/a-1_b.JPEG") && !valid_motion_image("Bilder/a/b.png"));
        fs::remove_dir_all(&d).unwrap();
    }

    #[test]
    fn bild_version_embeds_pixel_layer_and_mask_pngs() {
        let d = std::env::temp_dir().join(format!("mw-bild-{}", uuid::Uuid::new_v4()));
        fs::create_dir_all(d.join(BILD_LAYER_DIR)).unwrap();
        assert!(build_bild_version(&d).is_err());
        save_json(&d.join(BILD_FILE), &bild_doc()).unwrap();
        fs::write(d.join(BILD_LAYER_DIR).join("l-1.png"), [137u8, 80, 78, 71]).unwrap();
        // Maske einer Einstellungsebene (Teil E): kommt als `<id>.mask` in die Version
        fs::write(
            d.join(BILD_LAYER_DIR).join("a4.mask.png"),
            [137u8, 80, 78, 71],
        )
        .unwrap();
        // fremde Dateien im Ebenen-Ordner gehören nicht in die Version
        fs::write(d.join(BILD_LAYER_DIR).join("alt.png"), [1u8]).unwrap();
        let v: Value = serde_json::from_slice(&build_bild_version(&d).unwrap()).unwrap();
        assert!(valid_bild_version(&v));
        assert_eq!(v["doc"], bild_doc());
        let layers = v["layers"].as_object().unwrap();
        assert_eq!(layers.len(), 2);
        assert_eq!(layers["l-1"], json!("iVBORw=="));
        assert_eq!(layers["a4.mask"], json!("iVBORw=="));
        // Speichern und Lesen über die Versionsablage
        let dir = d.join(versions::VERSION_DIR);
        let name = "2026-11-28 10-00-00.json";
        versions::save_version_bytes(&dir, name, &build_bild_version(&d).unwrap(), 20).unwrap();
        let back: Value =
            serde_json::from_slice(&versions::read_version(&dir, name).unwrap()).unwrap();
        assert_eq!(back, v);
        let mut broken = v.clone();
        broken["layers"]["l-1"] = json!(5);
        assert!(!valid_bild_version(&broken));
        fs::remove_dir_all(&d).unwrap();
    }

    #[test]
    fn image_reads_stay_in_the_project_root() {
        let root = Path::new("/home/u/Movies/Medienwerkstatt");
        assert!(
            image_path_checked(root, "/home/u/Movies/Medienwerkstatt/F_X_1/Ebenen/l-1.png").is_ok()
        );
        assert!(
            image_path_checked(root, "/home/u/Movies/Medienwerkstatt/F_X_1/Medien/Foto.JPG")
                .is_ok()
        );
        for bad in [
            "/home/u/Movies/Medienwerkstatt/F_X_1/bild.json",
            "/home/u/Movies/Medienwerkstatt/../geheim.png",
            "/etc/x.png",
            "relativ.png",
            "/home/u/Movies/MedienwerkstattX/a.png",
        ] {
            assert_eq!(
                image_path_checked(root, bad).unwrap_err().code,
                "invalid_path",
                "{bad}"
            );
        }
    }

    #[test]
    fn missing_file_loads_as_null_and_backup_is_reported() {
        let d = std::env::temp_dir().join(format!("mw-cmd-{}", uuid::Uuid::new_v4()));
        fs::create_dir_all(&d).unwrap();
        let f = d.join("state.json");
        let none = load_json(&f, valid_state_shape).unwrap();
        assert!(none.value.is_none() && !none.restored_from_backup);
        let v = json!({"version":1,"installId":"i","createdAt":1,"schedule":{},"assignments":[],"evaluations":[],"settings":{}});
        save_json(&f, &v).unwrap();
        save_json(&f, &v).unwrap();
        fs::write(&f, b"kaputt").unwrap();
        let r = load_json(&f, valid_state_shape).unwrap();
        assert!(r.value.is_some() && r.restored_from_backup);
        fs::remove_dir_all(&d).unwrap();
    }
}
