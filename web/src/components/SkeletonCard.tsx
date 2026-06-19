import Card from '@mui/material/Card';
import CardContent from '@mui/material/CardContent';
import Skeleton from '@mui/material/Skeleton';

/**
 * Loading placeholder shown while the initial fetch is in flight.
 */
export default function SkeletonCard() {
  return (
    <Card data-testid="skeleton-card" aria-hidden="true">
      <CardContent>
        <Skeleton variant="text" width="70%" sx={{ fontSize: '1.3rem', mb: 1 }} />
        <Skeleton variant="text" />
        <Skeleton variant="text" />
        <Skeleton variant="text" width="50%" />
      </CardContent>
    </Card>
  );
}
