import type { SxProps, Theme } from '@mui/material/styles';

/**
 * Shared *layout* sx constants (as opposed to component appearance, which lives
 * in the theme). Keep these limited to multi-use layout primitives; single-use
 * layout sx may remain inline at its call site.
 */

// Responsive grid: 1 column on mobile up to 5 across on wide viewports. Shared by
// the loading, ready, and (implicitly) empty states so all render an identical grid.
export const gridSx: SxProps<Theme> = {
  display: 'grid',
  gap: 2,
  gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
};
