/**
 * Production-Grade Thumbnail Worker Pool
 * Manages multiple workers with priority queue and job orchestration
 * Follows existing patterns from storage manager for error handling and events
 */

import type {
  ThumbnailJob,
  ThumbnailResult,
  ThumbnailProgress,
  WorkerMessage,
  WorkerCommand,
  WorkerEvent,
  WorkerPoolConfig,
  JobTracker,
  JobStatus,
  ThumbnailPriority
} from '@alphaedit/shared/types/thumbnail';
import { createStorageError } from '@alphaedit/shared/utils/storage-utils';

/**
 * Priority queue implementation
 */
class PriorityQueue<T> {
  private items: Array<{ priority: number; item: T }> = [];

  enqueue(item: T, priority: number): void {
    const queueItem = { priority, item };
    let added = false;

    for (let i = 0; i < this.items.length; i++) {
      if (queueItem.priority > this.items[i].priority) {
        this.items.splice(i, 0, queueItem);
        added = true;
        break;
      }
    }

    if (!added) {
      this.items.push(queueItem);
    }
  }

  dequeue(): T | undefined {
    const item = this.items.shift();
    return item?.item;
  }

  remove(predicate: (item: T) => boolean): boolean {
    const index = this.items.findIndex(({ item }) => predicate(item));
    if (index >= 0) {
      this.items.splice(index, 1);
      return true;
    }
    return false;
  }

  size(): number {
    return this.items.length;
  }

  isEmpty(): boolean {
    return this.items.length === 0;
  }

  clear(): void {
    this.items = [];
  }

  // Update priority of existing job
  updatePriority(predicate: (item: T) => boolean, newPriority: number): boolean {
    const index = this.items.findIndex(({ item }) => predicate(item));
    if (index >= 0) {
      const item = this.items.splice(index, 1)[0];
      this.enqueue(item.item, newPriority);
      return true;
    }
    return false;
  }
}

/**
 * Worker instance management
 */
interface WorkerInstance {
  id: string;
  worker: Worker;
  busy: boolean;
  currentJobId?: string;
  ready: boolean;
}

/**
 * Priority mapping (higher number = higher priority)
 */
const PRIORITY_VALUES: Record<ThumbnailPriority, number> = {
  high: 3,
  medium: 2,
  low: 1
};

/**
 * Default worker pool configuration
 */
const DEFAULT_CONFIG: WorkerPoolConfig = {
  maxWorkers: Math.min(4, Math.max(1, (typeof navigator !== 'undefined' ? navigator.hardwareConcurrency : 2) || 2)),
  workerScript: '/workers/thumbnail-worker.js', // Public directory worker
  timeout: 30000, // 30 seconds
  retries: 2,
  priority: {
    high: 2,
    medium: 4,
    low: 8
  }
};

/**
 * Production-grade thumbnail worker pool
 */
export class ThumbnailWorkerPool {
  private config: WorkerPoolConfig;
  private workers: Map<string, WorkerInstance> = new Map();
  private jobQueue = new PriorityQueue<JobTracker>();
  private activeJobs: Map<string, JobTracker> = new Map();
  private completedJobs: Map<string, JobTracker> = new Map();
  private eventListeners: Map<string, ((event: any) => void)[]> = new Map();
  private isShutdown = false;
  private jobCounter = 0;

  constructor(config: Partial<WorkerPoolConfig> = {}) {
    this.config = { ...DEFAULT_CONFIG, ...config };
    this.initialize();
  }

  /**
   * Initialize worker pool
   */
  private async initialize(): Promise<void> {
    console.log(`Initializing thumbnail worker pool with ${this.config.maxWorkers} workers`);

    for (let i = 0; i < this.config.maxWorkers; i++) {
      await this.createWorker();
    }

    // Start job processing loop
    this.processJobs();
  }

  /**
   * Create a new worker instance
   */
  private async createWorker(): Promise<WorkerInstance> {
    const workerId = this.generateId();
    
    try {
      const worker = new Worker(this.config.workerScript, {
        type: 'module' // Support for ES modules
      });

      const instance: WorkerInstance = {
        id: workerId,
        worker,
        busy: false,
        ready: false
      };

      // Setup worker message handling
      worker.onmessage = (event: MessageEvent<WorkerMessage>) => {
        this.handleWorkerMessage(workerId, event.data);
      };

      worker.onerror = (error) => {
        console.error(`Worker ${workerId} error:`, error);
        this.handleWorkerError(workerId, error);
      };

      this.workers.set(workerId, instance);

      // Wait for worker to be ready
      await this.waitForWorkerReady(workerId);

      console.log(`Worker ${workerId} created and ready`);
      return instance;
    } catch (error) {
      console.error(`Failed to create worker:`, error);
      throw createStorageError(
        'WORKER_CREATION_FAILED',
        'Failed to create thumbnail worker',
        'createWorker',
        true,
        error
      );
    }
  }

  /**
   * Wait for worker ready signal
   */
  private waitForWorkerReady(workerId: string): Promise<void> {
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        reject(new Error(`Worker ${workerId} failed to initialize within timeout`));
      }, 5000);

      const checkReady = () => {
        const worker = this.workers.get(workerId);
        if (worker?.ready) {
          clearTimeout(timeout);
          resolve();
        } else {
          setTimeout(checkReady, 100);
        }
      };

      checkReady();
    });
  }

  /**
   * Handle messages from workers
   */
  private handleWorkerMessage(workerId: string, message: WorkerMessage): void {
    const worker = this.workers.get(workerId);
    if (!worker) return;

    if (message.event) {
      switch (message.event.type) {
        case 'ready':
          worker.ready = true;
          break;

        case 'job_started':
          const startedJobId = message.event.jobId;
          const startedJob = this.activeJobs.get(startedJobId);
          if (startedJob) {
            startedJob.status = 'running';
            startedJob.startTime = Date.now();
            startedJob.workerId = workerId;
            worker.busy = true;
            worker.currentJobId = startedJobId;
          }
          break;

        case 'progress':
          this.emit('progress', message.event.data);
          break;

        case 'result':
          this.handleJobResult(workerId, message.event.data);
          break;

        case 'error':
          this.handleJobError(workerId, message.event.jobId, message.event.error);
          break;

        case 'job_completed':
        case 'job_cancelled':
          this.handleJobCompleted(workerId, message.event.jobId);
          break;
      }
    }
  }

  /**
   * Handle job result from worker
   */
  private handleJobResult(workerId: string, result: ThumbnailResult): void {
    const job = this.activeJobs.get(result.jobId);
    if (!job) return;

    job.status = 'completed';
    job.endTime = Date.now();
    job.result = result;

    // Move to completed jobs
    this.completedJobs.set(result.jobId, job);
    this.activeJobs.delete(result.jobId);

    // Emit result event
    this.emit('result', result);
    this.emit('job_completed', { jobId: result.jobId, result });
  }

  /**
   * Handle job error from worker
   */
  private handleJobError(workerId: string, jobId: string, error: string): void {
    const job = this.activeJobs.get(jobId);
    if (!job) return;

    job.retryCount++;
    job.error = error;

    // Retry logic
    if (job.retryCount < this.config.retries) {
      console.warn(`Job ${jobId} failed, retrying (attempt ${job.retryCount + 1})`);
      job.status = 'queued';
      // Re-queue with same priority
      this.jobQueue.enqueue(job, PRIORITY_VALUES[job.job.priority]);
    } else {
      job.status = 'failed';
      job.endTime = Date.now();
      this.completedJobs.set(jobId, job);
      this.activeJobs.delete(jobId);

      this.emit('error', { jobId, error });
      this.emit('job_failed', { jobId, error, retryCount: job.retryCount });
    }
  }

  /**
   * Handle job completion cleanup
   */
  private handleJobCompleted(workerId: string, jobId: string): void {
    const worker = this.workers.get(workerId);
    if (worker) {
      worker.busy = false;
      worker.currentJobId = undefined;
    }

    // Trigger next job processing
    this.processJobs();
  }

  /**
   * Handle worker errors
   */
  private handleWorkerError(workerId: string, error: ErrorEvent): void {
    console.error(`Worker ${workerId} encountered an error:`, error);
    
    const worker = this.workers.get(workerId);
    if (worker?.currentJobId) {
      this.handleJobError(workerId, worker.currentJobId, 'Worker crashed');
    }

    // Restart worker if needed
    this.restartWorker(workerId);
  }

  /**
   * Restart a failed worker
   */
  private async restartWorker(workerId: string): Promise<void> {
    const oldWorker = this.workers.get(workerId);
    if (oldWorker) {
      try {
        oldWorker.worker.terminate();
      } catch (e) {
        // Ignore termination errors
      }
      this.workers.delete(workerId);
    }

    try {
      await this.createWorker();
      console.log(`Worker ${workerId} restarted`);
    } catch (error) {
      console.error(`Failed to restart worker ${workerId}:`, error);
    }
  }

  /**
   * Process jobs from queue
   */
  private processJobs(): void {
    if (this.isShutdown) return;

    // Find available workers
    const availableWorkers = Array.from(this.workers.values()).filter(
      worker => worker.ready && !worker.busy
    );

    if (availableWorkers.length === 0 || this.jobQueue.isEmpty()) {
      // Schedule next processing cycle
      setTimeout(() => this.processJobs(), 100);
      return;
    }

    // Assign jobs to available workers
    for (const worker of availableWorkers) {
      if (this.jobQueue.isEmpty()) break;

      const jobTracker = this.jobQueue.dequeue();
      if (!jobTracker) break;

      this.assignJobToWorker(worker, jobTracker);
    }

    // Schedule next processing cycle
    setTimeout(() => this.processJobs(), 10);
  }

  /**
   * Assign job to specific worker
   */
  private assignJobToWorker(worker: WorkerInstance, jobTracker: JobTracker): void {
    const command: WorkerCommand = {
      type: 'start',
      job: jobTracker.job
    };

    const message: WorkerMessage = {
      id: this.generateId(),
      command,
      timestamp: Date.now()
    };

    jobTracker.status = 'running';
    this.activeJobs.set(jobTracker.id, jobTracker);

    worker.worker.postMessage(message);
    
    // Set job timeout
    setTimeout(() => {
      if (this.activeJobs.has(jobTracker.id)) {
        this.cancelJob(jobTracker.id, 'Job timeout');
      }
    }, this.config.timeout);
  }

  /**
   * Submit new thumbnail job
   */
  public submitJob(job: ThumbnailJob): string {
    if (this.isShutdown) {
      throw new Error('Worker pool is shutting down');
    }

    const jobTracker: JobTracker = {
      id: job.id,
      job,
      status: 'queued',
      retryCount: 0
    };

    // Add to queue with priority
    const priority = PRIORITY_VALUES[job.priority];
    this.jobQueue.enqueue(jobTracker, priority);

    this.emit('job_submitted', { jobId: job.id, priority: job.priority });

    return job.id;
  }

  /**
   * Cancel job
   */
  public cancelJob(jobId: string, reason = 'Cancelled by user'): boolean {
    // Remove from queue if not started
    const removedFromQueue = this.jobQueue.remove(tracker => tracker.id === jobId);
    if (removedFromQueue) {
      this.emit('job_cancelled', { jobId, reason });
      return true;
    }

    // Cancel if running
    const activeJob = this.activeJobs.get(jobId);
    if (activeJob && activeJob.workerId) {
      const worker = this.workers.get(activeJob.workerId);
      if (worker) {
        const command: WorkerCommand = { type: 'cancel', jobId };
        const message: WorkerMessage = {
          id: this.generateId(),
          command,
          timestamp: Date.now()
        };
        
        worker.worker.postMessage(message);
        
        activeJob.status = 'cancelled';
        activeJob.endTime = Date.now();
        this.completedJobs.set(jobId, activeJob);
        this.activeJobs.delete(jobId);

        this.emit('job_cancelled', { jobId, reason });
        return true;
      }
    }

    return false;
  }

  /**
   * Update job priority
   */
  public updateJobPriority(jobId: string, newPriority: ThumbnailPriority): boolean {
    // Update in queue if not started
    const updated = this.jobQueue.updatePriority(
      tracker => tracker.id === jobId,
      PRIORITY_VALUES[newPriority]
    );

    if (updated) {
      this.emit('job_priority_updated', { jobId, newPriority });
      return true;
    }

    // Update running job's priority for future reference
    const activeJob = this.activeJobs.get(jobId);
    if (activeJob) {
      activeJob.job.priority = newPriority;
      // Notify worker about priority change (for internal optimization)
      if (activeJob.workerId) {
        const worker = this.workers.get(activeJob.workerId);
        if (worker) {
          const command: WorkerCommand = { 
            type: 'priority_change', 
            jobId, 
            newPriority 
          };
          const message: WorkerMessage = {
            id: this.generateId(),
            command,
            timestamp: Date.now()
          };
          worker.worker.postMessage(message);
        }
      }
      return true;
    }

    return false;
  }

  /**
   * Get job status
   */
  public getJobStatus(jobId: string): JobStatus | null {
    // Check active jobs
    const activeJob = this.activeJobs.get(jobId);
    if (activeJob) return activeJob.status;

    // Check completed jobs
    const completedJob = this.completedJobs.get(jobId);
    if (completedJob) return completedJob.status;

    // Check queue
    const inQueue = this.jobQueue.remove(tracker => tracker.id === jobId);
    if (inQueue) {
      // Re-add to queue since we only wanted to check
      const job = this.activeJobs.get(jobId) || this.completedJobs.get(jobId);
      if (job) {
        this.jobQueue.enqueue(job, PRIORITY_VALUES[job.job.priority]);
        return 'queued';
      }
    }

    return null;
  }

  /**
   * Get pool statistics
   */
  public getStats() {
    return {
      totalWorkers: this.workers.size,
      activeWorkers: Array.from(this.workers.values()).filter(w => w.busy).length,
      queuedJobs: this.jobQueue.size(),
      activeJobs: this.activeJobs.size,
      completedJobs: this.completedJobs.size
    };
  }

  /**
   * Event system
   */
  public on(event: string, callback: (data: any) => void): void {
    if (!this.eventListeners.has(event)) {
      this.eventListeners.set(event, []);
    }
    this.eventListeners.get(event)!.push(callback);
  }

  public off(event: string, callback: (data: any) => void): void {
    const callbacks = this.eventListeners.get(event);
    if (callbacks) {
      const index = callbacks.indexOf(callback);
      if (index >= 0) {
        callbacks.splice(index, 1);
      }
    }
  }

  private emit(event: string, data: any): void {
    const callbacks = this.eventListeners.get(event);
    if (callbacks) {
      callbacks.forEach(callback => {
        try {
          callback(data);
        } catch (error) {
          console.error(`Error in event callback for ${event}:`, error);
        }
      });
    }
  }

  /**
   * Shutdown worker pool
   */
  public async shutdown(): Promise<void> {
    this.isShutdown = true;

    // Cancel all jobs
    for (const jobId of this.activeJobs.keys()) {
      this.cancelJob(jobId, 'Pool shutdown');
    }

    // Terminate all workers
    for (const worker of this.workers.values()) {
      try {
        worker.worker.terminate();
      } catch (e) {
        // Ignore termination errors
      }
    }

    this.workers.clear();
    this.jobQueue.clear();
    this.activeJobs.clear();
    this.eventListeners.clear();

    console.log('Thumbnail worker pool shutdown complete');
  }

  /**
   * Generate unique ID
   */
  private generateId(): string {
    return `job_${++this.jobCounter}_${Date.now()}_${Math.random().toString(36).substring(2)}`;
  }
}
