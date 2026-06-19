// Canned caller payloads shared by the dev mock API (`web/vite-mock-api.ts`) and the
// App tests (`src/App.test.tsx`). Keeping them here means the fixture data and the
// `CallersResponse` shape stay in one typed place.

import type { CallersResponse } from '../types';

/**
 * Minimal 2-caller payload used by the App tests. The numbers and vanity values are
 * asserted against directly in `App.test.tsx`, so don't change them without updating
 * those assertions.
 */
export const sampleCallers: CallersResponse = {
  callers: [
    {
      callerNumber: '+18003569377',
      vanityNumbers: [
        { value: '1-800-FLOWERS', word: 'FLOWERS', score: 95 },
        { value: '1-800-FLOWER7', word: 'FLOWER', score: 80 },
      ],
      timestamp: '2026-06-17T12:34:56.000Z',
    },
    {
      callerNumber: '+15125550123',
      vanityNumbers: [{ value: '1-512-555-0123', word: '', score: 0 }],
      timestamp: '2026-06-17T12:00:00.000Z',
    },
  ],
};

/**
 * Fuller 5-caller payload for local development so every grid slot is filled. Includes
 * varied vanity counts and one caller with no vanity numbers to exercise the empty
 * "No vanity numbers found" branch in `CallerCard`.
 */
export const devCallers: CallersResponse = {
  callers: [
    {
      callerNumber: '+15128798368',
      vanityNumbers: [
        { value: '1-512-TRYTENT', word: 'CALLAUT', score: 7 },
        { value: '1-512-URWTENT', word: 'BACKAUT', score: 7 },
        { value: '1-512-USWVDOT', word: 'USWVDOT', score: 7 },
        { value: '1-512-UPWVDOT', word: 'UPWVDOT', score: 7 },
        { value: '1-512-TRYTEMT', word: 'TRYTEMT', score: 7 },
      ],
      timestamp: '2026-06-17T14:45:00.000Z',
    },
    {
      callerNumber: '+18003569377',
      vanityNumbers: [
        { value: '1-800-FLOWERS', word: 'FLOWERS', score: 7 },
        { value: '1-800-FLOWER7', word: 'FLOWER', score: 6 },
        { value: '1-800-FLO9377', word: 'FLO', score: 3 },
      ],
      timestamp: '2026-06-17T15:10:00.000Z',
    },
    {
      callerNumber: '+18664636843',
      vanityNumbers: [
        { value: '1-866-GOFORTH', word: 'GOFORTH', score: 90 },
        { value: '1-866-INFO843', word: 'INFO', score: 64 },
      ],
      timestamp: '2026-06-17T14:02:00.000Z',
    },
    {
      callerNumber: '+18005550199',
      vanityNumbers: [{ value: '1-800-555-0199', word: '', score: 0 }],
      timestamp: '2026-06-17T13:20:00.000Z',
    },
    {
      callerNumber: '+15121110123',
      vanityNumbers: [],
      timestamp: '2026-06-17T12:00:00.000Z',
    },
  ],
};
