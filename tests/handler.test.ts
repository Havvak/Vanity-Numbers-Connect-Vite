import type { ConnectContactFlowEvent } from 'aws-lambda';

// Mock the DynamoDB document client before importing the handler.
const mockSend = jest.fn();
jest.mock('@aws-sdk/client-dynamodb', () => ({
  DynamoDBClient: jest.fn(() => ({})),
}));
jest.mock('@aws-sdk/lib-dynamodb', () => ({
  DynamoDBDocumentClient: { from: () => ({ send: mockSend }) },
  UpdateCommand: jest.fn((input) => ({ input })),
}));

process.env.TABLE_NAME = 'vanity-test';
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { handler } = require('../lambda/vanity/handler');

function connectEvent(address: string | null): ConnectContactFlowEvent {
  return {
    Details: {
      ContactData: { CustomerEndpoint: address ? { Address: address, Type: 'TELEPHONE_NUMBER' } : undefined },
      Parameters: {},
    },
    Name: 'ContactFlowEvent',
  } as unknown as ConnectContactFlowEvent;
}

beforeEach(() => {
  mockSend.mockReset();
  mockSend.mockResolvedValue({});
});

describe('handler', () => {
  it('returns a flat string map with the top 3 vanity numbers', async () => {
    const res = await handler(connectEvent('+18003569377'));
    expect(res.vanity1).toBe('1-800-FLOWERS');
    expect(typeof res.count).toBe('string');
    expect(res.callerNumber).toBe('+18003569377');
  });

  it('upserts the caller record via UpdateItem exactly once', async () => {
    await handler(connectEvent('+18003569377'));
    expect(mockSend).toHaveBeenCalledTimes(1);
    const input = mockSend.mock.calls[0][0].input;
    expect(input.Key.callerNumber).toBe('+18003569377');
    expect(input.ExpressionAttributeValues[':rt']).toBe('CALL');
    expect(Array.isArray(input.ExpressionAttributeValues[':v'])).toBe(true);
    expect(input.UpdateExpression).toContain('callCount');
    expect(input.UpdateExpression).toContain('firstSeenAt');
  });

  it('still returns vanity numbers when the DynamoDB write fails', async () => {
    mockSend.mockRejectedValueOnce(new Error('DDB down'));
    const res = await handler(connectEvent('+18003569377'));
    expect(res.vanity1).toBe('1-800-FLOWERS');
  });

  it('returns empty strings and the 0-options apology when no word matches', async () => {
    const res = await handler(connectEvent('+18001110000'));
    expect(res.callerNumber).toBe('+18001110000');
    expect(res.vanity1).toBe('');
    expect(res.vanity2).toBe('');
    expect(res.vanity3).toBe('');
    expect(res.count).toBe('0');
    expect(res.vanitySpeech).toBe(
      'Sorry, we could not find any vanity numbers for your phone number. Goodbye.',
    );
  });

  it('upserts an empty record when no vanity numbers are found', async () => {
    await handler(connectEvent('+18001110000'));
    expect(mockSend).toHaveBeenCalledTimes(1);
    const input = mockSend.mock.calls[0][0].input;
    expect(input.Key.callerNumber).toBe('+18001110000');
    expect(input.ExpressionAttributeValues[':v']).toEqual([]);
  });

  it('handles a withheld caller id gracefully', async () => {
    const res = await handler(connectEvent(null));
    expect(res.count).toBe('0');
    expect(res.vanity1).toBe('');
    // Zero options still produces a graceful spoken apology, not an empty prompt.
    expect(res.vanitySpeech).toBe(
      'Sorry, we could not find any vanity numbers for your phone number. Goodbye.',
    );
    expect(mockSend).not.toHaveBeenCalled();
  });

  it('accepts a direct invocation via Details.Parameters.phoneNumber', async () => {
    const event = {
      Details: { ContactData: {}, Parameters: { phoneNumber: '8003569377' } },
    } as unknown as ConnectContactFlowEvent;
    const res = await handler(event);
    expect(res.vanity1).toBe('800-FLOWERS');
  });
});
