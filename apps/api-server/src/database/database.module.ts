import { Module, Global } from '@nestjs/common';
import { DatabaseService } from './database.service';
import { Phase2Repository } from './database.phase2';

@Global()
@Module({
  providers: [
    DatabaseService,
    {
      provide: Phase2Repository,
      useFactory: (db: DatabaseService) => new Phase2Repository(
        () => db.getPhase2State(),
        () => db.persistPhase2(),
        () => db.getPostgresRepository(),
      ),
      inject: [DatabaseService],
    },
  ],
  exports: [DatabaseService, Phase2Repository],
})
export class DatabaseModule {}
