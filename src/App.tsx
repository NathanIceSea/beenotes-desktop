import {
  For,
  Show,
  createEffect,
  createMemo,
  createSignal,
  onCleanup,
  onMount,
} from "solid-js";
import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { open } from "@tauri-apps/plugin-dialog";
import { load, type Store } from "@tauri-apps/plugin-store";
import {
  AlertTriangle,
  Check,
  CircleCheck,
  Copy,
  Database,
  FileText,
  FolderOpen,
  Heart,
  Image,
  Lock,
  Pin,
  RefreshCw,
  Search,
  Sun,
  X,
} from "lucide-solid";
import {
  ALL_NOTES_ID,
  folderNoteCount,
  formatTimestamp,
  selectVisibleNotes,
  summarizeNote,
} from "./lib/notes";
import type { DatasetSnapshot, SortMode, ThemeMode } from "./types";

const SETTINGS_STORE = "settings.json";
const LAST_DATASET_ROOT = "lastDatasetRoot";
const THEME = "theme";

function App() {
  const [snapshot, setSnapshot] = createSignal<DatasetSnapshot>();
  const [selectedFolderId, setSelectedFolderId] = createSignal(ALL_NOTES_ID);
  const [selectedNoteId, setSelectedNoteId] = createSignal<string>();
  const [query, setQuery] = createSignal("");
  const [sortMode, setSortMode] = createSignal<SortMode>("source");
  const [theme, setTheme] = createSignal<ThemeMode>("system");
  const [loading, setLoading] = createSignal(false);
  const [fatalError, setFatalError] = createSignal<string>();
  const [syncError, setSyncError] = createSignal<string>();
  const [settingsWarning, setSettingsWarning] = createSignal<string>();
  const [copied, setCopied] = createSignal(false);

  let searchInput: HTMLInputElement | undefined;
  let settingsStore: Store | undefined;
  let reloadTimer: ReturnType<typeof setTimeout> | undefined;
  let copiedTimer: ReturnType<typeof setTimeout> | undefined;
  const unlistenCallbacks: UnlistenFn[] = [];

  const visibleNotes = createMemo(() => {
    const currentSnapshot = snapshot();
    if (!currentSnapshot) {
      return [];
    }
    return selectVisibleNotes(
      currentSnapshot.notes,
      selectedFolderId(),
      query(),
      sortMode(),
    );
  });

  const selectedNote = createMemo(() => {
    const noteId = selectedNoteId();
    return visibleNotes().find((note) => note.objectId === noteId);
  });

  const selectedFolderName = createMemo(() => {
    if (selectedFolderId() === ALL_NOTES_ID) {
      return "全部笔记";
    }
    return (
      snapshot()?.folders.find((folder) => folder.objectId === selectedFolderId())?.name ??
      "全部笔记"
    );
  });

  createEffect(() => {
    document.documentElement.dataset.theme = theme();
  });

  createEffect(() => {
    const notes = visibleNotes();
    if (!notes.some((note) => note.objectId === selectedNoteId())) {
      setSelectedNoteId(notes[0]?.objectId);
    }
  });

  onMount(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLocaleLowerCase() === "k") {
        event.preventDefault();
        searchInput?.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    void initialize();

    onCleanup(() => {
      window.removeEventListener("keydown", onKeyDown);
    });
  });

  onCleanup(() => {
    if (reloadTimer) {
      clearTimeout(reloadTimer);
    }
    if (copiedTimer) {
      clearTimeout(copiedTimer);
    }
    for (const unlisten of unlistenCallbacks) {
      unlisten();
    }
  });

  async function initialize() {
    try {
      settingsStore = await load(SETTINGS_STORE, { autoSave: 120, defaults: {} });
      const storedTheme = await settingsStore.get<ThemeMode>(THEME);
      if (storedTheme === "system" || storedTheme === "light" || storedTheme === "dark") {
        setTheme(storedTheme);
      }
      const storedRoot = await settingsStore.get<string>(LAST_DATASET_ROOT);
      if (storedRoot) {
        await openDataset(storedRoot, false);
      }
    } catch (error) {
      setSettingsWarning(`无法读取本地设置：${errorMessage(error)}`);
    }

    unlistenCallbacks.push(
      await listen("dataset://changed", () => {
        scheduleReload();
      }),
      await listen<{ message: string }>("dataset://watch-error", (event) => {
        setSyncError(`目录监听异常：${event.payload.message}`);
      }),
    );
  }

  function scheduleReload() {
    if (reloadTimer) {
      clearTimeout(reloadTimer);
    }
    reloadTimer = setTimeout(() => {
      void reloadDataset(true);
    }, 350);
  }

  async function chooseDataset() {
    const selected = await open({
      title: "选择 Bee Notes 同步数据目录",
      directory: true,
      multiple: false,
    });
    if (typeof selected === "string") {
      await openDataset(selected, true);
    }
  }

  async function openDataset(path: string, persistPath: boolean) {
    setLoading(true);
    try {
      const nextSnapshot = await invoke<DatasetSnapshot>("open_dataset", { path });
      acceptSnapshot(nextSnapshot);
      setFatalError(undefined);
      setSyncError(undefined);
      if (persistPath && settingsStore) {
        await settingsStore.set(LAST_DATASET_ROOT, nextSnapshot.rootPath);
      }
    } catch (error) {
      const message = errorMessage(error);
      if (snapshot()) {
        setSyncError(`无法切换数据目录：${message}`);
      } else {
        setFatalError(message);
      }
    } finally {
      setLoading(false);
    }
  }

  async function reloadDataset(quiet = false) {
    if (!snapshot()) {
      return;
    }
    if (!quiet) {
      setLoading(true);
    }
    try {
      acceptSnapshot(await invoke<DatasetSnapshot>("reload_dataset"));
      setSyncError(undefined);
    } catch (error) {
      setSyncError(`刷新失败，已保留上一次成功内容：${errorMessage(error)}`);
    } finally {
      if (!quiet) {
        setLoading(false);
      }
    }
  }

  function acceptSnapshot(nextSnapshot: DatasetSnapshot) {
    setSnapshot(nextSnapshot);
    if (
      selectedFolderId() !== ALL_NOTES_ID &&
      !nextSnapshot.folders.some((folder) => folder.objectId === selectedFolderId())
    ) {
      setSelectedFolderId(ALL_NOTES_ID);
    }
  }

  async function changeTheme(nextTheme: ThemeMode) {
    setTheme(nextTheme);
    if (settingsStore) {
      await settingsStore.set(THEME, nextTheme);
    }
  }

  async function copyCurrentNote() {
    const note = selectedNote();
    if (!note) {
      return;
    }
    try {
      await writeText(note.rawContent);
      setCopied(true);
      if (copiedTimer) {
        clearTimeout(copiedTimer);
      }
      copiedTimer = setTimeout(() => setCopied(false), 1600);
    } catch (error) {
      setSyncError(`复制失败：${errorMessage(error)}`);
    }
  }

  return (
    <main class="app-shell">
      <aside class="sidebar">
        <header class="brand">
          <span class="brand-mark">B</span>
          <span>
            <strong>Bee Notes</strong>
            <small>Desktop Reader</small>
          </span>
        </header>

        <button class="primary-button choose-button" type="button" onClick={chooseDataset}>
          <FolderOpen size={17} />
          选择数据目录
        </button>

        <Show when={snapshot()}>
          {(currentSnapshot) => (
            <>
              <div class="sidebar-label">笔记目录</div>
              <nav class="folder-list" aria-label="笔记目录">
                <button
                  class="folder-button"
                  classList={{ active: selectedFolderId() === ALL_NOTES_ID }}
                  type="button"
                  onClick={() => setSelectedFolderId(ALL_NOTES_ID)}
                >
                  <span class="folder-name">
                    <Database size={16} />
                    全部笔记
                  </span>
                  <span class="folder-count">{currentSnapshot().notes.length}</span>
                </button>
                <For each={currentSnapshot().folders}>
                  {(folder) => (
                    <button
                      class="folder-button"
                      classList={{ active: selectedFolderId() === folder.objectId }}
                      type="button"
                      onClick={() => setSelectedFolderId(folder.objectId)}
                    >
                      <span class="folder-name">
                        <FolderOpen size={16} />
                        <span>{folder.name}</span>
                      </span>
                      <span class="folder-count">
                        {folderNoteCount(currentSnapshot().notes, folder.objectId)}
                      </span>
                    </button>
                  )}
                </For>
              </nav>
            </>
          )}
        </Show>

        <footer class="sidebar-footer">
          <label class="theme-select">
            <Sun size={15} />
            <span>外观</span>
            <select
              value={theme()}
              onChange={(event) => void changeTheme(event.currentTarget.value as ThemeMode)}
            >
              <option value="system">跟随系统</option>
              <option value="light">浅色</option>
              <option value="dark">深色</option>
            </select>
          </label>
          <Show when={snapshot()?.rootPath}>
            {(rootPath) => (
              <div class="dataset-path" title={rootPath()}>
                <Database size={14} />
                <span>{rootPath()}</span>
              </div>
            )}
          </Show>
        </footer>
      </aside>

      <Show
        when={snapshot()}
        fallback={
          <section class="welcome-pane">
            <div class="welcome-card">
              <span class="welcome-icon">
                <FileText size={32} />
              </span>
              <p class="eyebrow">Bee Notes Desktop</p>
              <h1>安静地翻阅你的笔记</h1>
              <p class="welcome-copy">
                选择安卓 Bee Notes 的同步数据目录。应用只读取目录内容，不会修改正文或元数据。
              </p>
              <button class="primary-button welcome-action" type="button" onClick={chooseDataset}>
                <FolderOpen size={18} />
                选择同步目录
              </button>
              <Show when={fatalError()}>
                {(message) => (
                  <div class="message error-message">
                    <AlertTriangle size={16} />
                    <span>{message()}</span>
                  </div>
                )}
              </Show>
              <Show when={settingsWarning()}>
                {(message) => (
                  <div class="message warning-message">
                    <AlertTriangle size={16} />
                    <span>{message()}</span>
                  </div>
                )}
              </Show>
            </div>
          </section>
        }
      >
        {(currentSnapshot) => (
          <>
            <section class="notes-pane">
              <header class="notes-header">
                <div class="notes-heading">
                  <div>
                    <p class="eyebrow">当前目录</p>
                    <h1>{selectedFolderName()}</h1>
                  </div>
                  <button
                    class="icon-button"
                    classList={{ spinning: loading() }}
                    type="button"
                    title="刷新目录"
                    aria-label="刷新目录"
                    onClick={() => void reloadDataset()}
                  >
                    <RefreshCw size={17} />
                  </button>
                </div>
                <label class="search-box">
                  <Search size={17} />
                  <input
                    ref={searchInput}
                    type="search"
                    value={query()}
                    placeholder="搜索标题或正文"
                    onInput={(event) => setQuery(event.currentTarget.value)}
                  />
                  <span class="shortcut">Ctrl K</span>
                </label>
                <div class="list-toolbar">
                  <span>
                    {visibleNotes().length} /{" "}
                    {folderNoteCount(currentSnapshot().notes, selectedFolderId())} 条
                  </span>
                  <select
                    value={sortMode()}
                    aria-label="排序方式"
                    onChange={(event) => setSortMode(event.currentTarget.value as SortMode)}
                  >
                    <option value="source">来源顺序</option>
                    <option value="updated">最近更新</option>
                    <option value="title">标题排序</option>
                  </select>
                </div>
              </header>

              <Show when={syncError()}>
                {(message) => (
                  <div class="inline-alert">
                    <AlertTriangle size={15} />
                    <span>{message()}</span>
                    <button type="button" aria-label="关闭提示" onClick={() => setSyncError()}>
                      <X size={14} />
                    </button>
                  </div>
                )}
              </Show>

              <div class="note-list">
                <Show
                  when={visibleNotes().length > 0}
                  fallback={
                    <div class="empty-list">
                      <Search size={22} />
                      <strong>没有匹配的笔记</strong>
                      <span>换一个关键词或目录试试。</span>
                    </div>
                  }
                >
                  <For each={visibleNotes()}>
                    {(note) => (
                      <button
                        class="note-card"
                        classList={{ active: selectedNoteId() === note.objectId }}
                        type="button"
                        onClick={() => setSelectedNoteId(note.objectId)}
                      >
                        <div class="note-card-heading">
                          <strong>{note.title || "无标题笔记"}</strong>
                          <Show when={note.pinedTime > 0}>
                            <Pin size={14} />
                          </Show>
                        </div>
                        <p>{summarizeNote(note)}</p>
                        <footer>
                          <span>{formatTimestamp(note.updatedAt)}</span>
                          <span class="note-mini-flags">
                            <Show when={note.locked}>
                              <Lock size={13} />
                            </Show>
                            <Show when={note.hasImage}>
                              <Image size={13} />
                            </Show>
                            <Show when={note.favorite}>
                              <Heart size={13} />
                            </Show>
                            <Show when={note.done}>
                              <CircleCheck size={13} />
                            </Show>
                          </span>
                        </footer>
                      </button>
                    )}
                  </For>
                </Show>
              </div>
            </section>

            <section class="detail-pane">
              <Show
                when={selectedNote()}
                fallback={
                  <div class="empty-detail">
                    <FileText size={30} />
                    <strong>选择一条笔记开始阅读</strong>
                  </div>
                }
              >
                {(note) => (
                  <>
                    <header class="detail-header">
                      <div class="detail-title-row">
                        <div>
                          <p class="eyebrow">阅读模式</p>
                          <h2>{note().title || "无标题笔记"}</h2>
                        </div>
                        <button class="copy-button" type="button" onClick={copyCurrentNote}>
                          <Show when={copied()} fallback={<Copy size={16} />}>
                            <Check size={16} />
                          </Show>
                          {copied() ? "已复制" : "复制笔记"}
                        </button>
                      </div>
                      <div class="detail-meta">
                        <span>更新于 {formatTimestamp(note().updatedAt)}</span>
                        <Show when={note().locked}>
                          <span class="status-chip">
                            <Lock size={13} />
                            加锁文档
                          </span>
                        </Show>
                        <Show when={note().markdown}>
                          <span class="status-chip">Markdown 原文</span>
                        </Show>
                        <Show when={note().favorite}>
                          <span class="status-chip">
                            <Heart size={13} />
                            收藏
                          </span>
                        </Show>
                        <Show when={note().done}>
                          <span class="status-chip">
                            <CircleCheck size={13} />
                            已完成
                          </span>
                        </Show>
                      </div>
                    </header>

                    <Show when={note().hasImage}>
                      <div class="content-notice">
                        <Image size={16} />
                        这条笔记包含图片资源。首版保留原始文本并显示状态，暂不渲染图片。
                      </div>
                    </Show>
                    <Show when={note().missingBody}>
                      <div class="content-notice warning-message">
                        <AlertTriangle size={16} />
                        正文文件缺失，请等待同步完成后刷新目录。
                      </div>
                    </Show>
                    <article class="note-content">
                      <pre>{note().displayContent || (note().missingBody ? "" : "这是一条空白笔记。")}</pre>
                    </article>
                  </>
                )}
              </Show>

              <Show when={currentSnapshot().warnings.length > 0}>
                <footer class="warning-footer" title={currentSnapshot().warnings[0]?.message}>
                  <AlertTriangle size={14} />
                  检测到 {currentSnapshot().warnings.length} 个数据提示
                </footer>
              </Show>
            </section>
          </>
        )}
      </Show>
    </main>
  );
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export default App;
