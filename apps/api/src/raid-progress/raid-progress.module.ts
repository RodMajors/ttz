import { Module } from "@nestjs/common";
import { GuildMediaStorageService } from "../common/guild-media-storage.service";
import { DatabaseModule } from "../database/database.module";
import { RaidKillHighlightController } from "./raid-kill-highlight.controller";
import { RaidKillHighlightService } from "./raid-kill-highlight.service";
import { RaidProgressController } from "./raid-progress.controller";
import { RaidProgressQueue } from "./raid-progress.queue";
import { RaidProgressService } from "./raid-progress.service";

@Module({
  imports: [DatabaseModule],
  controllers: [RaidProgressController, RaidKillHighlightController],
  providers: [RaidProgressQueue, RaidProgressService, RaidKillHighlightService, GuildMediaStorageService],
  exports: [RaidProgressService],
})
export class RaidProgressModule {}
