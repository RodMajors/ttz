import { Module } from "@nestjs/common";
import { DatabaseModule } from "../database/database.module";
import { PositioningController } from "./controller/positioning.controller";
import { PositioningMapController } from "./controller/positioning-map.controller";
import { PositioningService } from "./service/positioning.service";
import { PositioningMapSyncQueue } from "./service/positioning-map-sync.queue";
import { PositioningMapSyncService } from "./service/positioning-map-sync.service";

/** 单帧站位工作台 API 模块。 */
@Module({
  imports: [DatabaseModule],
  controllers: [PositioningController, PositioningMapController],
  providers: [PositioningService, PositioningMapSyncQueue, PositioningMapSyncService],
})
export class PositioningModule {}
