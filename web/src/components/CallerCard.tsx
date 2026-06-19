import Card from '@mui/material/Card';
import CardContent from '@mui/material/CardContent';
import Typography from '@mui/material/Typography';
import List from '@mui/material/List';
import ListItem from '@mui/material/ListItem';
import ListItemText from '@mui/material/ListItemText';
import type { Caller } from '../types';
import { formatPhoneNumber } from '../api';

interface CallerCardProps {
  caller: Caller;
}

/**
 * Renders one real caller: their formatted number as a heading plus the list of
 * vanity number values that were generated for them.
 */
export default function CallerCard({ caller }: CallerCardProps) {
  const hasVanities = caller.vanityNumbers.length > 0;
  return (
    <Card data-testid="caller-card">
      <CardContent>
        <Typography
          variant="h2"
          component="h2"
          color="primary"
          sx={{ fontSize: '1.15rem', mb: 1 }}
        >
          {formatPhoneNumber(caller.callerNumber)}
        </Typography>
        {hasVanities ? (
          <List disablePadding>
            {caller.vanityNumbers.map((vanity, i) => (
              <ListItem
                key={vanity.value}
                disableGutters
                divider={i < caller.vanityNumbers.length - 1}
                sx={{ py: 0.5 }}
              >
                <ListItemText
                  primary={vanity.value}
                  slotProps={{ primary: { sx: { fontVariantNumeric: 'tabular-nums' } } }}
                />
              </ListItem>
            ))}
          </List>
        ) : (
          <Typography color="text.secondary">No vanity numbers found</Typography>
        )}
      </CardContent>
    </Card>
  );
}
