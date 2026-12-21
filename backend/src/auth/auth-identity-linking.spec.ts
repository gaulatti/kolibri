import type { Repository } from 'typeorm';
import type { KolibriMetrics } from '../metrics/kolibri-metrics';
import { UserIdentity, UserReference } from '../persistence/entities';
import { AuthService } from './auth.service';
import type { CognitoTokenVerifier } from './cognito-token-verifier';
import type { CognitoVerifiedEmailReader } from './cognito-verified-email';

const ROW_ID = '9ddf576d-fe24-4d1f-a8b6-ab121823c224';

function row(overrides: Partial<UserReference> = {}): UserReference {
  return {
    id: ROW_ID,
    cognitoSub: 'legacy-subject',
    email: null,
    createdAt: new Date('2026-08-01T00:00:00.000Z'),
    designSystems: [],
    ...overrides,
  };
}

/** A unique-index violation as TypeORM surfaces it from PostgreSQL. */
function uniqueViolation(): Error & { code: string } {
  return Object.assign(new Error('duplicate key value'), { code: '23505' });
}

describe('AuthService identity linking', () => {
  const verify = jest.fn();
  const usersFindOne = jest.fn();
  const upsert = jest.fn();
  const update = jest.fn();
  const identityFindOne = jest.fn();
  const identityInsert = jest.fn();
  const read = jest.fn();
  const recordAcceptedToken = jest.fn();

  const service = new AuthService(
    { verify } as CognitoTokenVerifier,
    { findOne: usersFindOne, upsert, update } as unknown as Repository<UserReference>,
    {
      findOne: identityFindOne,
      insert: identityInsert,
    } as unknown as Repository<UserIdentity>,
    { read } as CognitoVerifiedEmailReader,
    { recordAcceptedToken } as unknown as KolibriMetrics,
  );

  function signIn(sub: string, pool = 'gaulatti') {
    verify.mockResolvedValue({ sub, pool });
    return service.authenticate('access-token');
  }

  beforeEach(() => {
    jest.resetAllMocks();
    usersFindOne.mockResolvedValue(null);
    identityFindOne.mockResolvedValue(null);
    read.mockResolvedValue(undefined);
    upsert.mockResolvedValue(undefined);
    update.mockResolvedValue(undefined);
    identityInsert.mockResolvedValue(undefined);
  });

  describe('continuity', () => {
    it('returns the same row for a subject that already has one, and records its verified email', async () => {
      const existing = row();
      usersFindOne.mockResolvedValueOnce(existing);
      read.mockResolvedValue('owner@oxozon.io');

      await expect(signIn('legacy-subject')).resolves.toEqual({
        userReferenceId: ROW_ID,
        cognitoSub: 'legacy-subject',
        authTime: undefined,
      });
      expect(update).toHaveBeenCalledWith(
        { id: ROW_ID, email: expect.anything() },
        { email: 'owner@oxozon.io' },
      );
      expect(upsert).not.toHaveBeenCalled();
      expect(identityInsert).not.toHaveBeenCalled();
    });

    it('does not read Cognito again for a row whose email is already stored', async () => {
      usersFindOne.mockResolvedValueOnce(
        row({ email: 'owner@oxozon.io' }),
      );

      await expect(signIn('legacy-subject')).resolves.toMatchObject({
        userReferenceId: ROW_ID,
      });
      expect(read).not.toHaveBeenCalled();
      expect(update).not.toHaveBeenCalled();
    });

    it('returns the row an identity points to, without creating a new one', async () => {
      identityFindOne.mockResolvedValueOnce({
        id: 'identity-id',
        userReferenceId: ROW_ID,
        cognitoSub: 'gaulatti-subject',
        userReference: row({ email: 'owner@oxozon.io' }),
      });

      await expect(signIn('gaulatti-subject')).resolves.toMatchObject({
        userReferenceId: ROW_ID,
        cognitoSub: 'legacy-subject',
      });
      expect(identityFindOne).toHaveBeenCalledWith({
        where: { cognitoSub: 'gaulatti-subject' },
        relations: { userReference: true },
      });
      expect(usersFindOne).toHaveBeenCalledTimes(1);
      expect(upsert).not.toHaveBeenCalled();
      expect(read).not.toHaveBeenCalled();
    });

    it('records the verified email on a row reached through an identity that has none', async () => {
      identityFindOne.mockResolvedValueOnce({
        userReference: row(),
      });
      read.mockResolvedValue('owner@oxozon.io');

      await expect(signIn('gaulatti-subject')).resolves.toMatchObject({
        userReferenceId: ROW_ID,
      });
      expect(update).toHaveBeenCalledWith(
        { id: ROW_ID, email: expect.anything() },
        { email: 'owner@oxozon.io' },
      );
    });
  });

  describe('verified-email linking', () => {
    it('links a first gaulatti sign-in to the existing row with the same verified email', async () => {
      const existing = row({ email: 'owner@oxozon.io' });
      read.mockResolvedValue('owner@oxozon.io');
      usersFindOne
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce(existing);

      await expect(signIn('gaulatti-subject')).resolves.toEqual({
        userReferenceId: ROW_ID,
        cognitoSub: 'legacy-subject',
        authTime: undefined,
      });
      expect(usersFindOne).toHaveBeenLastCalledWith({
        where: { email: 'owner@oxozon.io' },
      });
      expect(identityInsert).toHaveBeenCalledWith({
        userReferenceId: ROW_ID,
        cognitoSub: 'gaulatti-subject',
      });
      expect(upsert).not.toHaveBeenCalled();
      expect(recordAcceptedToken).toHaveBeenCalledWith('gaulatti');
    });

    it('creates a row with the verified email when no row holds it', async () => {
      read.mockResolvedValue('new@oxozon.io');
      usersFindOne
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce(row({ cognitoSub: 'new-subject', email: 'new@oxozon.io' }));

      await signIn('new-subject');

      expect(upsert).toHaveBeenCalledWith(
        { cognitoSub: 'new-subject', email: 'new@oxozon.io' },
        { conflictPaths: ['cognitoSub'], skipUpdateIfNoValuesChanged: true },
      );
      expect(identityInsert).not.toHaveBeenCalled();
    });
  });

  describe('safe linking', () => {
    it('never links on an unverified email: no verified email means a new row without one', async () => {
      // GetUser reports the email unverified, so the reader returns nothing.
      read.mockResolvedValue(undefined);
      usersFindOne.mockResolvedValueOnce(null).mockResolvedValueOnce(
        row({ cognitoSub: 'unverified-subject' }),
      );

      await signIn('unverified-subject');

      expect(usersFindOne).toHaveBeenCalledTimes(2);
      expect(usersFindOne).not.toHaveBeenCalledWith({
        where: { email: expect.anything() },
      });
      expect(identityInsert).not.toHaveBeenCalled();
      expect(upsert).toHaveBeenCalledWith(
        { cognitoSub: 'unverified-subject' },
        { conflictPaths: ['cognitoSub'], skipUpdateIfNoValuesChanged: true },
      );
    });

    it('does not merge a second person: a row with another stored email is left unchanged', async () => {
      const own = row({ cognitoSub: 'person-b', email: 'b@oxozon.io' });
      usersFindOne.mockResolvedValueOnce(own);

      await expect(signIn('person-b')).resolves.toMatchObject({
        userReferenceId: ROW_ID,
      });
      expect(read).not.toHaveBeenCalled();
      expect(update).not.toHaveBeenCalled();
      expect(identityInsert).not.toHaveBeenCalled();
    });

    it('stores nothing when the verified email is already held by another row (update collision)', async () => {
      usersFindOne.mockResolvedValueOnce(row());
      read.mockResolvedValue('taken@oxozon.io');
      update.mockRejectedValue(uniqueViolation());

      await expect(signIn('legacy-subject')).resolves.toMatchObject({
        userReferenceId: ROW_ID,
      });
      expect(update).toHaveBeenCalledTimes(1);
    });

    it('treats a driver-level unique violation on update the same way', async () => {
      usersFindOne.mockResolvedValueOnce(row());
      read.mockResolvedValue('taken@oxozon.io');
      update.mockRejectedValue({ driverError: { code: '23505' } });

      await expect(signIn('legacy-subject')).resolves.toMatchObject({
        userReferenceId: ROW_ID,
      });
    });

    it('rethrows an update failure that is not a unique violation', async () => {
      usersFindOne.mockResolvedValueOnce(row());
      read.mockResolvedValue('owner@oxozon.io');
      update.mockRejectedValue(new Error('connection lost'));

      await expect(signIn('legacy-subject')).rejects.toThrow('connection lost');
    });

    it('rethrows an update failure without an error code', async () => {
      usersFindOne.mockResolvedValueOnce(row());
      read.mockResolvedValue('owner@oxozon.io');
      update.mockRejectedValue(undefined);

      await expect(signIn('legacy-subject')).rejects.toBeUndefined();
    });

    it('creates the subject without the email when the email is held elsewhere (insert collision)', async () => {
      read.mockResolvedValue('taken@oxozon.io');
      usersFindOne
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce(row({ cognitoSub: 'fresh-subject' }));
      upsert.mockRejectedValueOnce(uniqueViolation()).mockResolvedValueOnce(undefined);

      await expect(signIn('fresh-subject')).resolves.toMatchObject({
        cognitoSub: 'fresh-subject',
      });
      expect(upsert).toHaveBeenNthCalledWith(
        2,
        { cognitoSub: 'fresh-subject' },
        { conflictPaths: ['cognitoSub'], skipUpdateIfNoValuesChanged: true },
      );
    });

    it('rethrows a creation failure that is not a unique violation', async () => {
      read.mockResolvedValue('new@oxozon.io');
      usersFindOne.mockResolvedValueOnce(null).mockResolvedValueOnce(null);
      upsert.mockRejectedValue(new Error('database unavailable'));

      await expect(signIn('new-subject')).rejects.toThrow('database unavailable');
      expect(upsert).toHaveBeenCalledTimes(1);
    });

    it('keeps two different people apart when neither has a verified email', async () => {
      usersFindOne
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce(row({ cognitoSub: 'person-c' }));

      await signIn('person-c');

      expect(identityInsert).not.toHaveBeenCalled();
      expect(upsert).toHaveBeenCalledWith(
        { cognitoSub: 'person-c' },
        { conflictPaths: ['cognitoSub'], skipUpdateIfNoValuesChanged: true },
      );
    });
  });

  it('records one accepted token for the pool the token came from', async () => {
    usersFindOne.mockResolvedValueOnce(row({ email: 'owner@oxozon.io' }));

    await signIn('legacy-subject', 'legacy');

    expect(recordAcceptedToken).toHaveBeenCalledTimes(1);
    expect(recordAcceptedToken).toHaveBeenCalledWith('legacy');
  });

  it('does not record an accepted token when no user reference can be resolved', async () => {
    usersFindOne.mockResolvedValue(null);
    upsert.mockResolvedValue(undefined);

    await expect(signIn('unresolved-subject')).rejects.toThrow(
      'User reference could not be resolved',
    );
    expect(recordAcceptedToken).not.toHaveBeenCalled();
    expect(identityInsert).not.toHaveBeenCalled();
  });
});
