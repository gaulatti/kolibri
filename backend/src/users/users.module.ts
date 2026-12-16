import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from '../auth/auth.module';
import { DesignSystem, UserReference } from '../persistence/entities';
import { SecretsModule } from '../secrets/secrets.module';
import { StorageModule } from '../storage/storage.module';
import { UsersController } from './users.controller';
import { UsersService } from './users.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([UserReference, DesignSystem]),
    AuthModule,
    SecretsModule,
    StorageModule,
  ],
  controllers: [UsersController],
  providers: [UsersService],
})
export class UsersModule {}
