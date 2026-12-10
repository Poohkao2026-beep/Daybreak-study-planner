import { getState, replaceAllStores } from "../store.js";
import { validateBackup } from "../lib/validation.js";
import { putMeta } from "../db/repositories/meta.js";

export async function makeBackup(now = new Date()) {
  const state = getState();
  return {
    schemaVersion: 1,
    exportedAt: now.toISOString(),
    subjects: state.subjects,
    tasks: state.tasks,
    sessions: state.sessions,
    meta: Object.entries(state.meta).map(([key, value]) => ({ key, value })),
  };
}

export async function importBackup(payload) {
  const validation = validateBackup(payload);
  if (!validation.valid) throw new Error(validation.error);
  const meta = payload.meta.filter(({ key }) => !["migratedFromV1At", "schemaVersion"].includes(key));
  meta.push({ key: "schemaVersion", value: 1 });
  meta.push({ key: "lastBackupAt", value: new Date().toISOString() });
  await replaceAllStores({ ...payload, meta });
}

export async function recordBackupTime(now = new Date()) {
  await putMeta("lastBackupAt", now.toISOString());
}

export function downloadText(text, filename, type = "application/json") {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  // Firefox ignores clicks on links that are not in the document.
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadJson(value, filename) {
  downloadText(JSON.stringify(value, null, 2), filename);
}

// Saves stored data exactly as found. It is often unreadable when this is
// needed, so it must not be parsed first.
export function downloadRawData(raw) {
  downloadText(raw, "daybreak-recovery.json");
}
