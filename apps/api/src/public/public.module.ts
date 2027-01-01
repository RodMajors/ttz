import { Module } from "@nestjs/common";
import { GuildMediaStorageService } from "../common/guild-media-storage.service";
import { DatabaseModule } from "../database/database.module";
import { HrContactController } from "./hr-contact.controller";
import { HrContactService } from "./hr-contact.service";
import { PublicController, SiteSettingsController, ToolDirectoryAdminController } from "./public.controller";
import { PublicService } from "./public.service";
import { ToolIconStorageService } from "./tool-icon-storage.service";

@Module({
  imports: [DatabaseModule],
  controllers: [PublicController, SiteSettingsController, ToolDirectoryAdminController, HrContactController],
  providers: [PublicService, ToolIconStorageService, GuildMediaStorageService, HrContactService],
})
export class PublicModule {}
