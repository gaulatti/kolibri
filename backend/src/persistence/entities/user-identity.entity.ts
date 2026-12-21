import type { Relation } from 'typeorm';
import {
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { UserReference } from './user-reference.entity';

/**
 * Another Cognito subject (a sub from a second pool) that signs in as an
 * existing user reference. Each subject maps to at most one row.
 */
@Entity({ name: 'user_identities' })
@Index('UQ_user_identities_cognito_sub', ['cognitoSub'], { unique: true })
export class UserIdentity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'user_reference_id', type: 'uuid' })
  userReferenceId!: string;

  @ManyToOne(() => UserReference, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'user_reference_id',
    foreignKeyConstraintName: 'FK_user_identities_user_reference',
  })
  userReference!: Relation<UserReference>;

  @Column({ name: 'cognito_sub', type: 'varchar', length: 128 })
  cognitoSub!: string;
}
