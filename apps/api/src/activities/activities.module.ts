import { Module } from "@nestjs/common";
import { DatabaseModule } from "../database/database.module";
import { ActivitiesController } from "./controller/activities.controller";
import { ActivitiesService } from "./service/activities.service";

@Module({
  imports: [DatabaseModule],
  controllers: [ActivitiesController],
  providers: [ActivitiesService],
  exports: [ActivitiesService],
})
export class ActivitiesModule {}
