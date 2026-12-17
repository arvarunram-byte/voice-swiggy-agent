import { promises as fs } from 'node:fs';
import path from 'node:path';

const isHosted = process.env.NETLIFY === 'true';
const dataDir = path.join(process.cwd(), '.data');

async function blobStore() {
  const { getStore } = await import('@netlify/blobs');
  return getStore({ name: 'agent-kv' });
}

export async function kvGet(key: string): Promise<string | null> {
  if (isHosted) {
    const store = await blobStore();
    return store.get(key);
  }
  try {
    return await fs.readFile(path.join(dataDir, key), 'utf8');
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw err;
  }
}

export async function kvSet(key: string, value: string): Promise<void> {
  if (isHosted) {
    const store = await blobStore();
    await store.set(key, value);
    return;
  }
  const file = path.join(dataDir, key);
  await fs.mkdir(path.dirname(file), { recursive: true });
  const handle = await fs.open(file, 'w', 0o600);
  try {
    await handle.writeFile(value, 'utf8');
  } finally {
    await handle.close();
  }
  await fs.chmod(file, 0o600);
}

export async function kvDel(key: string): Promise<void> {
  if (isHosted) {
    const store = await blobStore();
    await store.delete(key).catch(() => undefined);
    return;
  }
  await fs.rm(path.join(dataDir, key), { force: true });
}
