import type { ConnectContactFlowEvent } from 'aws-lambda';
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import {
  generateVanity,
  buildReadback,
  type VanityCandidate,
} from './scoring';

const TABLE_NAME = process.env.TABLE_NAME ?? '';
const STORE_LIMIT = 5; // store the best 5
const SPEAK_LIMIT = 3; // read back 3 in the contact flow

const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({}));

/** Flat string map returned by the Vanity Lambda */
export interface VanityResponse {
  callerNumber: string;
  /** Display values, e.g. "1-512-TRYTENT". */
  vanity1: string;
  vanity2: string;
  vanity3: string;
  /**
   * The complete spoken script (inner SSML) the contact flow reads back:
   * greeting, each option (digits spoken individually, words pronounced), and
   * goodbye. The flow speaks only this, wrapped in <speak>.
   */
  vanitySpeech: string;
  count: string;
  [key: string]: string;
}

/**
 * Pull the caller's number from the Connect event, with fallbacks so the same
 * Lambda can be invoked directly (console/tests) via a `phoneNumber` parameter.
 */
function extractCallerNumber(event: ConnectContactFlowEvent): string {
  const candidate =
    event.Details.ContactData.CustomerEndpoint?.Address ??
    event.Details.Parameters.phoneNumber ??
    '';
  return candidate.trim();
}

/** Redact all but the last 4 digits so we never log full caller numbers (PII). */
function maskNumber(num: string): string {
  const digits = num.replace(/\D/g, '');
  if (digits.length <= 4) return '****';
  return `${'*'.repeat(digits.length - 4)}${digits.slice(-4)}`;
}

function emptyResponse(): VanityResponse {
  return {
    callerNumber: '',
    vanity1: '',
    vanity2: '',
    vanity3: '',
    vanitySpeech: buildReadback([]),
    count: '0',
  };
}

async function upsertToDynamo(callerNumber: string, vanities: VanityCandidate[]): Promise<void> {
  if (!TABLE_NAME) {
    console.warn('TABLE_NAME not configured; skipping DynamoDB write');
    return;
  }
  const now = new Date().toISOString();
  // Upsert one item per caller. `recordType` is a constant partition key for the
  // byRecency GSI -> "last N callers" query; `#ts` aliases the reserved word
  // `timestamp`.
  await ddb.send(
    new UpdateCommand({
      TableName: TABLE_NAME,
      Key: { callerNumber },
      UpdateExpression:
        'SET #ts = :now, vanityNumbers = :v, recordType = :rt, ' +
        'firstSeenAt = if_not_exists(firstSeenAt, :now) ADD callCount :one',
      ExpressionAttributeNames: { '#ts': 'timestamp' },
      ExpressionAttributeValues: {
        ':now': now,
        ':v': vanities.map((v) => ({ value: v.value, word: v.word, score: v.score })),
        ':rt': 'CALL',
        ':one': 1,
      },
    }),
  );
}

export const handler = async (
  event: ConnectContactFlowEvent,
): Promise<VanityResponse> => {
  const callerNumber = extractCallerNumber(event);
  console.log('Vanity request received', JSON.stringify({ caller: maskNumber(callerNumber) }));

  // Caller id withheld/blocked
  if (!callerNumber) {
    console.warn('No caller number present on event');
    return emptyResponse();
  }

  const candidates = generateVanity(callerNumber, { limit: STORE_LIMIT });

  // Best-effort persistence: a DynamoDB failure will NOT break the live call,
  // Log and return to the flow. Upsert even with no vanity numbers found.
  try {
    await upsertToDynamo(callerNumber, candidates.slice(0, STORE_LIMIT));
  } catch (err) {
    console.error('Failed to persist vanity numbers (continuing)', err);
  }

  const speak = candidates.slice(0, SPEAK_LIMIT);
  return {
    callerNumber,
    vanity1: speak[0]?.value ?? '',
    vanity2: speak[1]?.value ?? '',
    vanity3: speak[2]?.value ?? '',
    vanitySpeech: buildReadback(speak),
    count: String(candidates.length),
  };
};
