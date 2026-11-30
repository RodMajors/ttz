import { Module } from "@nestjs/common";
import { DatabaseModule } from "../database/database.module";
import { WarcraftLogsController } from "./warcraft-logs.controller";
import { WclAuthController } from "./wcl-auth.controller";
import { WclBindingService } from "./wcl-binding.service";
import { WclQueueService } from "./wcl-queue.service";
import { WclReportsService } from "./wcl-reports.service";

@Module({
  imports: [DatabaseModule],
  controllers: [WarcraftLogsController, WclAuthController],
  providers: [WclQueueService, WclBindingService, WclReportsService],
  exports: [WclBindingService],
})
export class WarcraftLogsModule {}
