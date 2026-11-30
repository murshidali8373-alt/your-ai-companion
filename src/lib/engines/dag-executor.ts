/**
 * Compatibility barrel for the unified DAG Execution Engine in `@/lib/agents/dag-executor`.
 */
export {
  executeTaskDag,
  executeAgentDag,
  validateAgentDag,
  createDagController,
  getDagController,
  isDagRunActive,
  skipDagSubtask,
  type DagExecutionOptions,
  type DagExecutionSummary,
  type DagController,
  type DagExecutionLocks,
  type SubtaskRunnerFn,
  type ReplanHookFn,
  type CheckpointHookFn,
} from "@/lib/agents/dag-executor";
