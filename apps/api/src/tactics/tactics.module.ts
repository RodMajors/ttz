import { Module } from "@nestjs/common";
import { DatabaseModule } from "../database/database.module";
import { ActivityNoteImageStorageService } from "./activity-note-image-storage.service";
import { EncounterCreatureGifStorageService } from "./encounter-creature-gif-storage.service";
import { TacticsController } from "./tactics.controller";
import { TacticsService } from "./tactics.service";

/** 注册 Boss 预案、活动执行和笔记 API。 */
@Module({
  imports: [DatabaseModule],
  controllers: [TacticsController],
  providers: [TacticsService, ActivityNoteImageStorageService, EncounterCreatureGifStorageService],
})
export class TacticsModule {}
