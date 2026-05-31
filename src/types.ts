export interface DatasetSnapshot {
  rootPath: string;
  sourceUpdatedAt: number | null;
  folders: FolderView[];
  notes: NoteView[];
  warnings: DatasetWarning[];
}

export interface FolderView {
  objectId: string;
  name: string;
  position: number;
  createdAt: number | null;
  updatedAt: number | null;
  metadataOrder: number;
  synthetic: boolean;
}

export interface NoteView {
  objectId: string;
  title: string;
  folderId: string;
  rawContent: string;
  displayContent: string;
  createdAt: number | null;
  updatedAt: number | null;
  done: boolean;
  favorite: boolean;
  hasImage: boolean;
  images: string;
  locked: boolean;
  markdown: boolean;
  pinedTime: number;
  positionInFolder: number;
  metadataOrder: number;
  missingBody: boolean;
  orphaned: boolean;
}

export interface DatasetWarning {
  kind: string;
  message: string;
  noteId: string | null;
}

export type SortMode = "source" | "updated" | "title";
export type ThemeMode = "system" | "light" | "dark";
