import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import type { Observable } from 'rxjs';

import type { InitStatus, InitTask } from '@repo/local-lab-contract';
import { initAggregateState, initFocusTask, initTaskDone } from '@repo/local-lab-contract';
import { getErrorMessage } from '@repo/utils';
import { deriveInitTask, readInitTaskFacts, sortByDeclaredRank, type InitTaskFacts } from '../services/init-task-facts';
import { ProcessComposeClient } from '../services/process-compose.client';

@Injectable()
export class InitTasksService {
  private readonly log = new Logger(InitTasksService.name);

  constructor(private readonly pc: ProcessComposeClient) {}

  list(): InitTask[] {
    const socketMtimeMs = this.pc.socketMtimeMs();
    return sortByDeclaredRank(this.facts()).map((facts) => deriveInitTask(facts, socketMtimeMs));
  }

  summary(): InitStatus {
    const tasks = this.list();
    return {
      state: initAggregateState(tasks),
      total: tasks.length,
      completed: tasks.filter(initTaskDone).length,
      failed: tasks.filter((t) => t.state === 'failed').length,
      current: initFocusTask(tasks)?.label ?? null,
    };
  }

  /** `pc.taskLogFile` joins the name straight onto the log dir, so the caller-supplied name must be
   *  checked against the derived roster first — the same guard streamDatastoreLog applies. */
  streamLog(name: string): Observable<string> {
    if (!this.names().includes(name)) throw new NotFoundException(`unknown init task '${name}'`);
    return this.pc.streamTaskLog(name);
  }

  private names(): string[] {
    return this.facts().map((f) => f.name);
  }

  private facts(): InitTaskFacts[] {
    try {
      return readInitTaskFacts(this.pc.taskLogDir(), (p) => this.pc.tailFileLast(p));
    } catch (error) {
      this.log.debug(`init tasks unavailable: ${getErrorMessage(error)}`);
      return [];
    }
  }
}
