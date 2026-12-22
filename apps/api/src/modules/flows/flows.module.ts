import { Module } from '@nestjs/common';
import { BusinessesModule } from '../businesses/businesses.module';
import { DatabaseModule } from '../../shared/database/database.module';
import { FlowsController } from './flows.controller';
import { FlowsRepository } from './flows.repository';
import { FlowsService } from './flows.service';
import { FlowToolsService } from './flow-tools.service';
import { OttiController } from './otti.controller';
import { OttiService } from './otti.service';
import { OttiModel } from './otti-model';
import { FlowMcpController } from './flow-mcp.controller';

@Module({ imports: [BusinessesModule, DatabaseModule], controllers: [FlowsController, FlowMcpController, OttiController], providers: [FlowsRepository, FlowsService, FlowToolsService, OttiService, OttiModel], exports: [FlowsService] })
export class FlowsModule {}
