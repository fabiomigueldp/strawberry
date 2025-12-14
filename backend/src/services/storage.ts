import * as fs from 'fs/promises';
import * as path from 'path';
import { getConfig } from '../config';

const config = getConfig();

/**
 * Initialize storage directories
 */
export async function initializeStorage(): Promise<void> {
  const dirs = [
    config.storage.dataDir,
    config.storage.libraryDir,
    config.storage.jobsDir,
    config.storage.cacheDir,
    config.storage.tempDir,
    path.join(config.storage.cacheDir, 'providers'),
  ];

  for (const dir of dirs) {
    await fs.mkdir(dir, { recursive: true });
  }
}

/**
 * Atomic JSON write: write to .tmp, then rename
 */
export async function writeJsonAtomic<T>(filePath: string, data: T): Promise<void> {
  const tmpPath = `${filePath}.tmp`;
  const bakPath = `${filePath}.bak`;
  const content = JSON.stringify(data, null, 2);

  // Write to temp file
  await fs.writeFile(tmpPath, content, 'utf-8');

  // Try to fsync (not available in all environments)
  try {
    const fd = await fs.open(tmpPath, 'r+');
    await fd.sync();
    await fd.close();
  } catch {
    // Ignore fsync errors
  }

  // Backup existing file if it exists
  try {
    await fs.access(filePath);
    await fs.copyFile(filePath, bakPath);
  } catch {
    // File doesn't exist, no backup needed
  }

  // Rename temp to final
  await fs.rename(tmpPath, filePath);
}

/**
 * Read JSON file safely
 */
export async function readJsonSafe<T>(filePath: string, defaultValue: T): Promise<T> {
  try {
    const content = await fs.readFile(filePath, 'utf-8');
    return JSON.parse(content) as T;
  } catch {
    return defaultValue;
  }
}

/**
 * Check if file exists
 */
export async function fileExists(filePath: string): Promise<boolean> {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

/**
 * Get file size
 */
export async function getFileSize(filePath: string): Promise<number> {
  const stats = await fs.stat(filePath);
  return stats.size;
}

/**
 * Recursively delete directory
 */
export async function removeDir(dirPath: string): Promise<void> {
  try {
    await fs.rm(dirPath, { recursive: true, force: true });
  } catch {
    // Ignore errors
  }
}

/**
 * List directories in a path
 */
export async function listDirectories(dirPath: string): Promise<string[]> {
  try {
    const entries = await fs.readdir(dirPath, { withFileTypes: true });
    return entries
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name);
  } catch {
    return [];
  }
}

/**
 * List files in a path
 */
export async function listFiles(dirPath: string): Promise<string[]> {
  try {
    const entries = await fs.readdir(dirPath, { withFileTypes: true });
    return entries
      .filter((entry) => entry.isFile())
      .map((entry) => entry.name);
  } catch {
    return [];
  }
}
