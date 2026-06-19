import Card from '@mui/material/Card';
import Typography from '@mui/material/Typography';

/**
 * Fills empty slots when fewer than 5 callers exist.
 */
export default function PlaceholderCard() {
  return (
    <Card
      data-testid="placeholder-card"
      sx={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        textAlign: 'center',
        p: 2.5,
        borderStyle: 'dashed',
      }}
    >
      <Typography color="text.secondary">Not enough callers yet</Typography>
    </Card>
  );
}
