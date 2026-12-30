import { Module } from "@nestjs/common";
import { DatabaseModule } from "../database/database.module";
import { PublicController, SiteSettingsController, ToolDirectoryAdminController } from "./public.controller";
import { PublicService } from "./public.service";
import { ToolIconStorageService } from "./tool-icon-storage.service";

@Module({
  imports: [DatabaseModule],
  controllers: [PublicController, SiteSettingsController, ToolDirectoryAdminController],
  providers: [PublicService, ToolIconStorageService],
})
export class PublicModule {}
