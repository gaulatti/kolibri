import { GetUserCommand } from '@aws-sdk/client-cognito-identity-provider';
import { AwsCognitoVerifiedEmailReader } from './cognito-verified-email';

function attributes(...entries: [string, string][]) {
  return { UserAttributes: entries.map(([Name, Value]) => ({ Name, Value })) };
}

describe('AwsCognitoVerifiedEmailReader', () => {
  const send = jest.fn();
  const reader = new AwsCognitoVerifiedEmailReader({ send });

  beforeEach(() => {
    jest.resetAllMocks();
  });

  it('reads the user with the access token and returns the lowercased verified email', async () => {
    send.mockResolvedValue(
      attributes(['email', ' Owner@Example.test '], ['email_verified', 'true']),
    );

    await expect(reader.read('access-token')).resolves.toBe(
      'owner@example.test',
    );
    const [command] = send.mock.calls[0] as [GetUserCommand];
    expect(command).toBeInstanceOf(GetUserCommand);
    expect(command.input).toEqual({ AccessToken: 'access-token' });
  });

  it('returns nothing for an email that Cognito reports as unverified', async () => {
    send.mockResolvedValue(
      attributes(['email', 'owner@example.test'], ['email_verified', 'false']),
    );

    await expect(reader.read('access-token')).resolves.toBeUndefined();
  });

  it('returns nothing when the verified flag is missing', async () => {
    send.mockResolvedValue(attributes(['email', 'owner@example.test']));

    await expect(reader.read('access-token')).resolves.toBeUndefined();
  });

  it('returns nothing when the email is missing or blank', async () => {
    send.mockResolvedValueOnce(attributes(['email_verified', 'true']));
    await expect(reader.read('access-token')).resolves.toBeUndefined();

    send.mockResolvedValueOnce(
      attributes(['email', '  '], ['email_verified', 'true']),
    );
    await expect(reader.read('access-token')).resolves.toBeUndefined();
  });

  it('returns nothing when the response carries no attributes', async () => {
    send.mockResolvedValue({});

    await expect(reader.read('access-token')).resolves.toBeUndefined();
  });

  it('fails closed when the call fails, for example without the admin scope', async () => {
    send.mockRejectedValue(new Error('NotAuthorizedException: scope'));

    await expect(reader.read('access-token')).resolves.toBeUndefined();
  });
});
