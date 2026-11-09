// 归档副本：进 archive.json 时补 `archived_*` 快照，恢复时再把这几个键摘掉。

/** The archived copy of `item`: stamps who/when and keeps the original status. */
export function archivedCopy(item, at, by) {
  return { ...item, archived_at: at, archived_by: by, archived_from: item.status, updated: at };
}

/** The todo a restored item becomes: back to 待办, archive stamp dropped. */
export function restoredCopy(item, at) {
  return {
    ...item,
    status: "todo",
    archived_at: null,
    archived_by: null,
    archived_from: null,
    done_at: null,
    done_by: null,
    doing_by: null,
    updated: at,
  };
}
