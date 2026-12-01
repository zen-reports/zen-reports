import type { FailedTest } from './statsUtils.js';
import { sha256Sync } from './cryptoUtils.js';

const RE_TIMESTAMP = /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z?/gi;
const RE_PTR = /0x[a-fA-F0-9]+/g;
const RE_UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
const RE_LOCALHOST = /localhost:\d+/g;
const RE_DURATION = /\d+ms/gi;
const RE_LINE_COL = /:\d+:\d+/g;

/**
 * Normalizes error messages and stack traces by masking dynamic tokens (timestamps,
 * pointers, line numbers, ports, durations) so identical failure causes yield the same signature.
 *
 * @param message - Raw error message string.
 * @param stack - Raw error stack trace string.
 * @returns Masked, normalized error signature string.
 */
export function normalizeErrorText(message: string, stack: string): string {
  const normMsg = (message || '')
    .replace(RE_TIMESTAMP, '<TIMESTAMP>')
    .replace(RE_PTR, '<PTR>')
    .replace(RE_UUID, '<UUID>')
    .replace(RE_LOCALHOST, '<HOST>')
    .replace(RE_DURATION, '<DURATION>')
    .replace(RE_LINE_COL, ':<LINE>:<COL>');

  const normStack = (stack || '')
    .split('\n')
    .filter((line) => !line.includes('node_modules') && !line.includes('internal/'))
    .slice(0, 4)
    .join('\n')
    .replace(RE_LINE_COL, ':<LINE>:<COL>');

  return `${normMsg.trim()}\n${normStack.trim()}`;
}

export interface ErrorSignatureDetails {
  hash: string;
  shortHash: string;
  representativeMessage: string;
}

/**
 * Computes a deterministic SHA-256 signature and short hash for a failed test's error message and stack trace.
 *
 * @param test - Failed test structure.
 * @returns ErrorSignatureDetails object containing full hash, short hash, and first message line.
 */
export function getErrorSignature(test: FailedTest): ErrorSignatureDetails {
  const err = test.errors?.[0];
  const msg = err?.message || test.type || 'Unknown Failure';
  const stack = err?.stack || '';
  const normalized = normalizeErrorText(msg, stack);
  const hash = sha256Sync(normalized);
  return {
    hash,
    shortHash: `sha256:${hash.slice(0, 8)}`,
    representativeMessage: msg.split('\n')[0],
  };
}
