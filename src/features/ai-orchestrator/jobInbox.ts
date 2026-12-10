import type { ILlmProviderClient } from '@/features/ai-providers';
import { executeCoordinatorTool, ToolRuntimeContext } from './toolRegistry';

export type SubagentRole = 'explorer' | 'reviewer' | 'symbol-tracer';
export type SubagentJobStatus = 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';

export interface SubagentJob {
  id: string;
  role: SubagentRole;
  task: string;
  targetPath?: string;
  status: SubagentJobStatus;
  summary: string;
  findings: string;
  createdAt: number;
  completedAt?: number;
  acknowledged: boolean;
}

export interface SubagentDispatchOptions {
  role: SubagentRole;
  task: string;
  targetPath?: string;
  toolContext: ToolRuntimeContext;
  llm?: {
    client: ILlmProviderClient;
    apiKey: string;
    model: string;
    endpointUrl: string;
    singleGpuPreempt?: boolean;
  };
}

type InboxListener = (jobs: SubagentJob[]) => void;

const MAX_JOBS = 12;

/**
 * Non-blocking background worker inbox with cooperative Ollama single-GPU preemption.
 * Completed jobs remain unacknowledged until injected into the next Coordinator turn or dismissed.
 */
export class SubagentJobInbox {
  private jobs: SubagentJob[] = [];
  private controllers = new Map<string, AbortController>();
  private listeners = new Set<InboxListener>();
  private coordinatorBusy = false;
  private singleGpuPreempt = false;
  private idleWaiters: Array<() => void> = [];
  private seq = 0;

  subscribe(listener: InboxListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(): void {
    const snapshot = this.listJobs();
    for (const listener of this.listeners) {
      try {
        listener(snapshot);
      } catch {
        // Ignore subscriber error
      }
    }
  }

  listJobs(): SubagentJob[] {
    return this.jobs.map((j) => ({ ...j }));
  }

  getPendingResults(): SubagentJob[] {
    return this.jobs
      .filter((j) => j.status === 'completed' && !j.acknowledged)
      .map((j) => ({ ...j }));
  }

  setCoordinatorBusy(busy: boolean, singleGpuPreempt: boolean): void {
    this.coordinatorBusy = busy;
    this.singleGpuPreempt = singleGpuPreempt;
    if (!busy) {
      const waiters = this.idleWaiters.splice(0, this.idleWaiters.length);
      for (const resolve of waiters) resolve();
    }
  }

  private waitForGpuTurn(signal: AbortSignal): Promise<void> {
    if (!this.singleGpuPreempt || !this.coordinatorBusy) {
      return Promise.resolve();
    }
    return new Promise<void>((resolve, reject) => {
      if (signal.aborted) {
        reject(new DOMException('Subagent cancelled while waiting for GPU.', 'AbortError'));
        return;
      }
      const onIdle = () => {
        signal.removeEventListener('abort', onAbort);
        resolve();
      };
      const onAbort = () => {
        this.idleWaiters = this.idleWaiters.filter((fn) => fn !== onIdle);
        reject(new DOMException('Subagent cancelled while waiting for GPU.', 'AbortError'));
      };
      signal.addEventListener('abort', onAbort, { once: true });
      this.idleWaiters.push(onIdle);
    });
  }

  enqueue(options: SubagentDispatchOptions): SubagentJob {
    const id = `job-${++this.seq}`;
    const controller = new AbortController();
    this.controllers.set(id, controller);

    const job: SubagentJob = {
      id,
      role: options.role,
      task: options.task,
      targetPath: options.targetPath,
      status: 'queued',
      summary: 'Queued for background inspection...',
      findings: '',
      createdAt: Date.now(),
      acknowledged: false,
    };

    this.jobs = [job, ...this.jobs].slice(0, MAX_JOBS);
    this.emit();

    void this.runJob(id, options, controller.signal);
    return { ...job };
  }

  private updateJob(id: string, patch: Partial<SubagentJob>): void {
    this.jobs = this.jobs.map((j) => (j.id === id ? { ...j, ...patch } : j));
    this.emit();
  }

  private async runJob(
    id: string,
    options: SubagentDispatchOptions,
    signal: AbortSignal
  ): Promise<void> {
    try {
      await this.waitForGpuTurn(signal);
      if (signal.aborted) return;

      this.updateJob(id, {
        status: 'running',
        summary: `Running ${options.role} checks...`,
      });

      const evidence: string[] = [];

      if (options.targetPath) {
        const readRes = await executeCoordinatorTool(
          { tool: 'read_file', args: { path: options.targetPath, startLine: 1, endLine: 100 } },
          options.toolContext,
          signal
        );
        evidence.push(`${readRes.summary}:\n${readRes.output}`);
      }

      const keywords = options.task
        .split(/[^A-Za-z0-9_]+/)
        .filter((tok) => tok.length >= 3)
        .slice(0, 2);

      for (const kw of keywords) {
        if (signal.aborted) return;
        const symRes = await executeCoordinatorTool(
          { tool: 'query_symbols', args: { query: kw } },
          options.toolContext,
          signal
        );
        if (symRes.ok && !symRes.output.startsWith('No indexed')) {
          evidence.push(`${symRes.summary}:\n${symRes.output}`);
        }
        const searchRes = await executeCoordinatorTool(
          { tool: 'search_code', args: { query: kw, maxResults: 8 } },
          options.toolContext,
          signal
        );
        if (searchRes.ok && !searchRes.output.startsWith('No matches')) {
          evidence.push(`${searchRes.summary}:\n${searchRes.output}`);
        }
      }

      if (signal.aborted) return;

      let finalSummary =
        evidence.length > 0
          ? `Collected ${evidence.length} background evidence block(s).`
          : 'Completed scoped repository sweep.';
      let finalFindings = evidence.join('\n\n') || `No matching references found for "${options.task}".`;

      if (options.llm && evidence.length > 0) {
        await this.waitForGpuTurn(signal);
        if (signal.aborted) return;
        const llmRes = await options.llm.client.streamChat({
          apiKey: options.llm.apiKey,
          model: options.llm.model,
          endpointUrl: options.llm.endpointUrl,
          signal,
          maxTokens: 512,
          messages: [
            {
              role: 'system',
              content: `You are a read-only ${options.role} subagent. Summarize only factual findings with exact file:line citations from the supplied evidence in <= 6 lines.`,
            },
            {
              role: 'user',
              content: `Task: ${options.task}\n\nEvidence:\n${evidence.join('\n\n')}`,
            },
          ],
        });
        if (signal.aborted) return;
        if (llmRes.success && llmRes.content.trim()) {
          finalFindings = llmRes.content.trim();
          finalSummary = finalFindings.split('\n')[0].slice(0, 96);
        }
      }

      this.updateJob(id, {
        status: 'completed',
        summary: finalSummary,
        findings: finalFindings,
        completedAt: Date.now(),
      });
    } catch (err) {
      if (signal.aborted || (err instanceof DOMException && err.name === 'AbortError')) {
        this.updateJob(id, {
          status: 'cancelled',
          summary: 'Cancelled.',
          completedAt: Date.now(),
        });
      } else {
        this.updateJob(id, {
          status: 'failed',
          summary: err instanceof Error ? err.message : 'Subagent task failed.',
          completedAt: Date.now(),
        });
      }
    } finally {
      this.controllers.delete(id);
    }
  }

  markAcknowledged(jobIds: string[]): void {
    const idSet = new Set(jobIds);
    this.jobs = this.jobs.map((j) => (idSet.has(j.id) ? { ...j, acknowledged: true } : j));
    this.emit();
  }

  dismissJob(jobId: string): void {
    this.controllers.get(jobId)?.abort();
    this.controllers.delete(jobId);
    this.jobs = this.jobs.filter((j) => j.id !== jobId);
    this.emit();
  }

  cancelJob(jobId: string): void {
    this.controllers.get(jobId)?.abort();
  }

  cancelAll(): void {
    for (const ctrl of this.controllers.values()) {
      ctrl.abort();
    }
    this.controllers.clear();
  }
}

export function createSubagentJobInbox(): SubagentJobInbox {
  return new SubagentJobInbox();
}
