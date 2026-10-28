import { Module } from '@nestjs/common';

import { JobIdModule } from '../common/job-id.module.js';
import { AgentArtifactController } from './agent-artifact.controller.js';
import { AgentArtifactService } from './agent-artifact.service.js';

@Module({
  imports: [JobIdModule],
  controllers: [AgentArtifactController],
  providers: [AgentArtifactService],
})
export class AgentArtifactModule {}
