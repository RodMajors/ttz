import { Module } from "@nestjs/common";
import { DatabaseModule } from "../database/database.module";
import { AnnouncementsController } from "./controller/announcements.controller";
import { AnnouncementsService } from "./service/announcements.service";

@Module({ imports: [DatabaseModule], controllers: [AnnouncementsController], providers: [AnnouncementsService] })
export class AnnouncementsModule {}
