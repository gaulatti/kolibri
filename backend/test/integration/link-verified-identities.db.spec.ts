// Integration test: the identity migration (1785600000005) against a real,
// disposable PostgreSQL. Not run by any workflow; it is recorded for the owner.
//
// Requires: KOLIBRI_TEST_DATABASE_URL (a disposable database that may be migrated).
import { DataSource } from 'typeorm';
import { loadDatabaseOptions } from '../../src/persistence/database.config';

const databaseUrl = process.env.KOLIBRI_TEST_DATABASE_URL;

if (!databaseUrl) {
  throw new Error(
    'link-verified-identities.db.spec requires KOLIBRI_TEST_DATABASE_URL',
  );
}

describe('verified-identity migration (integration)', () => {
  jest.setTimeout(120_000);

  let dataSource: DataSource;

  beforeAll(async () => {
    const url = new URL(databaseUrl);
    dataSource = new DataSource(
      loadDatabaseOptions({
        DATABASE_HOST: url.hostname,
        DATABASE_PORT: url.port || '5432',
        DATABASE_NAME: decodeURIComponent(url.pathname.slice(1)),
        DATABASE_USER: decodeURIComponent(url.username),
        DATABASE_PASSWORD: decodeURIComponent(url.password),
        DATABASE_SSL: 'false',
      }),
    );
    await dataSource.initialize();
    await dataSource.runMigrations();
  });

  afterAll(async () => {
    await dataSource?.destroy();
  });

  async function insertUser(cognitoSub: string, email: string | null) {
    const [row] = (await dataSource.query(
      `INSERT INTO "user_references" ("cognito_sub", "email") VALUES ($1, $2) RETURNING "id"`,
      [cognitoSub, email],
    )) as { id: string }[];
    return row.id;
  }

  it('lets many rows have no email, and holds each verified email in at most one row', async () => {
    await insertUser(`null-a-${Date.now()}`, null);
    await insertUser(`null-b-${Date.now()}`, null);
    const email = `owner-${Date.now()}@example.test`;
    await insertUser(`verified-${Date.now()}`, email);

    await expect(
      insertUser(`second-${Date.now()}`, email),
    ).rejects.toMatchObject({ code: '23505' });
  });

  it('keeps one identity per Cognito subject and removes it with its user row', async () => {
    const userId = await insertUser(`owner-sub-${Date.now()}`, null);
    const subject = `gaulatti-sub-${Date.now()}`;
    await dataSource.query(
      `INSERT INTO "user_identities" ("user_reference_id", "cognito_sub") VALUES ($1, $2)`,
      [userId, subject],
    );

    await expect(
      dataSource.query(
        `INSERT INTO "user_identities" ("user_reference_id", "cognito_sub") VALUES ($1, $2)`,
        [userId, subject],
      ),
    ).rejects.toMatchObject({ code: '23505' });

    await dataSource.query(`DELETE FROM "user_references" WHERE "id" = $1`, [
      userId,
    ]);
    const remaining = (await dataSource.query(
      `SELECT count(*)::int AS count FROM "user_identities" WHERE "cognito_sub" = $1`,
      [subject],
    )) as { count: number }[];
    expect(remaining[0].count).toBe(0);
  });

  it('reverts cleanly and re-applies', async () => {
    await dataSource.undoLastMigration();
    const columns = (await dataSource.query(
      `SELECT column_name FROM information_schema.columns WHERE table_name = 'user_references' AND column_name = 'email'`,
    )) as unknown[];
    expect(columns).toHaveLength(0);

    await dataSource.runMigrations();
    const restored = (await dataSource.query(
      `SELECT column_name FROM information_schema.columns WHERE table_name = 'user_references' AND column_name = 'email'`,
    )) as unknown[];
    expect(restored).toHaveLength(1);
  });
});
