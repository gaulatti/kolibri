// Integration test: real PostgreSQL and real S3 (MinIO or LocalStack), exercised
// through the DELETE /me HTTP route. Cognito and the secrets store are external
// services and are replaced by recording fakes. Not run by any workflow.
//
// Requires: KOLIBRI_TEST_DATABASE_URL (a disposable database),
// KOLIBRI_TEST_S3_ENDPOINT and KOLIBRI_TEST_S3_BUCKET (a bucket that may be created).
import {
  CreateBucketCommand,
  ListObjectVersionsCommand,
  PutBucketVersioningCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import request from 'supertest';
import { UsersController } from '../../src/users/users.controller';
import { UsersService } from '../../src/users/users.service';
import { PERSISTENCE_ENTITIES } from '../../src/persistence/persistence.entities';
import { DesignSystem, GenerationRun, UserReference } from '../../src/persistence/entities';
import { DesignSystemSecretsService } from '../../src/secrets/design-system-secrets.service';
import { GenerationStorage } from '../../src/storage/generation-storage';
import { S3GenerationStorage } from '../../src/storage/s3-generation.storage';
import { createGlobalValidationPipe } from '../../src/common/validation/global-validation.pipe';

const databaseUrl = process.env.KOLIBRI_TEST_DATABASE_URL;
const s3Endpoint = process.env.KOLIBRI_TEST_S3_ENDPOINT;
const bucket = process.env.KOLIBRI_TEST_S3_BUCKET ?? 'kolibri-int-generation';
const prefix = 'kolibri-int';

if (!databaseUrl || !s3Endpoint) {
  throw new Error(
    'users.int.spec requires KOLIBRI_TEST_DATABASE_URL and KOLIBRI_TEST_S3_ENDPOINT',
  );
}

type Seeded = { userReferenceId: string; cognitoSub: string; runId: string };

describe('DELETE /me (integration)', () => {
  jest.setTimeout(120_000);

  let app: INestApplication;
  let dataSource: DataSource;
  let s3: S3Client;
  let storage: S3GenerationStorage;
  const cognito = { deleteUserBySub: jest.fn(async () => undefined) };
  const secrets = { deleteDesignSystemConfiguration: jest.fn(async () => undefined) };
  let caller: Seeded;
  let other: Seeded;

  async function seedUser(cognitoSub: string) {
    const users = dataSource.getRepository(UserReference);
    const designSystems = dataSource.getRepository(DesignSystem);
    const runs = dataSource.getRepository(GenerationRun);
    const user = await users.save(users.create({ cognitoSub }));
    const designSystem = await designSystems.save(
      designSystems.create({ ownerId: user.id, name: `DS ${cognitoSub}` }),
    );
    const runId = crypto.randomUUID();
    await storage.storeRawSnapshot(runId, { owner: cognitoSub });
    const stored = await storage.storePackageArtifacts(runId, 'kolibri-ui', [
      { path: 'package.json', content: '{}' },
    ]);
    await runs.save(
      runs.create({
        id: runId,
        designSystemId: designSystem.id,
        packageName: '@kolibri/ui',
        packageVersion: '1.0.0',
        artifactReference: stored.reference,
      }),
    );
    // A second write creates a noncurrent version that deletion must also remove.
    await storage.storeRawSnapshot(runId, { owner: cognitoSub, revision: 2 });
    return { userReferenceId: user.id, cognitoSub, runId };
  }

  async function objectsUnder(runId: string): Promise<number> {
    const listing = await s3.send(
      new ListObjectVersionsCommand({ Bucket: bucket, Prefix: `${prefix}/runs/${runId}/` }),
    );
    return (listing.Versions?.length ?? 0) + (listing.DeleteMarkers?.length ?? 0);
  }

  beforeAll(async () => {
    s3 = new S3Client({
      region: 'us-east-1',
      endpoint: s3Endpoint,
      forcePathStyle: true,
    });
    await s3.send(new CreateBucketCommand({ Bucket: bucket })).catch(() => undefined);
    await s3.send(
      new PutBucketVersioningCommand({
        Bucket: bucket,
        VersioningConfiguration: { Status: 'Enabled' },
      }),
    );
    storage = new S3GenerationStorage(s3, bucket, prefix, 300, jest.fn());

    dataSource = new DataSource({
      type: 'postgres',
      url: databaseUrl,
      entities: PERSISTENCE_ENTITIES,
      synchronize: true,
    });
    await dataSource.initialize();

    const service = new UsersService(
      dataSource.getRepository(UserReference),
      dataSource.getRepository(DesignSystem),
      secrets as unknown as DesignSystemSecretsService,
      storage,
      cognito,
    );
    const moduleRef = await Test.createTestingModule({
      controllers: [UsersController],
      providers: [{ provide: UsersService, useValue: service }],
    }).compile();

    app = moduleRef.createNestApplication();
    app.useGlobalPipes(createGlobalValidationPipe());
    app.use((req: { user?: unknown }, _res: unknown, next: () => void) => {
      req.user = {
        userReferenceId: caller.userReferenceId,
        cognitoSub: caller.cognitoSub,
        authTime: Math.floor(Date.now() / 1000),
      };
      next();
    });
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
    await dataSource?.destroy();
  });

  beforeEach(async () => {
    jest.clearAllMocks();
    await dataSource.synchronize(true);
    caller = await seedUser('11111111-1111-4111-8111-111111111111');
    other = await seedUser('22222222-2222-4222-8222-222222222222');
  });

  it('leaves no row or S3 object for the caller and calls Cognito delete', async () => {
    await request(app.getHttpServer())
      .delete('/me')
      .send({ confirmation: 'delete my account' })
      .expect(204);

    expect(await dataSource.getRepository(UserReference).countBy({ cognitoSub: caller.cognitoSub })).toBe(0);
    expect(await dataSource.getRepository(DesignSystem).countBy({ ownerId: caller.userReferenceId })).toBe(0);
    expect(await dataSource.getRepository(GenerationRun).countBy({ id: caller.runId })).toBe(0);
    expect(await objectsUnder(caller.runId)).toBe(0);
    expect(cognito.deleteUserBySub).toHaveBeenCalledWith(caller.cognitoSub);
  });

  it('does not touch another user data', async () => {
    await request(app.getHttpServer())
      .delete('/me')
      .send({ confirmation: 'delete my account' })
      .expect(204);

    expect(await dataSource.getRepository(UserReference).countBy({ cognitoSub: other.cognitoSub })).toBe(1);
    expect(await objectsUnder(other.runId)).toBeGreaterThan(0);
  });

  it('rejects a request without the confirmation phrase and removes nothing', async () => {
    await request(app.getHttpServer()).delete('/me').send({}).expect(400);

    expect(await dataSource.getRepository(UserReference).countBy({ cognitoSub: caller.cognitoSub })).toBe(1);
    expect(cognito.deleteUserBySub).not.toHaveBeenCalled();
  });
});
