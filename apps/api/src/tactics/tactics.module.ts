import { Module } from "@nestjs/common";
import { DatabaseModule } from "../database/database.module";
import { TacticsController } from "./tactics.controller";
import { TacticsService } from "./tactics.service";

/** 注册 Boss 预案、活动执行和笔记 API。 */
@Module({
  imports: [DatabaseModule],
  controllers: [TacticsController],
  providers: [TacticsService],
})
export class TacticsModule {}
