import { createTheme } from '@mui/material/styles';

/**
 * Custom dark theme for the SPA.
 *
 * Centralizes *component appearance* — palette, corner radius, card elevation /
 * shadow / padding, paper backgrounds, button look, and typography defaults — so
 * individual components stay free of repeated cosmetic sx. One-off *layout* sx
 * (the responsive grid, page spacing) lives in `styles.ts` or inline instead.
 *
 * Accent: teal/cyan (#26c6da) — a distinct, restrained non-default accent (the
 * MUI default is blue #90caf9), paired with a deep neutral-slate background.
 */
const ACCENT = '#26c6da';

// Shared minimum card height so every slot (real / placeholder / skeleton) lines
// up on the grid. Previously duplicated as `minHeight: 160` across three files.
const CARD_MIN_HEIGHT = 160;

const theme = createTheme({
  palette: {
    mode: 'dark',
    primary: { main: ACCENT, light: '#6ff9ff', dark: '#0095a8' },
    secondary: { main: '#ffb74d' },
    background: { default: '#0e1116', paper: '#161b22' },
    divider: 'rgba(148, 163, 184, 0.18)',
    text: { primary: '#e6edf3', secondary: '#9aa7b4' },
  },
  shape: { borderRadius: 12 },
  typography: {
    h1: { fontWeight: 700, letterSpacing: '-0.02em' },
    h2: { fontWeight: 600 },
    subtitle1: { letterSpacing: '0.01em' },
  },
  components: {
    MuiCard: {
      defaultProps: { variant: 'outlined' },
      styleOverrides: {
        root: {
          minHeight: CARD_MIN_HEIGHT,
          borderColor: 'rgba(148, 163, 184, 0.16)',
          backgroundImage:
            'linear-gradient(180deg, rgba(38, 198, 218, 0.04), rgba(38, 198, 218, 0))',
          boxShadow: '0 1px 2px rgba(0, 0, 0, 0.4)',
          transition: 'border-color 160ms ease, box-shadow 160ms ease, transform 160ms ease',
          '&:hover': {
            borderColor: 'rgba(38, 198, 218, 0.45)',
            boxShadow: '0 6px 20px rgba(0, 0, 0, 0.45)',
          },
        },
      },
    },
    MuiCardContent: {
      styleOverrides: {
        root: { padding: 20, '&:last-child': { paddingBottom: 20 } },
      },
    },
    MuiButton: {
      defaultProps: { disableElevation: true },
      styleOverrides: {
        root: { borderRadius: 10, textTransform: 'none', fontWeight: 600 },
      },
    },
    MuiAlert: {
      styleOverrides: { root: { borderRadius: 12 } },
    },
  },
});

export default theme;
