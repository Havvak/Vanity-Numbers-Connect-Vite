// Mirrors the JSON shape returned by `GET /api/callers`. Keeping these in one place
// lets the API helper and components share a single source of truth.

export interface VanityNumber {
  /** Display value, e.g. "1-800-FLOWERS". */
  value: string;
  /** The dictionary word the digits spell, e.g. "FLOWERS". */
  word: string;
  /** Quality score used for ranking (higher is better). */
  score: number;
}

export interface Caller {
  /** Raw E.164-ish caller number, e.g. "+18003569377". */
  callerNumber: string;
  vanityNumbers: VanityNumber[];
  /** ISO 8601 timestamp of the call. */
  timestamp: string;
}

export interface CallersResponse {
  /** 0 to 5 callers, newest first. */
  callers: Caller[];
}
