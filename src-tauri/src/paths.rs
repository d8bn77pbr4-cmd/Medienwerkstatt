//! Reine Pfadprüfungen (ohne Dateizugriff, daher einfach zu testen).

use crate::error::{CmdError, CmdResult};
use std::path::{Component, Path, PathBuf};

/// Unterordner eines Projekts (`LUTs` nimmt eigene 3D-LUTs auf, die das Projekt benutzt).
pub const PROJECT_SUBDIRS: [&str; 6] =
    ["Medien", "Proxies", "Cache", "Export", "Recherche", "LUTs"];

/// Ordner der Effekt-Bibliothek unter dem Projekt-Stamm (eigene LUTs und Sounds, erzeugte Soundeffekte). Kein Projektname.
pub const LIBRARY_DIR: &str = "Effekte-Bibliothek";
/// Größte Textdatei, die Bibliothek und Projekt für Vorschau und Prüfung liefern (65³ Zeilen einer LUT ≈ 8 MB).
pub const MAX_TEXT_BYTES: u64 = 32 * 1024 * 1024;

fn has_parent_component(p: &Path) -> bool {
    p.components().any(|c| matches!(c, Component::ParentDir))
}

/// Projektordnername: ein Name, kein Pfad (`/`, `\`, `..`, führender Punkt, NUL verboten).
pub fn validate_folder(folder: &str) -> CmdResult<()> {
    if folder.is_empty()
        || folder == LIBRARY_DIR
        || folder.contains(['/', '\\', '\0'])
        || folder.contains("..")
        || folder.starts_with('.')
    {
        return Err(CmdError::invalid_path(format!(
            "Ungültiger Ordnername: {folder}"
        )));
    }
    Ok(())
}

/// Relativer Pfad innerhalb eines Projekts: nicht absolut, kein `..`.
pub fn validate_rel(rel: &str) -> CmdResult<PathBuf> {
    let p = Path::new(rel);
    if rel.is_empty() || rel.contains('\0') || p.is_absolute() || has_parent_component(p) {
        return Err(CmdError::invalid_path(format!("Ungültiger Pfad: {rel}")));
    }
    Ok(p.to_path_buf())
}

/// Pfad in der Effekt-Bibliothek: `index.json` oder `Sounds/<Datei>` bzw. `LUTs/<Datei>` (genau eine Ebene, keine Steuer-
/// oder Pfadzeichen im Namen).
pub fn validate_library_rel(rel: &str) -> CmdResult<PathBuf> {
    let p = validate_rel(rel)?;
    let parts: Vec<&str> = rel.split('/').collect();
    let plain = |n: &str| {
        !n.is_empty()
            && !n.starts_with('.')
            && !n.contains(['\\', '\0', ':'])
            && !n.chars().any(char::is_control)
    };
    let ok = match parts.as_slice() {
        ["index.json"] => true,
        [dir, name] => matches!(*dir, "Sounds" | "LUTs") && plain(name),
        _ => false,
    };
    if !ok {
        return Err(CmdError::invalid_path(format!(
            "Ungültiger Bibliothekspfad: {rel}"
        )));
    }
    Ok(p)
}

/// Pfad einer LUT im Projekt: genau `LUTs/<Name>.cube`.
pub fn validate_project_lut_rel(rel: &str) -> CmdResult<PathBuf> {
    let p = validate_rel(rel)?;
    let parts: Vec<&str> = rel.split('/').collect();
    let ok = matches!(parts.as_slice(), ["LUTs", name]
        if name.to_ascii_lowercase().ends_with(".cube")
            && !name.starts_with('.')
            && !name.contains(['\\', '\0', ':'])
            && !name.chars().any(char::is_control));
    if !ok {
        return Err(CmdError::invalid_path(format!("Keine Projekt-LUT: {rel}")));
    }
    Ok(p)
}

/// Einfache Kennung (Dateiname ohne Endung): Buchstaben, Ziffern, `-`, `_`.
pub fn validate_id(id: &str) -> CmdResult<()> {
    if id.is_empty()
        || !id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
    {
        return Err(CmdError::invalid_path(format!("Ungültige Kennung: {id}")));
    }
    Ok(())
}

/// `p` ist absolut, enthält kein `..` und liegt unter `root`.
pub fn is_within(root: &Path, p: &Path) -> bool {
    p.is_absolute() && !has_parent_component(p) && p.starts_with(root)
}

/// Prüft, dass `dir` ein Ordner unter der Projektwurzel ist.
pub fn validate_project_dir(root: &Path, dir: &str) -> CmdResult<PathBuf> {
    let p = PathBuf::from(dir);
    if !is_within(root, &p) {
        return Err(CmdError::invalid_path(format!("Kein Projektordner: {dir}")));
    }
    Ok(p)
}

const PROTOCOLS: [&str; 17] = [
    "http", "https", "rtmp", "rtmps", "rtsp", "tcp", "udp", "ftp", "srt", "tls", "crypto", "cache",
    "async", "subfile", "concat", "gopher", "unix",
];

/// Argument spricht ein Netzwerk- oder Hüllprotokoll an (`://`, `movie=`, `proto:` nach Trennzeichen).
/// Filterketten wie `afade=t=in:st=0:d=0.5` oder `concat=n=2:v=1:a=1` bleiben erlaubt.
fn is_network_arg(arg: &str) -> bool {
    let a = arg.to_ascii_lowercase();
    if a.contains("://") || a.contains("movie=") {
        return true;
    }
    let bytes = a.as_bytes();
    (0..bytes.len()).any(|i| {
        let boundary = i == 0 || matches!(bytes[i - 1], b'|' | b',' | b';' | b':' | b'=');
        boundary
            && (PROTOCOLS.iter().chain(["data"].iter()))
                .any(|p| a[i..].strip_prefix(p).is_some_and(|r| r.starts_with(':')))
    })
}

const FORBIDDEN_FORMATS: [&str; 6] = [
    "tee",
    "segment",
    "stream_segment",
    "ssegment",
    "hls",
    "dash",
];

/// Eingabemuster einer Bildfolge (`-f image2 -i <Muster>`, Motion-Render): absoluter Pfad unter einer Wurzel, Dateiname
/// `…%0Nd….png` mit genau einem Zähler (N = 1–9) und sonst ohne `%`. `image2` als Ausgabeformat bleibt verboten.
fn valid_image_pattern(roots: &[PathBuf], pattern: &str) -> bool {
    let p = Path::new(pattern);
    let Some(name) = p.file_name().and_then(|n| n.to_str()) else {
        return false;
    };
    let lower = name.to_ascii_lowercase();
    let Some(stem) = lower.strip_suffix(".png") else {
        return false;
    };
    let mut parts = stem.split('%');
    parts.next();
    let counters: Vec<&str> = parts.collect();
    let counter_ok = counters.len() == 1 && {
        let c = counters[0].as_bytes();
        c.len() >= 3 && c[0] == b'0' && (b'1'..=b'9').contains(&c[1]) && c[2] == b'd'
    };
    counter_ok
        && !pattern[..pattern.len() - name.len()].contains('%')
        && roots.iter().any(|r| is_within(r, p))
}
/// Gemeinsame Positivliste (`ffmpeg-options.json`): Rust prüft damit die Argumente, die
/// TypeScript-Tests prüfen den Export-Aufbau gegen dieselbe Datei.
#[derive(serde::Deserialize)]
struct FfmpegOptions {
    flags: Vec<String>,
    #[serde(rename = "valueOptions")]
    value_options: Vec<String>,
    /// Erlaubte Filter in Filtergraphen (`-filter_complex`, `-vf`, `-af`, `-filter`, `-f lavfi -i …`).
    filters: Vec<String>,
}

static FFMPEG_OPTIONS: std::sync::LazyLock<FfmpegOptions> = std::sync::LazyLock::new(|| {
    serde_json::from_str(include_str!("../ffmpeg-options.json"))
        .expect("ffmpeg-options.json ist gültig")
});

/// Erlaubte ffmpeg-Optionen ohne Wert. Alles, was nicht hier oder in `ffmpeg_value_options`
/// steht, lehnt `validate_ffmpeg_args` ab (der Export-Aufbau muss hierin bleiben).
pub fn ffmpeg_flags() -> &'static [String] {
    &FFMPEG_OPTIONS.flags
}

/// Erlaubte ffmpeg-Optionen mit Wert (Grundname ohne `-`; ein Stromwähler wie `:v`, `:a:1`,
/// `:s:v:0` hinter dem Namen ist erlaubt).
pub fn ffmpeg_value_options() -> &'static [String] {
    &FFMPEG_OPTIONS.value_options
}

/// Erlaubte Filter (Quellen wie `color`, `anullsrc`, `haldclutsrc` eingeschlossen). Alles andere – etwa `sendcmd`,
/// `zmq`, `frei0r`, `ladspa` oder `movie` – lehnt `validate_ffmpeg_args` ab.
pub fn ffmpeg_filters() -> &'static [String] {
    &FFMPEG_OPTIONS.filters
}

/// Namen aller Filter eines Filtergraphen, in der Reihenfolge des Auftretens. Getrennt wird an `,` und `;` außerhalb
/// von '…' und nach `\` (wie `av_get_token`); vorangestellte Marken `[x]` und ein `@Instanz`-Zusatz fallen weg.
/// `None`, wenn ein Abschnitt keinen gültigen Namen hat (leer, Sonderzeichen, offene Klammer oder offenes Zitat).
pub fn filter_names(graph: &str) -> Option<Vec<String>> {
    let mut segments: Vec<String> = Vec::new();
    let mut cur = String::new();
    let mut quoted = false;
    let mut chars = graph.chars();
    while let Some(c) = chars.next() {
        if quoted {
            if c == '\'' {
                quoted = false;
            }
            cur.push(c);
        } else if c == '\\' {
            cur.push(c);
            cur.push(chars.next()?);
        } else if c == '\'' {
            quoted = true;
            cur.push(c);
        } else if c == ',' || c == ';' {
            segments.push(std::mem::take(&mut cur));
        } else {
            cur.push(c);
        }
    }
    if quoted {
        return None;
    }
    segments.push(cur);
    let mut names = Vec::with_capacity(segments.len());
    for seg in segments {
        let mut rest = seg.trim_start();
        while let Some(r) = rest.strip_prefix('[') {
            rest = r.split_once(']')?.1.trim_start();
        }
        let end = rest
            .find(|c: char| c == '=' || c == '@' || c == '[' || c.is_whitespace())
            .unwrap_or(rest.len());
        let name = &rest[..end];
        let mut after = &rest[end..];
        if let Some(inst) = after.strip_prefix('@') {
            let n = inst
                .find(|c: char| !(c.is_ascii_alphanumeric() || c == '_'))
                .unwrap_or(inst.len());
            after = &inst[n..];
        }
        let after = after.trim();
        if name.is_empty()
            || !name
                .chars()
                .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '_')
            || !(after.is_empty() || after.starts_with('=') || after.starts_with('['))
        {
            return None;
        }
        names.push(name.to_string());
    }
    Some(names)
}

/// Wert nach `\` entschützen (eine Ebene) und an unmaskierten `seps` trennen; Text in '…' bleibt unberührt.
fn split_unescaped(s: &str, seps: &[char]) -> Vec<String> {
    let mut parts = vec![String::new()];
    let mut quoted = false;
    let mut chars = s.chars();
    while let Some(c) = chars.next() {
        let cur = parts.last_mut().expect("nie leer");
        if quoted {
            if c == '\'' {
                quoted = false;
            } else {
                cur.push(c);
            }
        } else if c == '\\' {
            if let Some(n) = chars.next() {
                cur.push(n);
            }
        } else if c == '\'' {
            quoted = true;
        } else if seps.contains(&c) {
            parts.push(String::new());
        } else {
            cur.push(c);
        }
    }
    parts
}

/// Dateipfade der `lut3d`-Filter eines Graphen (`file=…` oder erste Angabe ohne Namen), entschützt wie in ffmpeg:
/// erst die Ebene des Filtergraphen (`\`, `'`; Ende bei `,`, `;`, `[`), dann die der Filteroptionen (Trenner `:`).
pub fn lut3d_files(graph: &str) -> Vec<String> {
    let mut out = Vec::new();
    let mut rest = graph;
    while let Some(i) = rest.find("lut3d=") {
        let after = &rest[i + "lut3d=".len()..];
        // Ende des Filters: erstes `,`/`;`/`[` außerhalb von '…' und nach `\`.
        let mut end = after.len();
        let mut quoted = false;
        let mut esc = false;
        for (k, c) in after.char_indices() {
            if esc {
                esc = false;
            } else if c == '\\' {
                esc = true;
            } else if c == '\'' {
                quoted = !quoted;
            } else if !quoted && matches!(c, ',' | ';' | '[') {
                end = k;
                break;
            }
        }
        let args = &after[..end];
        // Graph-Ebene entschützen, dann die Optionen an `:` trennen.
        let opts = split_unescaped_graph(args);
        for (n, o) in split_unescaped(&opts, &[':']).iter().enumerate() {
            let (key, val) = match o.split_once('=') {
                Some((k, v)) => (k, v),
                None if n == 0 => ("file", o.as_str()),
                None => continue,
            };
            if key == "file" {
                out.push(val.to_string());
            }
        }
        rest = &after[end..];
    }
    out
}

/// Graph-Ebene: `\x` → `x` (Anführungszeichen ohne Wirkung für die Options-Ebene erhalten).
fn split_unescaped_graph(args: &str) -> String {
    let mut out = String::new();
    let mut chars = args.chars();
    while let Some(c) = chars.next() {
        if c == '\\' {
            if let Some(n) = chars.next() {
                out.push(n);
            }
        } else {
            out.push(c);
        }
    }
    out
}

/// Prüft jeden Filter eines Graphen gegen die Positivliste und jede `lut3d`-Datei auf einen `.cube`-Pfad unter den Wurzeln.
fn check_graph(roots: &[PathBuf], graph: &str) -> CmdResult<()> {
    let names = filter_names(graph)
        .ok_or_else(|| args_error(format!("Filtergraph nicht lesbar: {graph}")))?;
    if let Some(bad) = names.iter().find(|n| !ffmpeg_filters().contains(n)) {
        return Err(args_error(format!("Filter nicht erlaubt: {bad}")));
    }
    for f in lut3d_files(graph) {
        let p = Path::new(&f);
        let cube = p
            .extension()
            .and_then(|e| e.to_str())
            .is_some_and(|e| e.eq_ignore_ascii_case("cube"));
        if !cube || !roots.iter().any(|r| is_within(r, p)) {
            return Err(CmdError::invalid_path(format!(
                "LUT außerhalb der Arbeitsordner: {f}"
            )));
        }
    }
    Ok(())
}

/// Optionen, deren Wert ein Filtergraph ist.
const GRAPH_OPTIONS: [&str; 4] = ["filter_complex", "vf", "af", "filter"];

fn args_error(msg: String) -> CmdError {
    CmdError::new("invalid_args", msg)
}

/// Prüft ffmpeg-Argumente vor dem Start: kein Netzwerk-/Hüllprotokoll, keine dateischreibenden
/// Nebenoptionen oder Mehrfach-Ausgabeformate, nur erlaubte Filter in Filtergraphen (auch `-f lavfi`-Eingaben),
/// und jede Ausgabe (Positionsargument) ist ein absoluter Pfad unter einer der Wurzeln (mindestens eine Ausgabe).
pub fn validate_ffmpeg_args(roots: &[PathBuf], args: &[String]) -> CmdResult<()> {
    if let Some(bad) = args.iter().find(|a| is_network_arg(a)) {
        return Err(args_error(format!("Netzwerkzugriff nicht erlaubt: {bad}")));
    }
    let mut outputs = 0;
    let mut lavfi = false;
    let mut image_in = false;
    let mut i = 0;
    while i < args.len() {
        let a = &args[i];
        if a.len() > 1 && a.starts_with('-') {
            let name = a.to_ascii_lowercase();
            if ffmpeg_flags().contains(&name) {
                i += 1;
                continue;
            }
            let base = name
                .strip_prefix('-')
                .and_then(|n| n.split(':').next())
                .unwrap_or_default();
            if name.starts_with("--") || !ffmpeg_value_options().iter().any(|o| o == base) {
                return Err(args_error(format!("Option nicht erlaubt: {a}")));
            }
            let value = args.get(i + 1);
            if base == "f" {
                if let Some(v) = value {
                    image_in = v.eq_ignore_ascii_case("image2");
                    if FORBIDDEN_FORMATS.contains(&v.to_ascii_lowercase().as_str()) {
                        return Err(args_error(format!("Format nicht erlaubt: {v}")));
                    }
                    lavfi = v.eq_ignore_ascii_case("lavfi");
                }
            } else if base == "i" {
                if image_in && !value.is_some_and(|v| valid_image_pattern(roots, v)) {
                    return Err(args_error(format!(
                        "Bildfolge nur als Muster unter den Arbeitsordnern: {}",
                        value.map(String::as_str).unwrap_or_default()
                    )));
                }
                image_in = false;
                // Eine `-f lavfi`-Eingabe ist ein Filtergraph (z. B. `color=…`, `anullsrc=…`).
                if lavfi {
                    check_graph(roots, value.map(String::as_str).unwrap_or_default())?;
                }
                lavfi = false;
            } else if GRAPH_OPTIONS.contains(&base) {
                check_graph(roots, value.map(String::as_str).unwrap_or_default())?;
            }
            i += 2;
        } else {
            if image_in {
                return Err(args_error("image2 nur als Eingabeformat".to_string()));
            }
            if !roots.iter().any(|r| is_within(r, Path::new(a))) {
                return Err(CmdError::invalid_path(format!(
                    "Ausgabe außerhalb der Arbeitsordner: {a}"
                )));
            }
            outputs += 1;
            i += 1;
        }
    }
    if image_in {
        return Err(args_error("image2 nur als Eingabeformat".to_string()));
    }
    if outputs == 0 {
        return Err(CmdError::invalid_path("Keine Ausgabedatei angegeben"));
    }
    Ok(())
}

/// Setzt vor jedes `-i` die Eingabe-Einschränkung `-protocol_whitelist file,pipe`
/// (zweite Verteidigungslinie gegen Netzwerk-Eingaben).
pub fn with_protocol_whitelist(args: &[String]) -> Vec<String> {
    let mut out = Vec::with_capacity(args.len() + 4);
    for a in args {
        if a == "-i" {
            out.extend(["-protocol_whitelist".to_string(), "file,pipe".to_string()]);
        }
        out.push(a.clone());
    }
    out
}

/// Freier Zielname in `dir`: `name`, sonst `name (2).ext`, `name (3).ext` …
pub fn unique_name(exists: impl Fn(&str) -> bool, file_name: &str) -> String {
    if !exists(file_name) {
        return file_name.to_string();
    }
    let p = Path::new(file_name);
    let stem = p.file_stem().and_then(|s| s.to_str()).unwrap_or(file_name);
    let ext = p.extension().and_then(|s| s.to_str());
    (2..)
        .map(|n| match ext {
            Some(e) => format!("{stem} ({n}).{e}"),
            None => format!("{stem} ({n})"),
        })
        .find(|c| !exists(c))
        .expect("endlose Folge")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn folder_names_reject_paths_and_dots() {
        assert!(validate_folder("A07_Baeckerei-Korn").is_ok());
        for bad in ["", "..", "a/b", "a\\b", ".versteckt", "a..b", "/abs"] {
            assert_eq!(
                validate_folder(bad).unwrap_err().code,
                "invalid_path",
                "{bad}"
            );
        }
    }

    #[test]
    fn rel_paths_reject_absolute_and_parent() {
        assert!(validate_rel("Recherche/notiz.txt").is_ok());
        for bad in ["/etc/passwd", "../x", "a/../../x", "a/..", ""] {
            assert_eq!(validate_rel(bad).unwrap_err().code, "invalid_path", "{bad}");
        }
    }

    #[test]
    fn ids_are_simple() {
        assert!(validate_id("3f2a-b_1").is_ok());
        assert!(validate_id("../x").is_err());
        assert!(validate_id("a/b").is_err());
        assert!(validate_id("").is_err());
    }

    #[test]
    fn project_dir_must_be_under_root() {
        let root = Path::new("/home/u/Movies/Medienwerkstatt");
        assert!(validate_project_dir(root, "/home/u/Movies/Medienwerkstatt/A01_X").is_ok());
        assert!(validate_project_dir(root, "/home/u/Movies/Medienwerkstatt/../x").is_err());
        assert!(validate_project_dir(root, "/etc").is_err());
        assert!(validate_project_dir(root, "relativ").is_err());
        assert!(validate_project_dir(root, "/home/u/Movies/MedienwerkstattX/a").is_err());
    }

    fn args(v: &[&str]) -> Vec<String> {
        v.iter().map(|s| s.to_string()).collect()
    }
    fn roots() -> Vec<PathBuf> {
        vec![
            PathBuf::from("/Users/x/Movies/Medienwerkstatt"),
            PathBuf::from("/Users/x/Library/Caches/Medienwerkstatt"),
        ]
    }
    const OUT: &str = "/Users/x/Movies/Medienwerkstatt/A01_X/Export/out.mp4";

    fn code(a: &[&str]) -> &'static str {
        validate_ffmpeg_args(&roots(), &args(a)).unwrap_err().code
    }

    #[test]
    fn ffmpeg_args_allow_realistic_export_and_lavfi() {
        let a = args(&[
            "-y", "-i", "/Users/x/Movies/Medienwerkstatt/A01_X/Medien/a.mov",
            "-f", "lavfi", "-i", "color=black:s=1920x1080:r=25:d=10",
            "-f", "lavfi", "-i", "anullsrc=r=48000:cl=stereo",
            "-filter_complex",
            "[0:v]scale=1920:1080,lut3d=file=/Users/x/Movies/Medienwerkstatt/A01_X/Cache/x.cube[a];[1:v]null[b];[a][b]xfade=transition=fade:duration=1:offset=4[c];[c]overlay=enable='between(t,1,2)'[v];[0:a]afade=t=in:st=0:d=0.5[a1];[a1][2:a]amix=inputs=2[m];[v][m]concat=n=1:v=1:a=1[ov][oa]",
            "-map", "[ov]", "-map", "[oa]", "-c:v", "h264_videotoolbox", "-c:v", "libx264",
            "-r", "25", "-s", "1920x1080", "-shortest", OUT,
        ]);
        assert!(validate_ffmpeg_args(&roots(), &a).is_ok());
        let cache_out = args(&["-i", "x", "/Users/x/Library/Caches/Medienwerkstatt/t.mp4"]);
        assert!(validate_ffmpeg_args(&roots(), &cache_out).is_ok());
    }

    #[test]
    fn ffmpeg_args_reject_outside_or_missing_outputs() {
        for out in [
            "/Users/x/anything.mp4",
            "relativ.mp4",
            "/Users/x/Movies/Medienwerkstatt/../x.mp4",
            "-",
        ] {
            assert_eq!(code(&["-i", "a", out]), "invalid_path", "{out}");
        }
        assert_eq!(code(&["-i", "a"]), "invalid_path");
        assert_eq!(code(&[]), "invalid_path");
        // Jede Ausgabe zählt, nicht nur die letzte.
        assert_eq!(code(&["-i", "a", "/tmp/evil.mp4", OUT]), "invalid_path");
    }

    #[test]
    fn ffmpeg_args_reject_network_and_wrapper_inputs() {
        for bad in [
            "http://x",
            "https://x/y",
            "rtmp://x",
            "RTSP://x",
            "tcp:x",
            "udp:1.2.3.4:5",
            "ftp://h",
            "srt://h",
            "tls:h",
            "gopher://h",
            "concat:http://x/a|http://x/b",
            "concat:a|b",
            "subfile,,start,0:::http://x",
            "crypto:http://x",
            "crypto:file",
            "data:text/plain,x",
            "movie=http://x",
            "movie=/etc/x",
            "[0:v]x,amovie=/etc/x",
            "a=b:udp:x",
        ] {
            assert_eq!(code(&["-i", bad, OUT]), "invalid_args", "{bad}");
        }
        assert_eq!(
            code(&["-f", "lavfi", "-i", "movie=http://x", OUT]),
            "invalid_args"
        );
        assert_eq!(
            code(&["-filter_complex", "amovie=/etc/x", OUT]),
            "invalid_args"
        );
    }

    #[test]
    fn ffmpeg_args_reject_side_effect_options_and_formats() {
        assert_eq!(
            code(&["-i", "a", "-progress", "/tmp/x", OUT]),
            "invalid_args"
        );
        for o in [
            "-report",
            "-passlogfile",
            "-vstats_file",
            "-sdp_file",
            "-dump_attachment",
        ] {
            assert_eq!(code(&["-i", "a", o, "x", OUT]), "invalid_args", "{o}");
        }
        for f in [
            "tee",
            "segment",
            "stream_segment",
            "ssegment",
            "hls",
            "dash",
            "SEGMENT",
        ] {
            assert_eq!(code(&["-i", "a", "-f", f, OUT]), "invalid_args", "{f}");
        }
        assert!(validate_ffmpeg_args(&roots(), &args(&["-i", "a", "-f", "mp4", OUT])).is_ok());
        // image2 ist nur als Eingabe erlaubt (Motion-Render), nie als Ausgabeformat.
        assert_eq!(code(&["-i", "a", "-f", "image2", OUT]), "invalid_args");
        assert_eq!(code(&["-f", "image2"]), "invalid_args");
    }

    const FRAMES: &str = "/Users/x/Movies/Medienwerkstatt/A01_X/Render/frames/f%06d.png";

    #[test]
    fn ffmpeg_args_allow_image_sequence_renders() {
        let h264 = args(&[
            "-y",
            "-framerate",
            "25",
            "-f",
            "image2",
            "-i",
            FRAMES,
            "-frames:v",
            "125",
            "-vf",
            "scale=trunc(iw/2)*2:trunc(ih/2)*2",
            "-c:v",
            "libx264",
            "-pix_fmt",
            "yuv420p",
            "-crf",
            "18",
            "-movflags",
            "+faststart",
            OUT,
        ]);
        assert!(validate_ffmpeg_args(&roots(), &h264).is_ok());
        let mov = "/Users/x/Movies/Medienwerkstatt/A01_X/Render/out.mov";
        let prores = args(&[
            "-y",
            "-framerate",
            "30",
            "-f",
            "image2",
            "-i",
            FRAMES,
            "-c:v",
            "prores_ks",
            "-profile:v",
            "4444",
            "-pix_fmt",
            "yuva444p10le",
            mov,
        ]);
        assert!(validate_ffmpeg_args(&roots(), &prores).is_ok());
    }

    #[test]
    fn ffmpeg_args_restrict_image_sequence_inputs() {
        for bad in [
            "/etc/frames/f%06d.png",
            "/Users/x/Movies/Medienwerkstatt/../x/f%06d.png",
            "relativ/f%06d.png",
            "/Users/x/Movies/Medienwerkstatt/A01_X/f.png",
            "/Users/x/Movies/Medienwerkstatt/A01_X/f%d.png",
            "/Users/x/Movies/Medienwerkstatt/A01_X/f%06d%06d.png",
            "/Users/x/Movies/Medienwerkstatt/A01_X/f%06d.jpg",
            "/Users/x/Movies/Medienwerkstatt/A%01_X/f%06d.png",
            "/Users/x/Movies/Medienwerkstatt/A01_X/%s%06d.png",
        ] {
            assert_eq!(
                code(&["-f", "image2", "-i", bad, OUT]),
                "invalid_args",
                "{bad}"
            );
        }
        // Ohne `-f image2` bleibt jede andere Eingabe wie bisher; Netzwerk bleibt verboten.
        assert_eq!(
            code(&["-f", "image2", "-i", "http://x/f%06d.png", OUT]),
            "invalid_args"
        );
    }

    #[test]
    fn ffmpeg_args_use_an_option_allowlist() {
        let o = "/Users/x/Movies/Medienwerkstatt/A01_X/Export/out.mp4";
        assert_eq!(
            code(&["-i", "a", "-re", "/tmp/evil.mp4", o]),
            "invalid_args"
        );
        for bad in [
            "-stats",
            "-vstats",
            "--progress",
            "-protocol_whitelist",
            "-foo",
            "-re",
        ] {
            let a: &[&str] = &["-i", "a", bad, "x", o];
            assert_eq!(code(a), "invalid_args", "{bad}");
        }
        assert_eq!(code(&["--progress", "x", o]), "invalid_args");
        assert_eq!(
            code(&["-protocol_whitelist", "http", "-i", "a", o]),
            "invalid_args"
        );
        let ok = args(&[
            "-i",
            "a",
            "-c:v",
            "h264_videotoolbox",
            "-allow_sw",
            "1",
            "-b:v",
            "10M",
            "-tag:v",
            "hvc1",
            "-metadata:s:v:0",
            "rotate=0",
            "-disposition:a:0",
            "default",
            "-frames:v",
            "1",
            "-q:v",
            "3",
            "-an",
            "-vn",
            "-sn",
            "-dn",
            "-n",
            "-hide_banner",
            "-nostdin",
            "-nostats",
            o,
        ]);
        assert!(validate_ffmpeg_args(&roots(), &ok).is_ok());
    }

    #[test]
    fn filter_names_respect_labels_quotes_and_escapes() {
        assert_eq!(
            filter_names(
                "[0:v]scale=1920:1080,pad=1920:1080[a];[a][1:v]overlay@ov=x='if(lt(t,1),0,5)'[v]"
            )
            .unwrap(),
            ["scale", "pad", "overlay"]
        );
        // `;` und `,` in '…' gehören zum Ausdruck, `\,` und `\;` zum Pfad.
        assert_eq!(
            filter_names(
                r"geq=lum='p(X,Y)*if(eq(X,0),st(0,1),ld(0));zmq':a='x',lut3d=file=/a\,b\;c.cube"
            )
            .unwrap(),
            ["geq", "lut3d"]
        );
        assert_eq!(filter_names("color=black:s=8x8").unwrap(), ["color"]);
        for bad in ["scale='offen", "a,,b", "[x]", "Scale=1", "sca le", "[x", ""] {
            assert!(filter_names(bad).is_none(), "{bad}");
        }
    }

    #[test]
    fn ffmpeg_args_allow_only_listed_filters() {
        for f in [
            "sendcmd",
            "zmq",
            "frei0r",
            "ladspa",
            "lv2",
            "drawtext",
            "subtitles",
            "signature",
            "Scale",
        ] {
            assert_eq!(
                code(&[
                    "-i",
                    "a",
                    "-filter_complex",
                    &format!("[0:v]scale=2:2,{f}=x[v]"),
                    OUT
                ]),
                "invalid_args",
                "{f}"
            );
            assert_eq!(code(&["-i", "a", "-vf", f, OUT]), "invalid_args", "{f}");
            assert_eq!(code(&["-i", "a", "-af", f, OUT]), "invalid_args", "{f}");
            assert_eq!(
                code(&["-i", "a", "-filter:v", f, OUT]),
                "invalid_args",
                "{f}"
            );
            assert_eq!(code(&["-f", "lavfi", "-i", f, OUT]), "invalid_args", "{f}");
        }
        // Ein `-i` ohne `-f lavfi` ist eine Datei, kein Filtergraph.
        assert!(validate_ffmpeg_args(&roots(), &args(&["-i", "sendcmd.mov", OUT])).is_ok());
        // Nach einer lavfi-Eingabe gilt das nächste `-i` wieder als Datei.
        let mixed = args(&[
            "-f",
            "lavfi",
            "-i",
            "anullsrc=r=48000:cl=stereo",
            "-i",
            "zmq.mov",
            OUT,
        ]);
        assert!(validate_ffmpeg_args(&roots(), &mixed).is_ok());
        assert_eq!(
            code(&["-i", "a", "-filter_complex", "geq=lum='offen", OUT]),
            "invalid_args"
        );
    }

    const TON_DIR: &str = "/Users/x/Movies/Medienwerkstatt/A01_X/Bearbeitung";

    #[test]
    fn ffmpeg_args_allow_ton_effects() {
        // Effektketten des Ton-Programms (wie `effectFilter` sie baut), je als `-af` auf einer WAV im Projekt.
        let out = format!("{TON_DIR}/schritt-2.wav");
        for chain in [
            "highpass=f=80,lowpass=f=12000,equalizer=f=1000:t=q:w=1:g=3",
            "acompressor=threshold=0.125:ratio=3:attack=20:release=250:makeup=1.413",
            "afftdn=nr=14:nf=-50",
            "deesser=i=0.5:m=0.5:f=0.5:s=o",
            "aecho=0.8:0.9:500|900|1400:0.45|0.35|0.25",
            "loudnorm=I=-14:TP=-1:LRA=11:measured_I=-20.5:measured_TP=-3:measured_LRA=7:measured_thresh=-30.5:offset=0:linear=true",
            "anull",
        ] {
            let a = args(&[
                "-y", "-ss", "1.5", "-t", "5", "-i", &format!("{TON_DIR}/schritt-1.wav"), "-vn", "-af", chain, "-ar", "48000",
                "-c:a", "pcm_f32le", &out,
            ]);
            assert!(validate_ffmpeg_args(&roots(), &a).is_ok(), "{chain}");
        }
        // Video-Eingabe: Ton ziehen und als AAC/M4A oder 24-Bit-WAV ausgeben.
        let m4a = args(&[
            "-y",
            "-i",
            &out,
            "-vn",
            "-c:a",
            "aac",
            "-b:a",
            "256k",
            "-movflags",
            "+faststart",
            "/Users/x/Movies/Medienwerkstatt/A01_X/Export/a.m4a",
        ]);
        assert!(validate_ffmpeg_args(&roots(), &m4a).is_ok());
        let ex = args(&[
            "-y",
            "-i",
            "/Users/x/v.mov",
            "-vn",
            "-map",
            "0:a:0",
            "-c:a",
            "pcm_f32le",
            &out,
        ]);
        assert!(validate_ffmpeg_args(&roots(), &ex).is_ok());
    }

    #[test]
    fn ffmpeg_args_keep_dangerous_audio_filters_out() {
        // Filter, die Dateien lesen oder Programme laden, bleiben auch in Audioketten gesperrt; die Ausgabe bleibt unter den Wurzeln.
        for f in [
            "afir=dry=1",
            "amovie=/etc/passwd",
            "ladspa=file=x",
            "lv2=p=x",
            "afreqshift=shift=1",
            "asendcmd=c=x",
        ] {
            let chain = format!("loudnorm=I=-14,{f}");
            assert_eq!(
                code(&["-i", "a", "-af", &chain, OUT]),
                "invalid_args",
                "{f}"
            );
        }
        assert_eq!(
            code(&["-i", "a", "-af", "loudnorm=I=-14", "/etc/x.wav"]),
            "invalid_path"
        );
        // Enthält ein Filter ein ';' vor einem gesperrten Namen, greift die Prüfung ebenfalls.
        assert_eq!(
            code(&["-i", "a", "-af", "aecho=0.8:0.9:60:0.4;amovie=x", OUT]),
            "invalid_args"
        );
    }

    #[test]
    fn ffmpeg_args_allow_keyframe_export() {
        // Aufbau wie `buildExport` für einen Clip mit Keyframes (Hald-CLUT, Deckkraft, Skalierung, Drehung, Position, Lautstärke).
        let graph = concat!(
            "[1:v]fps=25,setpts=PTS-STARTPTS+0,lut3d=file=/Users/x/Movies/Medienwerkstatt/A01_X/Cache/lut a.cube,format=rgb24[c1];",
            "haldclutsrc=level=6:rate=25,trim=start=0:end=2.04,format=gbrp,",
            "geq=r='if(eq(X,0),st(1,pow(2,if(lt((floor(T*25+0.5)),25),(floor(T*25+0.5))/25,1)))+st(2,1)+st(3,1),0);",
            "st(4,(r(X,Y)/255*ld(1)-0.5)*ld(2)+0.5);clip(255*ld(4)+0.5,0,255)':g='g(X,Y)':b='b(X,Y)'[h1];",
            "[c1][h1]haldclut=interp=tetrahedral,scale=1920:1080:force_original_aspect_ratio=decrease,setsar=1,format=yuva420p,",
            "fade=t=in:st=0:d=0.2:alpha=1,split[a1][b1];",
            "[b1]alphaextract,geq=lum='p(X,Y)*if(eq(X,0),st(0,clip(1-T/2,0,1)),ld(0))+0.5'[m1];",
            "[a1][m1]alphamerge,lutyuv=a=val*0.5+0.5,scale=w='max(2,floor(iw*(1+0.5*T)/2+0.5)*2)':h='max(2,floor(ih*1.5/2+0.5)*2)':eval=frame,",
            "rotate=a='if(lt((floor(t*25+0.5)),25),0.1*t,0.17)':ow=2206:oh=2206:c=none[p1];",
            "[0:v][p1]overlay=x='(W-w)/2+if(lt(t,1),0,30)':y='(H-h)/2+0':eval=frame:eof_action=pass[o1];[o1]null[vout];",
            "[2:a]asetpts=PTS-STARTPTS,aresample=48000,aformat=channel_layouts=stereo,",
            "volume='pow(10,(-3+if(lt((t*25),25),(t*25)/25*(-20),(-20)))/20)':eval=frame[a0];",
            "[a0]amix=inputs=1:normalize=0:duration=longest[mix];[mix]apad,atrim=start=0:end=2,asetpts=PTS-STARTPTS[aout]"
        );
        let a = args(&[
            "-f",
            "lavfi",
            "-i",
            "color=black:s=1920x1080:r=25:d=2",
            "-ss",
            "0",
            "-t",
            "2",
            "-i",
            "/Users/x/Movies/Medienwerkstatt/A01_X/Medien/a.mov",
            "-ss",
            "0",
            "-t",
            "2",
            "-i",
            "/Users/x/Movies/Medienwerkstatt/A01_X/Medien/a.mov",
            "-filter_complex",
            graph,
            "-map",
            "[vout]",
            "-map",
            "[aout]",
            "-r",
            "25",
            "-s",
            "1920x1080",
            "-c:v",
            "libx264",
            "-b:v",
            "16M",
            "-pix_fmt",
            "yuv420p",
            "-preset",
            "medium",
            OUT,
        ]);
        validate_ffmpeg_args(&roots(), &a).unwrap();
    }

    #[test]
    fn lut3d_files_follow_ffmpeg_escaping() {
        assert_eq!(
            lut3d_files("[0:v]lut3d=file=/a/b.cube,scale=2:2[v]"),
            ["/a/b.cube"]
        );
        // erste Angabe ohne Namen, danach Optionen
        assert_eq!(
            lut3d_files("lut3d=/a/b.cube:interp=tetrahedral"),
            ["/a/b.cube"]
        );
        // zweistufig maskiert wie `escapeFilterPath` (TypeScript): `:` → `\\:`, `,` → `\,`
        assert_eq!(
            lut3d_files(r"[x]lut3d=file=/a b/c\\:d\,e.cube,null[y];[y]lut3d=file=/z.cube[o]"),
            ["/a b/c:d,e.cube", "/z.cube"]
        );
        assert!(lut3d_files("scale=2:2,fade=t=in").is_empty());
    }

    #[test]
    fn lut3d_paths_must_be_cube_files_under_the_roots() {
        let ok = "[0:v]lut3d=file=/Users/x/Movies/Medienwerkstatt/A01_X/LUTs/Warm.cube[v]";
        let a = |g: &str| args(&["-i", "a", "-filter_complex", g, "-map", "[v]", OUT]);
        assert!(validate_ffmpeg_args(&roots(), &a(ok)).is_ok());
        for bad in [
            "[0:v]lut3d=file=/etc/passwd.cube[v]",
            "[0:v]lut3d=file=/Users/x/Movies/Medienwerkstatt/A01_X/Medien/a.mov[v]",
            "[0:v]lut3d=file=../LUTs/a.cube[v]",
            "[0:v]lut3d=file=/Users/x/Movies/Medienwerkstatt/../x/a.cube[v]",
            "[0:v]lut3d=/tmp/a.cube[v]",
        ] {
            assert_eq!(code_args(&a(bad)), "invalid_path", "{bad}");
        }
    }

    fn code_args(a: &[String]) -> &'static str {
        validate_ffmpeg_args(&roots(), a).unwrap_err().code
    }

    #[test]
    fn library_and_project_lut_paths_are_narrow() {
        for ok in ["index.json", "Sounds/Whoosh.wav", "LUTs/Mein Look (2).cube"] {
            assert!(validate_library_rel(ok).is_ok(), "{ok}");
        }
        for bad in [
            "",
            "../x",
            "/abs",
            "Sounds",
            "Sounds/a/b.wav",
            "Other/a.wav",
            "Sounds/.hidden",
            "Sounds/a:b.wav",
            "Sounds/a\\b.wav",
            "index.json/x",
            "Sounds/..",
        ] {
            assert!(validate_library_rel(bad).is_err(), "{bad}");
        }
        assert!(validate_project_lut_rel("LUTs/Warm.cube").is_ok());
        assert!(validate_project_lut_rel("LUTs/WARM.CUBE").is_ok());
        for bad in [
            "LUTs/a.txt",
            "Medien/a.cube",
            "LUTs/../a.cube",
            "LUTs/x/a.cube",
            "a.cube",
            "/LUTs/a.cube",
            "LUTs/.a.cube",
        ] {
            assert!(validate_project_lut_rel(bad).is_err(), "{bad}");
        }
        assert!(validate_folder(LIBRARY_DIR).is_err());
        assert_eq!(PROJECT_SUBDIRS.len(), 6);
    }

    #[test]
    fn whitelist_is_inserted_before_every_input() {
        let a = with_protocol_whitelist(&args(&["-i", "a", "-f", "lavfi", "-i", "b", OUT]));
        assert_eq!(
            a,
            args(&[
                "-protocol_whitelist",
                "file,pipe",
                "-i",
                "a",
                "-f",
                "lavfi",
                "-protocol_whitelist",
                "file,pipe",
                "-i",
                "b",
                OUT
            ])
        );
    }

    #[test]
    fn unique_names_count_up() {
        let taken = ["a.mov", "a (2).mov"];
        assert_eq!(unique_name(|n| taken.contains(&n), "a.mov"), "a (3).mov");
        assert_eq!(unique_name(|n| taken.contains(&n), "b.mov"), "b.mov");
        assert_eq!(unique_name(|n| n == "x", "x"), "x (2)");
    }
}
