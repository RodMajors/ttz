import { Module } from "@nestjs/common";
import { ActivitiesController } from "./controller/activities.controller";
import { ActivitiesService } from "./service/activities.service";

@Module({ controllers: [ActivitiesController], providers: [ActivitiesService], exports: [ActivitiesService] })
export class ActivitiesModule {}
