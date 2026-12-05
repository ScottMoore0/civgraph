// Reading inputs and writing Browse outputs as JSON (writeJson keeps generatedAt when the payload is unchanged).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { ROOT, OUT_DIR } from './context.mjs';

/**
 * @param {string} relPath
 * @param {unknown} fallback
 */
export function readJson(relPath, fallback) {
  const fullPath = path.isAbsolute(relPath) ? relPath : path.join(ROOT, relPath);
  if (!existsSync(fullPath)) return fallback;
  return JSON.parse(readFileSync(fullPath, 'utf8'));
}

/**
 * @param {string} relPath
 * @param {unknown} value
 * @param {{ compact?: boolean }} [options]
 */
export function writeJson(relPath, value, { compact = false } = {}) {
  const fullPath = path.isAbsolute(relPath) ? relPath : path.join(OUT_DIR, relPath);
  mkdirSync(path.dirname(fullPath), { recursive: true });
  const output = preserveGeneratedAtWhenPayloadMatches(fullPath, value);
  const nextText = compact ? `${JSON.stringify(output)}\n` : `${JSON.stringify(output, null, 2)}\n`;
  if (existsSync(fullPath) && readFileSync(fullPath, 'utf8') === nextText) return;
  writeFileSync(fullPath, nextText);
}

/**
 * @param {string} fullPath
 * @param {unknown} value
 */
function preserveGeneratedAtWhenPayloadMatches(fullPath, value) {
  if (!isGeneratedJsonObject(value) || !existsSync(fullPath)) return value;
  try {
    const current = JSON.parse(readFileSync(fullPath, 'utf8'));
    if (!isGeneratedJsonObject(current)) return value;
    if (JSON.stringify(withoutTopLevelGeneratedAt(current)) === JSON.stringify(withoutTopLevelGeneratedAt(value))) {
      return { ...value, generatedAt: current['generatedAt'] };
    }
  } catch {
    return value;
  }
  return value;
}

/**
 * @param {unknown} value
 * @returns {value is Record<string, unknown>}
 */
function isGeneratedJsonObject(value) {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value) && Object.hasOwn(value, 'generatedAt'));
}

/**
 * @param {Record<string, unknown>} value
 */
function withoutTopLevelGeneratedAt(value) {
  const copy = { ...value };
  delete copy['generatedAt'];
  return copy;
}
