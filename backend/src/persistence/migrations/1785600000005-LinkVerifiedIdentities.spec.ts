import type { QueryRunner } from 'typeorm';
import { LinkVerifiedIdentities1785600000005 } from './1785600000005-LinkVerifiedIdentities';

describe('LinkVerifiedIdentities1785600000005', () => {
  const query = jest.fn<Promise<unknown>, [string]>();
  const runner = { query } as unknown as QueryRunner;
  const migration = new LinkVerifiedIdentities1785600000005();

  beforeEach(() => {
    query.mockReset();
    query.mockResolvedValue(undefined);
  });

  it('adds the email column, its partial unique index, and the identities table with its cascading FK', async () => {
    await migration.up(runner);

    const statements = query.mock.calls.map(([statement]) => statement);
    expect(statements).toEqual([
      'ALTER TABLE "user_references" ADD "email" varchar(320)',
      'CREATE UNIQUE INDEX "UQ_user_references_email" ON "user_references" ("email") WHERE "email" IS NOT NULL',
      expect.stringContaining('CREATE TABLE "user_identities"'),
      'CREATE UNIQUE INDEX "UQ_user_identities_cognito_sub" ON "user_identities" ("cognito_sub")',
    ]);
    expect(statements[2]).toContain(
      'CONSTRAINT "FK_user_identities_user_reference" FOREIGN KEY ("user_reference_id") REFERENCES "user_references"("id") ON DELETE CASCADE',
    );
  });

  it('reverses every change in down, in reverse order', async () => {
    await migration.down(runner);

    expect(query.mock.calls.map(([statement]) => statement)).toEqual([
      'DROP INDEX "UQ_user_identities_cognito_sub"',
      'DROP TABLE "user_identities"',
      'DROP INDEX "UQ_user_references_email"',
      'ALTER TABLE "user_references" DROP COLUMN "email"',
    ]);
  });
});
