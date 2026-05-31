use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{
    collections::HashSet,
    fs,
    path::{Component, Path},
};

const UNCATEGORIZED_FOLDER_ID: &str = "__uncategorized__";
const ORPHANED_FOLDER_ID: &str = "__orphaned__";

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DatasetSnapshot {
    pub root_path: String,
    pub source_updated_at: Option<i64>,
    pub folders: Vec<FolderView>,
    pub notes: Vec<NoteView>,
    pub warnings: Vec<DatasetWarning>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FolderView {
    pub object_id: String,
    pub name: String,
    pub position: i64,
    pub created_at: Option<i64>,
    pub updated_at: Option<i64>,
    pub metadata_order: usize,
    pub synthetic: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NoteView {
    pub object_id: String,
    pub title: String,
    pub folder_id: String,
    pub raw_content: String,
    pub display_content: String,
    pub created_at: Option<i64>,
    pub updated_at: Option<i64>,
    pub done: bool,
    pub favorite: bool,
    pub has_image: bool,
    pub images: String,
    pub locked: bool,
    pub markdown: bool,
    pub pined_time: i64,
    pub position_in_folder: i64,
    pub metadata_order: usize,
    pub missing_body: bool,
    pub orphaned: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DatasetWarning {
    pub kind: String,
    pub message: String,
    pub note_id: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct MetaFile {
    #[serde(default)]
    folders: Vec<FolderMetadata>,
    #[serde(default)]
    notes: Vec<NoteMetadata>,
    #[serde(default)]
    update_at: Option<i64>,
    #[allow(dead_code)]
    #[serde(default)]
    res: Vec<Value>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct FolderMetadata {
    object_id: String,
    name: String,
    #[serde(default)]
    position: i64,
    #[serde(default)]
    created_at: Option<i64>,
    #[serde(default)]
    updated_at: Option<i64>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct NoteMetadata {
    object_id: String,
    title: String,
    #[serde(default)]
    folder_id: String,
    #[serde(default)]
    created_at: Option<i64>,
    #[serde(default)]
    updated_at: Option<i64>,
    #[serde(default)]
    done: bool,
    #[serde(default)]
    favorite: bool,
    #[serde(default)]
    has_image: bool,
    #[serde(default)]
    images: String,
    #[serde(default, rename = "lock")]
    locked: bool,
    #[serde(default)]
    markdown: bool,
    #[serde(default)]
    pined_time: i64,
    #[serde(default)]
    position_in_folder: i64,
}

pub fn load_dataset(root: &Path) -> Result<DatasetSnapshot, String> {
    let root = root
        .canonicalize()
        .map_err(|error| format!("无法访问数据目录 {}: {error}", root.display()))?;
    if !root.is_dir() {
        return Err(format!("数据目录不是文件夹: {}", root.display()));
    }

    let notes_dir = root.join("notes");
    if !notes_dir.is_dir() {
        return Err(format!("数据目录缺少 notes 文件夹: {}", notes_dir.display()));
    }

    let meta_path = root.join("meta.json");
    let meta_source = fs::read_to_string(&meta_path)
        .map_err(|error| format!("无法读取 {}: {error}", meta_path.display()))?;
    let meta: MetaFile = serde_json::from_str(&meta_source)
        .map_err(|error| format!("无法解析 {}: {error}", meta_path.display()))?;

    let mut warnings = Vec::new();
    let mut folders = meta
        .folders
        .into_iter()
        .enumerate()
        .map(|(metadata_order, folder)| FolderView {
            object_id: folder.object_id,
            name: folder.name,
            position: folder.position,
            created_at: folder.created_at,
            updated_at: folder.updated_at,
            metadata_order,
            synthetic: false,
        })
        .collect::<Vec<_>>();
    let folder_ids = folders
        .iter()
        .map(|folder| folder.object_id.clone())
        .collect::<HashSet<_>>();
    let mut notes = Vec::new();
    let mut note_ids = HashSet::new();
    let metadata_note_count = meta.notes.len();

    for (metadata_order, note) in meta.notes.into_iter().enumerate() {
        if !is_safe_file_stem(&note.object_id) {
            return Err(format!("笔记 ID 不能用于安全路径拼接: {}", note.object_id));
        }

        let object_id = note.object_id.clone();
        note_ids.insert(object_id.clone());
        let body_path = notes_dir.join(format!("{object_id}.txt"));
        let (raw_content, missing_body) = match fs::read_to_string(&body_path) {
            Ok(content) => (content, false),
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
                warnings.push(DatasetWarning {
                    kind: "missingBody".into(),
                    message: format!("笔记正文缺失: {}", body_path.display()),
                    note_id: Some(object_id.clone()),
                });
                (String::new(), true)
            }
            Err(error) => {
                warnings.push(DatasetWarning {
                    kind: "unreadableBody".into(),
                    message: format!("无法读取笔记正文 {}: {error}", body_path.display()),
                    note_id: Some(object_id.clone()),
                });
                (String::new(), true)
            }
        };
        let folder_id = normalize_folder_id(&note.folder_id, &folder_ids, &mut warnings, &object_id);

        notes.push(NoteView {
            display_content: strip_repeated_title(&raw_content, &note.title).to_string(),
            object_id,
            title: note.title,
            folder_id,
            raw_content,
            created_at: note.created_at,
            updated_at: note.updated_at,
            done: note.done,
            favorite: note.favorite,
            has_image: note.has_image,
            images: note.images,
            locked: note.locked,
            markdown: note.markdown,
            pined_time: note.pined_time,
            position_in_folder: note.position_in_folder,
            metadata_order,
            missing_body,
            orphaned: false,
        });
    }

    let mut orphan_count = 0;
    let entries = fs::read_dir(&notes_dir)
        .map_err(|error| format!("无法读取 {}: {error}", notes_dir.display()))?;
    for entry in entries {
        let entry = entry.map_err(|error| format!("无法读取 notes 目录项: {error}"))?;
        let path = entry.path();
        if !path.is_file()
            || path
                .extension()
                .and_then(|extension| extension.to_str())
                .is_none_or(|extension| !extension.eq_ignore_ascii_case("txt"))
        {
            continue;
        }

        let Some(stem) = path.file_stem().and_then(|stem| stem.to_str()) else {
            continue;
        };
        if note_ids.contains(stem) {
            continue;
        }

        let raw_content = match fs::read_to_string(&path) {
            Ok(content) => content,
            Err(error) => {
                warnings.push(DatasetWarning {
                    kind: "unreadableOrphan".into(),
                    message: format!("无法读取孤立正文 {}: {error}", path.display()),
                    note_id: Some(stem.to_string()),
                });
                String::new()
            }
        };
        let title = first_non_empty_line(&raw_content).unwrap_or(stem).to_string();
        warnings.push(DatasetWarning {
            kind: "orphanBody".into(),
            message: format!("正文文件未出现在 meta.json 中: {}", path.display()),
            note_id: Some(stem.to_string()),
        });
        notes.push(NoteView {
            object_id: stem.to_string(),
            title: title.clone(),
            folder_id: ORPHANED_FOLDER_ID.into(),
            display_content: strip_repeated_title(&raw_content, &title).to_string(),
            raw_content,
            created_at: None,
            updated_at: None,
            done: false,
            favorite: false,
            has_image: false,
            images: String::new(),
            locked: false,
            markdown: false,
            pined_time: 0,
            position_in_folder: 0,
            metadata_order: metadata_note_count + orphan_count,
            missing_body: false,
            orphaned: true,
        });
        orphan_count += 1;
    }

    if notes.iter().any(|note| note.folder_id == UNCATEGORIZED_FOLDER_ID) {
        folders.push(synthetic_folder(UNCATEGORIZED_FOLDER_ID, "未分类", folders.len()));
    }
    if orphan_count > 0 {
        folders.push(synthetic_folder(ORPHANED_FOLDER_ID, "未编入目录", folders.len()));
    }
    folders.sort_by_key(|folder| (folder.position, folder.metadata_order));

    Ok(DatasetSnapshot {
        root_path: root.to_string_lossy().into_owned(),
        source_updated_at: meta.update_at,
        folders,
        notes,
        warnings,
    })
}

fn normalize_folder_id(
    folder_id: &str,
    folder_ids: &HashSet<String>,
    warnings: &mut Vec<DatasetWarning>,
    note_id: &str,
) -> String {
    if folder_ids.contains(folder_id) {
        return folder_id.to_string();
    }

    warnings.push(DatasetWarning {
        kind: "unknownFolder".into(),
        message: format!("笔记 {note_id} 引用了不存在的文件夹: {folder_id}"),
        note_id: Some(note_id.to_string()),
    });
    UNCATEGORIZED_FOLDER_ID.into()
}

fn synthetic_folder(object_id: &str, name: &str, metadata_order: usize) -> FolderView {
    FolderView {
        object_id: object_id.into(),
        name: name.into(),
        position: i64::MAX,
        created_at: None,
        updated_at: None,
        metadata_order,
        synthetic: true,
    }
}

fn first_non_empty_line(content: &str) -> Option<&str> {
    content.lines().find(|line| !line.trim().is_empty())
}

fn strip_repeated_title<'a>(content: &'a str, title: &str) -> &'a str {
    let Some(rest) = content.strip_prefix(title) else {
        return content;
    };

    rest.strip_prefix("\r\n")
        .or_else(|| rest.strip_prefix('\n'))
        .unwrap_or(content)
}

fn is_safe_file_stem(value: &str) -> bool {
    if value.is_empty() {
        return false;
    }
    let mut components = Path::new(value).components();
    matches!(components.next(), Some(Component::Normal(_))) && components.next().is_none()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    fn fixture(name: &str) -> PathBuf {
        PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("tests")
            .join("fixtures")
            .join(name)
    }

    #[test]
    fn strips_title_only_when_it_is_the_first_complete_line() {
        assert_eq!(strip_repeated_title("标题\n正文", "标题"), "正文");
        assert_eq!(strip_repeated_title("标题\r\n正文", "标题"), "正文");
        assert_eq!(strip_repeated_title("标题正文", "标题"), "标题正文");
        assert_eq!(strip_repeated_title("正文\n标题", "标题"), "正文\n标题");
    }

    #[test]
    fn loads_valid_dataset_and_recovers_partial_data() {
        let snapshot = load_dataset(&fixture("valid")).expect("fixture should load");

        assert_eq!(snapshot.notes.len(), 4);
        assert!(snapshot
            .notes
            .iter()
            .any(|note| note.object_id == "known" && note.display_content.trim_end() == "正文"));
        assert!(snapshot
            .notes
            .iter()
            .any(|note| note.object_id == "missing" && note.missing_body));
        assert!(snapshot
            .notes
            .iter()
            .any(|note| note.object_id == "orphan" && note.orphaned));
        assert!(snapshot
            .folders
            .iter()
            .any(|folder| folder.object_id == UNCATEGORIZED_FOLDER_ID));
        assert!(snapshot
            .folders
            .iter()
            .any(|folder| folder.object_id == ORPHANED_FOLDER_ID));
    }

    #[test]
    fn rejects_invalid_json() {
        let error = load_dataset(&fixture("invalid-json")).expect_err("fixture should fail");
        assert!(error.contains("无法解析"));
    }

    #[test]
    fn rejects_note_ids_that_escape_the_notes_directory() {
        let error = load_dataset(&fixture("invalid-id")).expect_err("fixture should fail");
        assert!(error.contains("安全路径拼接"));
    }

    #[test]
    fn loads_external_dataset_when_configured() {
        let Ok(path) = std::env::var("BEE_NOTES_TEST_DATASET") else {
            return;
        };

        let snapshot = load_dataset(Path::new(&path)).expect("external dataset should load");
        assert!(!snapshot.folders.is_empty());
        assert!(!snapshot.notes.is_empty());
    }
}
