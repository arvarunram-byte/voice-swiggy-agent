import { promises as fs } from 'node:fs';
import path from 'node:path';

function detectHosted(): boolean {
  if (process.env.NETLIFY === 'true') return true;
  if (process.env.NETLIFY_BLOBS_CONTEXT) return true;
  if (process.env.AWS_LAMBDA_FUNCTION_NAME) return true;
  if (process.env.LAMBDA_TASK_ROOT) return true;
  const cwd = process.cwd();
  return cwd.startsWith('/var/task') || cwd.startsWith('/opt');
}

const isHosted = detectHosted();
const dataDir = path.join(process.cwd(), '.data');

let forceBlobs = false;

function useBlobs(): boolean {
  return isHosted || forceBlobs;
}

function isUnwritableFs(err: unknown): boolean {
  const code = (err as NodeJS.ErrnoException).code;
  return code === 'EROFS' || code === 'EACCES' || code === 'EPERM';
}

async function blobStore() {
  const { getStore } = await import('@netlify/blobs');
  return getStore({ name: 'agent-kv' });
}

export async function kvGet(key: string): Promise<string | null> {
  if (useBlobs()) {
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

async function blobSet(key: string, value: string): Promise<void> {
  const store = await blobStore();
  await store.set(key, value);
}

export async function kvSet(key: string, value: string): Promise<void> {
  if (useBlobs()) {
    await blobSet(key, value);
    return;
  }
  const file = path.join(dataDir, key);
  try {
    await fs.mkdir(path.dirname(file), { recursive: true });
    const handle = await fs.open(file, 'w', 0o600);
    try {
      await handle.writeFile(value, 'utf8');
    } finally {
      await handle.close();
    }
    await fs.chmod(file, 0o600);
  } catch (err) {
    if (isUnwritableFs(err)) {
      forceBlobs = true;
      await blobSet(key, value);
      return;
    }
    throw err;
  }
}

export async function kvDel(key: string): Promise<void> {
  if (useBlobs()) {
    const store = await blobStore();
    await store.delete(key).catch(() => undefined);
    return;
  }
  await fs.rm(path.join(dataDir, key), { force: true });
}
