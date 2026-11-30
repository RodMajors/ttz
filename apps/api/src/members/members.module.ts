import { Module } from "@nestjs/common";
import { DatabaseModule } from "../database/database.module";
import { WarcraftLogsModule } from "../warcraft-logs/warcraft-logs.module";
import { CharactersService } from "./characters.service";
import { MembersController } from "./members.controller";
import { MembersService } from "./members.service";

@Module({
  imports: [DatabaseModule, WarcraftLogsModule],
  controllers: [MembersController],
  providers: [CharactersService, MembersService],
})
export class MembersModule {}
