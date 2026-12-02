// Agent-claimed completions this machine already accepted. Kept per project
// root, and matched on `(id, done_by)`: `todo done` rewrites `done_at` on every
// call, so keying on it reopened a claim the person had already accepted.
// Pure functions: the pane owns the reads and writes.

/** `[{id, done_by}]` for `root`; the pre-root flat-array form counts as this root. */
export function confirmedFor(stored, root) {
  const source = Array.isArray(stored)
    ? stored
    : stored && typeof stored === "object" ? stored[root] : null;
  if (!Array.isArray(source)) return [];
  return source
    .filter((entry) => entry && typeof entry === "object" && typeof entry.id === "string")
    .map((entry) => ({ id: entry.id, done_by: typeof entry.done_by === "string" ? entry.done_by : "" }));
}

/** `stored` with `root`'s claims replaced; every other project stays as it was. */
export function confirmedWith(stored, root, entries) {
  const byRoot = stored && typeof stored === "object" && !Array.isArray(stored) ? stored : {};
  return { ...byRoot, [root]: entries };
}

/** Already accepted? An entry without `done_by` predates the per-agent key and
 *  stays accepted for the same id. */
export function isAccepted(entries, item) {
  const who = typeof item.done_by === "string" ? item.done_by : "";
  return entries.some((entry) => entry.id === item.id && (entry.done_by === "" || entry.done_by === who));
}

/** `entries` with this claim accepted (one entry per item, order kept). */
export function rememberClaim(entries, item) {
  const claim = { id: item.id, done_by: typeof item.done_by === "string" ? item.done_by : "" };
  return entries.some((entry) => entry.id === claim.id)
    ? entries.map((entry) => (entry.id === claim.id ? claim : entry))
    : [...entries, claim];
}

/** `entries` without `id`: 退回 reopens that claim. */
export function forgetClaim(entries, id) {
  return entries.filter((entry) => entry.id !== id);
}

/** `entries` limited to claims the document still shows (`live` maps item id →
 *  `done_by`): an item that left `done`, or another agent took over, reopens. */
export function pruneClaims(entries, live) {
  const kept = [];
  for (const entry of entries) {
    const who = live.get(entry.id);
    if (who === undefined) continue;
    if (entry.done_by !== "" && entry.done_by !== who) continue;
    kept.push({ id: entry.id, done_by: who });
  }
  return kept;
}
