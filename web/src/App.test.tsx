import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from './App';
import type { CallersResponse } from './types';
import { sampleCallers as SAMPLE } from './fixtures/callers';

/** Build a minimal fetch Response-like object for a successful JSON payload. */
function okResponse(body: CallersResponse): Response {
  return {
    ok: true,
    status: 200,
    json: async () => body,
  } as unknown as Response;
}

/** Build a non-ok Response so the API helper throws. */
function errorResponse(): Response {
  return {
    ok: false,
    status: 500,
    json: async () => ({}),
  } as unknown as Response;
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('App', () => {
  it('renders exactly 5 skeleton cards while the fetch is pending', () => {
    // A never-resolving promise keeps the component in the loading state.
    vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>(() => {})));

    render(<App />);

    expect(screen.getAllByTestId('skeleton-card')).toHaveLength(5);
  });

  it('renders 2 caller cards padded to 5 slots on success', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => okResponse(SAMPLE)));

    render(<App />);

    await waitFor(() => {
      expect(screen.getAllByTestId('caller-card')).toHaveLength(2);
    });
    // Padded to a total of 5 cards: 2 real + 3 placeholders.
    expect(screen.getAllByTestId('placeholder-card')).toHaveLength(3);

    // Formatted numbers and vanity values are shown.
    expect(screen.getByText('+1 (800) 356-9377')).toBeInTheDocument();
    expect(screen.getByText('+1 (512) 555-0123')).toBeInTheDocument();
    expect(screen.getByText('1-800-FLOWERS')).toBeInTheDocument();
  });

  it('renders 5 placeholder cards when there are 0 callers', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => okResponse({ callers: [] })));

    render(<App />);

    await waitFor(() => {
      expect(screen.getAllByTestId('placeholder-card')).toHaveLength(5);
    });
    expect(screen.queryAllByTestId('caller-card')).toHaveLength(0);
  });

  it('shows an error with a working Retry button on failure', async () => {
    const user = userEvent.setup();
    // First call fails, second call (after Retry) succeeds.
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(errorResponse())
      .mockResolvedValueOnce(okResponse(SAMPLE));
    vi.stubGlobal('fetch', fetchMock);

    render(<App />);

    const retry = await screen.findByRole('button', { name: /retry/i });
    expect(screen.getByText(/couldn't load/i)).toBeInTheDocument();

    await user.click(retry);

    // After retry resolves successfully we recover into the ready state.
    await waitFor(() => {
      expect(screen.getAllByTestId('caller-card')).toHaveLength(2);
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
