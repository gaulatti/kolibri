import { PompeiiSignInService } from './pompeii-sign-in.service';
import { McpMetrics } from './mcp-metrics';
import type { UserReference } from '../persistence/entities';
import type { Repository } from 'typeorm';

describe('PompeiiSignInService', () => {
  let authorizer: { authorize: jest.Mock };
  let users: { findOne: jest.Mock; upsert: jest.Mock };
  let metrics: McpMetrics;
  let service: PompeiiSignInService;

  beforeEach(() => {
    authorizer = { authorize: jest.fn() };
    users = { findOne: jest.fn(), upsert: jest.fn() };
    metrics = new McpMetrics();
    service = new PompeiiSignInService(
      authorizer,
      users as unknown as Repository<UserReference>,
      metrics,
    );
  });

  it('maps an authorizer failure to undecidable', async () => {
    authorizer.authorize.mockRejectedValue(new Error('transport down'));
    await expect(service.signIn('token')).resolves.toEqual({
      decision: 'undecidable',
    });
  });

  it('passes deny and undecidable decisions straight through and counts them', async () => {
    authorizer.authorize.mockResolvedValueOnce({ decision: 'deny' });
    await expect(service.signIn('token')).resolves.toEqual({
      decision: 'deny',
    });
    authorizer.authorize.mockResolvedValueOnce({ decision: 'undecidable' });
    await expect(service.signIn('token')).resolves.toEqual({
      decision: 'undecidable',
    });
    expect(metrics.render()).toContain(
      'mcp_auth_decisions_total{decision="deny"} 1',
    );
  });

  it('denies an allow with a blank or oversized subject', async () => {
    authorizer.authorize.mockResolvedValueOnce({
      decision: 'allow',
      subject: '   ',
      scopes: [],
    });
    await expect(service.signIn('token')).resolves.toEqual({
      decision: 'deny',
    });
    authorizer.authorize.mockResolvedValueOnce({
      decision: 'allow',
      subject: 'x'.repeat(121),
      scopes: [],
    });
    await expect(service.signIn('token')).resolves.toEqual({
      decision: 'deny',
    });
    expect(users.findOne).not.toHaveBeenCalled();
  });

  it('resolves an existing user reference under the pompeii namespace', async () => {
    authorizer.authorize.mockResolvedValue({
      decision: 'allow',
      subject: ' alice ',
      scopes: ['kolibri:libraries:read'],
    });
    users.findOne.mockResolvedValue({
      id: 'user-1',
      cognitoSub: 'pompeii:alice',
    });
    await expect(service.signIn('token')).resolves.toEqual({
      decision: 'allow',
      user: { userReferenceId: 'user-1', cognitoSub: 'pompeii:alice' },
      scopes: ['kolibri:libraries:read'],
    });
    expect(users.findOne).toHaveBeenCalledWith({
      where: { cognitoSub: 'pompeii:alice' },
    });
    expect(users.upsert).not.toHaveBeenCalled();
  });

  it('creates the user reference when none exists yet', async () => {
    authorizer.authorize.mockResolvedValue({
      decision: 'allow',
      subject: 'bob',
      scopes: [],
    });
    users.findOne
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: 'user-2', cognitoSub: 'pompeii:bob' });
    const result = await service.signIn('token');
    expect(result).toMatchObject({
      decision: 'allow',
      user: { userReferenceId: 'user-2' },
    });
    expect(users.upsert).toHaveBeenCalledWith(
      { cognitoSub: 'pompeii:bob' },
      { conflictPaths: ['cognitoSub'], skipUpdateIfNoValuesChanged: true },
    );
  });

  it('maps a user reference that cannot be resolved to undecidable', async () => {
    authorizer.authorize.mockResolvedValue({
      decision: 'allow',
      subject: 'carol',
      scopes: [],
    });
    users.findOne.mockResolvedValue(null);
    await expect(service.signIn('token')).resolves.toEqual({
      decision: 'undecidable',
    });
  });

  it('maps a database failure during resolution to undecidable', async () => {
    authorizer.authorize.mockResolvedValue({
      decision: 'allow',
      subject: 'dave',
      scopes: [],
    });
    users.findOne.mockRejectedValue(new Error('database offline'));
    await expect(service.signIn('token')).resolves.toEqual({
      decision: 'undecidable',
    });
  });
});
