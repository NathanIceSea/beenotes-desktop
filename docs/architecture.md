# Bee Notes Desktop 代码架构

## 总览

应用采用 Tauri 的双进程边界：

```mermaid
flowchart LR
    A["SolidJS WebView"] -->|"open_dataset / reload_dataset"| B["Tauri IPC Commands"]
    B --> C["Rust Repository"]
    C -->|"只读"| D["Bee Notes 同步目录"]
    D --> E["notify Watcher"]
    E -->|"dataset://changed"| A
    A --> F["Tauri Store Plugin"]
    A --> G["Dialog / Clipboard Plugins"]
```

前端不使用文件系统插件，也没有任意路径读写权限。同步目录读取集中在 Rust repository 中，便于后续加入写回事务、冲突检查和格式兼容。

## Rust 层

`src-tauri/src/repository.rs` 负责：

- 规范化并校验用户选择的数据根目录。
- 读取 `meta.json` 与 `notes/<objectId>.txt`。
- 拒绝可造成路径越界的笔记 ID。
- 去掉阅读视图中重复的标题首行，同时保留可复制的原始全文。
- 将缺失正文、不可读正文、未知目录和孤立正文转为结构化提示。
- 为未知目录和孤立正文增加合成文件夹，避免可恢复内容消失。

`src-tauri/src/lib.rs` 负责：

- 暴露 `open_dataset(path)` 和 `reload_dataset()` 两个 IPC 命令。
- 保存当前数据根目录和 `notify` watcher。
- 监听同步目录的递归变化，通过 `dataset://changed` 通知前端。
- 初始化目录选择、持久化设置和剪贴板插件。

## SolidJS 层

`src/App.tsx` 负责界面状态与插件交互：

- 使用 store 插件保存 `lastDatasetRoot` 和 `theme`。
- 外部文件变化后防抖 350ms，再调用 `reload_dataset()`。
- 刷新失败时保留上一次成功快照并展示提示。
- 自动刷新后尽量保持当前文件夹和当前笔记。

`src/lib/notes.ts` 包含无副作用的搜索、排序、摘要和计数函数。默认排序保持 Bee Notes 来源顺序，并始终将置顶笔记放在前面。

## IPC 数据结构

Rust 向前端返回 `DatasetSnapshot`：

- `rootPath`：规范化后的同步目录路径。
- `sourceUpdatedAt`：`meta.json.updateAt`。
- `folders`：真实或合成文件夹。
- `notes`：元数据、原始全文和阅读正文。
- `warnings`：可恢复的数据异常。

`NoteView.rawContent` 用于复制原始笔记，`NoteView.displayContent` 用于阅读和搜索。

## 未来写回设计

增加编辑能力时，继续由 Rust repository 独占文件写入：

1. 保存前重新读取最新 `meta.json` 和目标正文，比较 `updatedAt` 与已加载快照。
2. 冲突时返回显式冲突结果，不覆盖外部同步变化。
3. 正文写入使用同目录临时文件和原子替换，并恢复 Bee Notes 需要的标题首行。
4. 元数据更新基于最新原始 JSON 修改目标字段，保留未知字段。
5. 正文与元数据无法组成单文件事务，因此需要保存状态记录、失败回滚策略和 watcher 事件抑制。

在确认含图片样例前，不实现资源文件写入。
