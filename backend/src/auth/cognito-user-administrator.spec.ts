import {
  AdminDeleteUserCommand,
  ListUsersCommand,
  type CognitoIdentityProviderClient,
} from '@aws-sdk/client-cognito-identity-provider';
import type { CognitoConfiguration } from './cognito.config';
import { AwsCognitoUserAdministrator } from './cognito-user-administrator';

const configuration: CognitoConfiguration = {
  awsRegion: 'us-east-1',
  userPoolId: 'us-east-1_ABC123',
  appClientId: 'client-id',
};
const sub = '4f8c2a1e-6b7d-4c3a-8e9f-1a2b3c4d5e6f';

describe('AwsCognitoUserAdministrator', () => {
  const send = jest.fn<Promise<unknown>, [unknown]>();
  let administrator: AwsCognitoUserAdministrator;

  beforeEach(() => {
    jest.clearAllMocks();
    administrator = new AwsCognitoUserAdministrator(configuration, {
      send,
    } as unknown as CognitoIdentityProviderClient);
  });

  it('resolves the subject to its username and deletes that user', async () => {
    send
      .mockResolvedValueOnce({ Users: [{ Username: 'Google_1234' }] })
      .mockResolvedValueOnce({});

    await administrator.deleteUserBySub(sub);

    const listing = send.mock.calls[0][0] as ListUsersCommand;
    const deletion = send.mock.calls[1][0] as AdminDeleteUserCommand;
    expect(listing).toBeInstanceOf(ListUsersCommand);
    expect(listing.input).toEqual({
      UserPoolId: 'us-east-1_ABC123',
      Filter: `sub = "${sub}"`,
      Limit: 1,
    });
    expect(deletion).toBeInstanceOf(AdminDeleteUserCommand);
    expect(deletion.input).toEqual({
      UserPoolId: 'us-east-1_ABC123',
      Username: 'Google_1234',
    });
  });

  it('treats an already-deleted user as success', async () => {
    send.mockResolvedValueOnce({ Users: [] });

    await expect(administrator.deleteUserBySub(sub)).resolves.toBeUndefined();
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('treats a listing without a user record as already deleted', async () => {
    send.mockResolvedValueOnce({});

    await expect(administrator.deleteUserBySub(sub)).resolves.toBeUndefined();
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('rejects a subject that is not a UUID before calling Cognito', async () => {
    await expect(
      administrator.deleteUserBySub('x" OR sub != "y'),
    ).rejects.toThrow('Cognito subject must be a UUID');
    expect(send).not.toHaveBeenCalled();
  });

  it('propagates Cognito failures so the request can be retried', async () => {
    send.mockRejectedValueOnce(new Error('Throttled'));

    await expect(administrator.deleteUserBySub(sub)).rejects.toThrow(
      'Throttled',
    );
  });
});
