import type {
  APIGatewayProxyEventV2,
  APIGatewayProxyResultV2,
} from 'aws-lambda';
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, QueryCommand } from '@aws-sdk/lib-dynamodb';

const TABLE_NAME = process.env.TABLE_NAME ?? '';
// The byRecency GSI keys on a constant recordType PK + timestamp SK, so a single
// Query (no scan) returns the most-recent callers. Name is overridable for tests.
const GSI_NAME = process.env.GSI_NAME ?? 'byRecency';
const PAGE_LIMIT = 5;

// Client is created once per container and reused across warm invocations.
const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({}));

/** One vanity option as stored on the call record. */
interface VanityNumber {
  value: string;
  word: string;
  score: number;
}

/** Public shape returned to the SPA — internal bookkeeping fields are dropped. */
interface CallerView {
  callerNumber: string;
  vanityNumbers: VanityNumber[];
  timestamp: string;
}

export const handler = async (
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  _event: APIGatewayProxyEventV2,
): Promise<APIGatewayProxyResultV2> => {
  try {
    // ScanIndexForward:false walks the timestamp SK newest-first.
    // Read capped at 5 most-recent caller records.
    const result = await ddb.send(
      new QueryCommand({
        TableName: TABLE_NAME,
        IndexName: GSI_NAME,
        KeyConditionExpression: 'recordType = :rt',
        ExpressionAttributeValues: { ':rt': 'CALL' },
        ScanIndexForward: false,
        Limit: PAGE_LIMIT,
      }),
    );

    // Project to only the fields the UI needs
    const callers: CallerView[] = (result.Items ?? []).map((item) => ({
      callerNumber: item.callerNumber,
      vanityNumbers: (item.vanityNumbers ?? []) as VanityNumber[],
      timestamp: item.timestamp,
    }));

    return {
      statusCode: 200,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ callers }),
    };
  } catch (err) {
    // Log the real error server-side for debugging, but return a generic message
    // so we never leak internals/stack traces to the client.
    console.error('Failed to query recent callers', err);
    return {
      statusCode: 500,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ message: 'Internal server error' }),
    };
  }
};
