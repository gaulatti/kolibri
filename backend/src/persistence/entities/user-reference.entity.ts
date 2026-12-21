import type { Relation } from 'typeorm';
import {
  CreateDateColumn,
  Entity,
  Index,
  OneToMany,
  PrimaryGeneratedColumn,
  Column,
} from 'typeorm';
import { DesignSystem } from './design-system.entity';
import { DATE_COLUMN_TYPE } from './date-column-type';

@Entity({ name: 'user_references' })
@Index('UQ_user_references_cognito_sub', ['cognitoSub'], { unique: true })
// One row per verified email: a second person with the same address is never
// linked to, or merged into, an existing row.
@Index('UQ_user_references_email', ['email'], {
  unique: true,
  where: '"email" IS NOT NULL',
})
export class UserReference {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'cognito_sub', type: 'varchar', length: 128 })
  cognitoSub!: string;

  /** Lowercased verified email, recorded once Cognito reports it verified. */
  @Column({ type: 'varchar', length: 320, nullable: true })
  email!: string | null;

  @CreateDateColumn({ name: 'created_at', type: DATE_COLUMN_TYPE })
  createdAt!: Date;

  @OneToMany(() => DesignSystem, (designSystem) => designSystem.owner)
  designSystems!: Relation<DesignSystem[]>;
}
