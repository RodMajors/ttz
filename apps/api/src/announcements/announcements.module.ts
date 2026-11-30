import { Module } from "@nestjs/common";
import { AnnouncementsController } from "./controller/announcements.controller";
import { AnnouncementsService } from "./service/announcements.service";

@Module({ controllers: [AnnouncementsController], providers: [AnnouncementsService] })
export class AnnouncementsModule {}
