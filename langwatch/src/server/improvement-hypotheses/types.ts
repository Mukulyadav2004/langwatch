import type { Evaluation, Trace } from "~/server/tracer/types";

export const failureTaxonomyLabels = [
  "too_few_clarifying_questions",
  "too_many_clarifying_questions",
  "premature_tool_execution",
  "wrong_tool_selection",
  "weak_retrieval_grounding",
  "hallucinated_capability",
  "weak_error_recovery",
  "excessive_reasoning_or_latency",
  "shallow_final_answer",
] as const;

export type FailureTaxonomyLabel = (typeof failureTaxonomyLabels)[number];

export type FailureSeverity = "low" | "medium" | "high";
export type RecommendationConfidence = "low" | "medium" | "high";
export type PatternSourceType = "curated_repo" | "paper" | "playbook";
export type InterventionType = "prompt" | "policy" | "architecture" | "eval";

export type TraceWithEvaluations = Trace & {
  evaluations?: Evaluation[];
};

export type ImprovementHypothesisPattern = {
  id: string;
  title: string;
  summary: string;
  implementationSummary: string;
  sourceType: PatternSourceType;
  sourceName: string;
  problemTags: FailureTaxonomyLabel[];
  interventionTypes: InterventionType[];
  requiredSignals?: string[];
  tradeoffs: string[];
  suggestedEval: {
    name: string;
    metric: string;
    successCriteria: string;
  };
  evidenceStrength: number;
};

export type TraceDiagnostic = {
  traceId: string;
  labels: FailureTaxonomyLabel[];
  signalTags: string[];
  signalDetails: string[];
  averageEvaluationScore: number | null;
  negativeFeedbackCount: number;
};

export type ImprovementHypothesis = {
  id: string;
  title: string;
  rationale: string;
  implementationSummary: string;
  confidence: RecommendationConfidence;
  interventionTypes: InterventionType[];
  tradeoffs: string[];
  suggestedEval: ImprovementHypothesisPattern["suggestedEval"];
  supportingPattern: {
    id: string;
    sourceType: PatternSourceType;
    sourceName: string;
  };
};

export type FailureCluster = {
  label: FailureTaxonomyLabel;
  title: string;
  description: string;
  severity: FailureSeverity;
  supportingTraceIds: string[];
  evidence: {
    traceCount: number;
    averageEvaluationScore: number | null;
    negativeFeedbackCount: number;
    recurringSignals: string[];
  };
  hypotheses: ImprovementHypothesis[];
};

export type ImprovementHypothesesSummary = {
  tracesAnalyzed: number;
  clustersGenerated: number;
  negativeFeedbackCount: number;
  lowScoreEvaluationCount: number;
};

export type ImprovementHypothesesResult = {
  generatedAt: number;
  summary: ImprovementHypothesesSummary;
  clusters: FailureCluster[];
};

export type ImprovementHypothesesOptions = {
  maxHypothesesPerCluster: number;
  minClusterSize: number;
  evaluationScoreThreshold: number;
};
