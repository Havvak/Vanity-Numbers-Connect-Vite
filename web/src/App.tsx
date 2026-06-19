import { useCallback, useEffect, useState } from 'react';
import Container from '@mui/material/Container';
import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import PhoneInTalkIcon from '@mui/icons-material/PhoneInTalk';
import { fetchCallers } from './api';
import type { Caller } from './types';
import CallerCard from './components/CallerCard';
import SkeletonCard from './components/SkeletonCard';
import PlaceholderCard from './components/PlaceholderCard';
import { gridSx } from './styles';

// We always show this many slots so the layout is stable whether 0 or 5 callers
// have come in.
const SLOT_COUNT = 5;

type Status = 'loading' | 'ready' | 'error';

/**
 * NOTE: Results are fetched exactly once on mount. Live / auto-updating results
 * (polling, WebSocket, or an AppSync subscription) are entirely possible but are
 * intentionally NOT implemented in this version — a manual page load (or the
 * Retry button on error) is the only refresh mechanism.
 */
export default function App() {
  const [status, setStatus] = useState<Status>('loading');
  const [callers, setCallers] = useState<Caller[]>([]);

  const load = useCallback(async () => {
    setStatus('loading');
    try {
      const data = await fetchCallers();
      setCallers(data.callers ?? []);
      setStatus('ready');
    } catch {
      setStatus('error');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <Container component="main" maxWidth="lg" sx={{ py: { xs: 4, md: 6 } }}>
      <Box component="header" sx={{ textAlign: 'center', mb: 4 }}>
        <PhoneInTalkIcon
          color="primary"
          sx={{ fontSize: 'clamp(2rem, 5vw, 2.8rem)', mb: 1 }}
          aria-hidden="true"
        />
        <Typography variant="h1" sx={{ fontSize: 'clamp(1.6rem, 4vw, 2.4rem)', mb: 0.5 }}>
          Recent Callers
        </Typography>
        <Typography variant="subtitle1" color="text.secondary">
          The last {SLOT_COUNT} callers and their best vanity numbers.
        </Typography>
      </Box>

      {status === 'loading' && (
        <Box sx={gridSx} aria-busy="true" aria-label="Loading recent callers">
          {Array.from({ length: SLOT_COUNT }, (_, i) => (
            <SkeletonCard key={i} />
          ))}
        </Box>
      )}

      {status === 'error' && (
        <Box sx={{ textAlign: 'center', py: 6 }}>
          <Alert
            severity="error"
            sx={{ justifyContent: 'center', mb: 2 }}
          >
            Sorry, we couldn&apos;t load the recent callers.
          </Alert>
          <Button type="button" variant="contained" onClick={() => void load()}>
            Retry
          </Button>
        </Box>
      )}

      {status === 'ready' && (
        <Box sx={gridSx} aria-label="Recent callers">
          {Array.from({ length: SLOT_COUNT }, (_, i) => {
            const caller = callers[i];
            return caller ? (
              <CallerCard key={caller.callerNumber} caller={caller} />
            ) : (
              <PlaceholderCard key={`placeholder-${i}`} />
            );
          })}
        </Box>
      )}
    </Container>
  );
}
