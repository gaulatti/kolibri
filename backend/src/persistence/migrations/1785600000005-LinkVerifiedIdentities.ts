import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Re-keys users on a stable identity so a second Cognito pool reaches the same
 * row. Existing rows keep their id (and so their design systems) and get a
 * NULL email until their next authenticated request records a verified one.
 */
export class LinkVerifiedIdentities1785600000005 implements MigrationInterface {
  name = 'LinkVerifiedIdentities1785600000005';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "user_references" ADD "email" varchar(320)`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_user_references_email" ON "user_references" ("email") WHERE "email" IS NOT NULL`,
    );
    await queryRunner.query(
      `CREATE TABLE "user_identities" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "user_reference_id" uuid NOT NULL, "cognito_sub" varchar(128) NOT NULL, CONSTRAINT "PK_user_identities_id" PRIMARY KEY ("id"), CONSTRAINT "FK_user_identities_user_reference" FOREIGN KEY ("user_reference_id") REFERENCES "user_references"("id") ON DELETE CASCADE ON UPDATE NO ACTION)`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_user_identities_cognito_sub" ON "user_identities" ("cognito_sub")`,
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX "UQ_user_identities_cognito_sub"`,
    );
    await queryRunner.query(`DROP TABLE "user_identities"`);
    await queryRunner.query(`DROP INDEX "UQ_user_references_email"`);
    await queryRunner.query(`ALTER TABLE "user_references" DROP COLUMN "email"`);
  }
}
