import { Module } from "@nestjs/common";
import { DatabaseModule } from "../database/database.module";
import { PublicController, SiteSettingsController } from "./public.controller";
import { PublicService } from "./public.service";

@Module({
  imports: [DatabaseModule],
  controllers: [PublicController, SiteSettingsController],
  providers: [PublicService],
})
export class PublicModule {}
