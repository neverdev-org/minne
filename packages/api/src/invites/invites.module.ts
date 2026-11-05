import { Module } from "@nestjs/common";
import { SequelizeModule } from "@nestjs/sequelize";
import { AuthModule } from "../auth/auth.module";
import { ConfigModule } from "../config/config.module";
import { Invite, InviteUse } from "./invite.model";
import { InvitesController } from "./invites.controller";
import { InvitesService } from "./invites.service";

@Module({
  imports: [SequelizeModule.forFeature([Invite, InviteUse]), AuthModule, ConfigModule],
  controllers: [InvitesController],
  providers: [InvitesService],
})
export class InvitesModule {}
