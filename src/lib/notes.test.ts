import { describe, expect, it } from "vitest";
import { ALL_NOTES_ID, folderNoteCount, selectVisibleNotes, summarizeNote } from "./notes";
import type { NoteView } from "../types";

const baseNote: NoteView = {
  objectId: "base",
  title: "基础",
  folderId: "folder-a",
  rawContent: "基础\n正文",
  displayContent: "正文",
  createdAt: 1,
  updatedAt: 1,
  done: false,
  favorite: false,
  hasImage: false,
  images: "",
  locked: false,
  markdown: false,
  pinedTime: 0,
  positionInFolder: 0,
  metadataOrder: 0,
  missingBody: false,
  orphaned: false,
};

function note(overrides: Partial<NoteView>): NoteView {
  return { ...baseNote, ...overrides };
}

describe("selectVisibleNotes", () => {
  it("filters title and body within the selected folder", () => {
    const notes = [
      note({ objectId: "body", displayContent: "带有月光的正文" }),
      note({ objectId: "title", title: "月光", displayContent: "空" }),
      note({ objectId: "other", folderId: "folder-b", title: "月光" }),
    ];

    expect(selectVisibleNotes(notes, "folder-a", "月光", "source").map((item) => item.objectId))
      .toEqual(["body", "title"]);
  });

  it("keeps pinned notes first and supports updated sorting", () => {
    const notes = [
      note({ objectId: "older", updatedAt: 2 }),
      note({ objectId: "newer", updatedAt: 3 }),
      note({ objectId: "pinned", pinedTime: 1, updatedAt: 1 }),
    ];

    expect(selectVisibleNotes(notes, ALL_NOTES_ID, "", "updated").map((item) => item.objectId))
      .toEqual(["pinned", "newer", "older"]);
  });
});

describe("note helpers", () => {
  it("summarizes whitespace and reports missing bodies", () => {
    expect(summarizeNote(note({ displayContent: "第一行\n\n第二行" }))).toBe("第一行 第二行");
    expect(summarizeNote(note({ missingBody: true }))).toBe("正文文件缺失");
  });

  it("counts notes globally or by folder", () => {
    const notes = [note({}), note({ objectId: "b", folderId: "folder-b" })];
    expect(folderNoteCount(notes, ALL_NOTES_ID)).toBe(2);
    expect(folderNoteCount(notes, "folder-a")).toBe(1);
  });
});
