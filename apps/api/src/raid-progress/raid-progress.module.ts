import { Module } from "@nestjs/common";
import { DatabaseModule } from "../database/database.module";
import { RaidProgressController } from "./raid-progress.controller";
import { RaidProgressQueue } from "./raid-progress.queue";
import { RaidProgressService } from "./raid-progress.service";

@Module({
  imports: [DatabaseModule],
  controllers: [RaidProgressController],
  providers: [RaidProgressQueue, RaidProgressService],
  exports: [RaidProgressService],
})
export class RaidProgressModule {}
