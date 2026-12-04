import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { Project, Take } from './types';
import { DEFAULT_SETTINGS } from './types';

interface Schema extends DBSchema {
  projects: { key: string; value: Project };
  blobs: { key: string; value: Blob };
  takes: { key: string; value: Take; indexes: { byProject: string } };
  cache: { key: string; value: unknown };
}

let dbp: Promise<IDBPDatabase<Schema>> | null = null;

function db() {
  if (!dbp) {
    dbp = openDB<Schema>('lyrics-practice', 1, {
      upgrade(d) {
        d.createObjectStore('projects', { keyPath: 'id' });
        d.createObjectStore('blobs');
        const t = d.createObjectStore('takes', { keyPath: 'id' });
        t.createIndex('byProject', 'projectId');
        d.createObjectStore('cache');
      },
    });
    // Ask the browser not to evict our audio under storage pressure.
    navigator.storage?.persist?.().catch(() => {});
  }
  return dbp;
}

export { uid } from './uid';
import { uid } from './uid';

export async function listProjects(): Promise<Project[]> {
  const all = await (await db()).getAll('projects');
  return all.map(normalizeProject).sort((a, b) => b.updatedAt - a.updatedAt);
}

export function normalizeProject(p: Project): Project {
  return { ...p, settings: { ...DEFAULT_SETTINGS, ...(p.settings ?? {}) }, offsets: p.offsets ?? { original: 0, acapella: 0 } };
}

export async function saveProject(p: Project) {
  await (await db()).put('projects', p);
}

export async function deleteProject(p: Project) {
  const d = await db();
  const takes = await d.getAllFromIndex('takes', 'byProject', p.id);
  const tx = d.transaction(['projects', 'blobs', 'takes', 'cache'], 'readwrite');
  for (const ref of Object.values(p.audio)) {
    if (!ref) continue;
    tx.objectStore('blobs').delete(ref.blobKey);
    tx.objectStore('cache').delete(`peaks:${ref.blobKey}`);
    tx.objectStore('cache').delete(`env:${ref.blobKey}`);
  }
  for (const t of takes) {
    tx.objectStore('blobs').delete(t.blobKey);
    tx.objectStore('takes').delete(t.id);
  }
  tx.objectStore('projects').delete(p.id);
  await tx.done;
}

export async function putBlob(blob: Blob): Promise<string> {
  const key = uid();
  await (await db()).put('blobs', blob, key);
  return key;
}

export async function getBlob(key: string) {
  return (await db()).get('blobs', key);
}

export async function deleteBlob(key: string) {
  const d = await db();
  await d.delete('blobs', key);
  await d.delete('cache', `peaks:${key}`);
  await d.delete('cache', `env:${key}`);
}

export async function getCache<T>(key: string): Promise<T | undefined> {
  return (await (await db()).get('cache', key)) as T | undefined;
}

export async function setCache(key: string, value: unknown) {
  await (await db()).put('cache', value, key);
}

export async function listTakes(projectId: string): Promise<Take[]> {
  const all = await (await db()).getAllFromIndex('takes', 'byProject', projectId);
  return all.sort((a, b) => b.createdAt - a.createdAt);
}

export async function saveTake(t: Take) {
  await (await db()).put('takes', t);
}

export async function deleteTake(t: Take) {
  const d = await db();
  await d.delete('takes', t.id);
  await d.delete('blobs', t.blobKey);
}
