import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { ThemeProvider } from '@mui/material/styles';
import CssBaseline from '@mui/material/CssBaseline';
import App from './App';
import theme from './theme';

// Standard React 18 entry point. StrictMode is dev-only and helps surface unsafe
// patterns; it does not run in production builds.
const rootEl = document.getElementById('root');
if (!rootEl) throw new Error('Root element #root not found');

// Custom dark theme (see theme.ts). CssBaseline resets browser defaults and
// applies the themed background/text colors to <body>.

createRoot(rootEl).render(
  <StrictMode>
    <ThemeProvider theme={theme}>
      <CssBaseline />
      <App />
    </ThemeProvider>
  </StrictMode>,
);
