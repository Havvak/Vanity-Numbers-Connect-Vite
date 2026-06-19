import type { APIGatewayProxyEventV2 } from 'aws-lambda';

// Mock the DynamoDB document client before importing the handler.
const mockSend = jest.fn();
jest.mock('@aws-sdk/client-dynamodb', () => ({
  DynamoDBClient: jest.fn(() => ({})),
}));
jest.mock('@aws-sdk/lib-dynamodb', () => ({
  DynamoDBDocumentClient: { from: () => ({ send: mockSend }) },
  QueryCommand: jest.fn((input) => ({ input })),
}));

process.env.TABLE_NAME = 'vanity-test';
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { handler } = require('../lambda/web/handler');

// The HTTP API event is unused by the handler (it issues one fixed Query).
const event = {} as unknown as APIGatewayProxyEventV2;

beforeEach(() => {
  mockSend.mockReset();
  mockSend.mockResolvedValue({ Items: [] });
});

describe('web handler', () => {
  it('issues a single newest-first Query of 5 against the byRecency GSI', async () => {
    await handler(event);
    expect(mockSend).toHaveBeenCalledTimes(1);
    const input = mockSend.mock.calls[0][0].input;
    expect(input.IndexName).toBe('byRecency');
    expect(input.KeyConditionExpression).toContain('recordType');
    expect(input.ExpressionAttributeValues[':rt']).toBe('CALL');
    expect(input.ScanIndexForward).toBe(false);
    expect(input.Limit).toBe(5);
  });

  it('maps items to only callerNumber/vanityNumbers/timestamp', async () => {
    mockSend.mockResolvedValueOnce({
      Items: [
        {
          callerNumber: '+18003569377',
          vanityNumbers: [{ value: '1-800-FLOWERS', word: 'FLOWERS', score: 10 }],
          timestamp: '2026-06-17T00:00:00.000Z',
          recordType: 'CALL',
          callCount: 3,
          firstSeenAt: '2026-06-01T00:00:00.000Z',
        },
      ],
    });

    const res = await handler(event);
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(body.callers).toHaveLength(1);
    const caller = body.callers[0];
    expect(caller).toEqual({
      callerNumber: '+18003569377',
      vanityNumbers: [{ value: '1-800-FLOWERS', word: 'FLOWERS', score: 10 }],
      timestamp: '2026-06-17T00:00:00.000Z',
    });
    // Internal bookkeeping fields must not leak.
    expect(caller).not.toHaveProperty('recordType');
    expect(caller).not.toHaveProperty('callCount');
    expect(caller).not.toHaveProperty('firstSeenAt');
  });

  it('returns an empty list when there are no items', async () => {
    mockSend.mockResolvedValueOnce({ Items: [] });
    const res = await handler(event);
    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.body)).toEqual({ callers: [] });
  });

  it('returns an empty list when Items is undefined', async () => {
    mockSend.mockResolvedValueOnce({});
    const res = await handler(event);
    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.body)).toEqual({ callers: [] });
  });

  it('returns a safe 500 that does not leak the underlying error', async () => {
    mockSend.mockRejectedValueOnce(new Error('SECRET_DDB_INTERNALS'));
    const res = await handler(event);
    expect(res.statusCode).toBe(500);
    expect(res.body).not.toContain('SECRET_DDB_INTERNALS');
    expect(JSON.parse(res.body)).toEqual({ message: 'Internal server error' });
  });
});
