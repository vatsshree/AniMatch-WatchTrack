import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';

export function hashText(text: string): string {
  return crypto.createHash('sha256').update(text.trim()).digest('hex');
}

export function resolveBackendRoot(): string {
  const cwd = process.cwd();
  if (fs.existsSync(path.join(cwd, 'package.json')) && fs.existsSync(path.join(cwd, 'data'))) {
    return cwd;
  }
  const fromCommon = path.resolve(__dirname, '..', '..');
  if (fs.existsSync(path.join(fromCommon, 'data'))) {
    return fromCommon;
  }
  return path.resolve(__dirname, '..', '..', '..');
}

export function resolveDataPath(filename: string): string {
  return path.join(resolveBackendRoot(), 'data', filename);
}

export function loadEnvFile(envPath?: string): void {
  const target = envPath ?? path.join(resolveBackendRoot(), '.env');
  if (!fs.existsSync(target)) {
    return;
  }
  const content = fs.readFileSync(target, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) {
      continue;
    }
    const eqIndex = line.indexOf('=');
    if (eqIndex <= 0) {
      continue;
    }
    const key = line.slice(0, eqIndex).trim();
    let value = line.slice(eqIndex + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (!process.env[key]) {
      process.env[key] = value;
    }
  }
}

export function normalizeVector(vec: ArrayLike<number>): Float32Array {
  const out = new Float32Array(vec.length);
  let sumSq = 0;
  for (let i = 0; i < vec.length; i++) {
    sumSq += vec[i] * vec[i];
  }
  const norm = Math.sqrt(sumSq);
  if (norm === 0) {
    return out;
  }
  for (let i = 0; i < vec.length; i++) {
    out[i] = vec[i] / norm;
  }
  return out;
}

export function stripHtml(text: string): string {
  return text.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
}
