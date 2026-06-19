import type { CallersResponse } from './types';

/**
 * Fetch the most recent callers. The path is relative on purpose: CloudFront
 * serves the SPA and forwards `/api/*` to the HTTP API from the same origin, so
 * there is no CORS and no base URL to configure.
 *
 * Throws on a non-2xx response so callers can branch into an error state.
 */
export async function fetchCallers(): Promise<CallersResponse> {
  const res = await fetch('/api/callers');
  if (!res.ok) {
    throw new Error(`Failed to load callers (HTTP ${res.status})`);
  }
  return (await res.json()) as CallersResponse;
}

/**
 * Format a raw caller number for display, e.g. "+18003569377" -> "+1 (800) 356-9377".
 * Resilient by design: anything that does not match the expected 11-digit
 * North-American shape is returned unchanged so we never show a blank or garbled
 * heading.
 */
export function formatPhoneNumber(raw: string): string {
  if (!raw) return raw;
  const digits = raw.replace(/\D/g, '');
  // Standard NANP number with country code 1 (e.g. +1 800 356 9377).
  if (digits.length === 11 && digits.startsWith('1')) {
    const area = digits.slice(1, 4);
    const prefix = digits.slice(4, 7);
    const line = digits.slice(7, 11);
    return `+1 (${area}) ${prefix}-${line}`;
  }
  // 10-digit number without a country code.
  if (digits.length === 10) {
    const area = digits.slice(0, 3);
    const prefix = digits.slice(3, 6);
    const line = digits.slice(6, 10);
    return `(${area}) ${prefix}-${line}`;
  }
  return raw;
}
