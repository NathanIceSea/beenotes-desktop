import type { NoteView, SortMode } from "../types";

export const ALL_NOTES_ID = "__all__";

export function selectVisibleNotes(
  notes: NoteView[],
  folderId: string,
  query: string,
  sortMode: SortMode,
): NoteView[] {
  const normalizedQuery = query.trim().toLocaleLowerCase();
  const filtered = notes.filter((note) => {
    if (folderId !== ALL_NOTES_ID && note.folderId !== folderId) {
      return false;
    }
    if (!normalizedQuery) {
      return true;
    }
    return `${note.title}\n${note.displayContent}`
      .toLocaleLowerCase()
      .includes(normalizedQuery);
  });

  return [...filtered].sort((left, right) => compareNotes(left, right, sortMode));
}

export function summarizeNote(note: NoteView, maxLength = 110): string {
  if (note.missingBody) {
    return "正文文件缺失";
  }
  const summary = note.displayContent.replace(/\s+/g, " ").trim();
  if (!summary) {
    return "空白笔记";
  }
  return summary.length > maxLength ? `${summary.slice(0, maxLength)}...` : summary;
}

export function folderNoteCount(notes: NoteView[], folderId: string): number {
  if (folderId === ALL_NOTES_ID) {
    return notes.length;
  }
  return notes.filter((note) => note.folderId === folderId).length;
}

export function formatTimestamp(timestamp: number | null): string {
  if (!timestamp) {
    return "时间未知";
  }
  return new Intl.DateTimeFormat("zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(timestamp));
}

function compareNotes(left: NoteView, right: NoteView, sortMode: SortMode): number {
  const pinnedDifference = Number(right.pinedTime > 0) - Number(left.pinedTime > 0);
  if (pinnedDifference !== 0) {
    return pinnedDifference;
  }
  if (left.pinedTime !== right.pinedTime) {
    return right.pinedTime - left.pinedTime;
  }

  if (sortMode === "updated") {
    return (right.updatedAt ?? 0) - (left.updatedAt ?? 0);
  }
  if (sortMode === "title") {
    return left.title.localeCompare(right.title, "zh-CN");
  }
  if (left.positionInFolder !== right.positionInFolder) {
    return left.positionInFolder - right.positionInFolder;
  }
  return left.metadataOrder - right.metadataOrder;
}
