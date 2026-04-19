import type { Evaluation, Event, Span } from "~/server/tracer/types";
import { extractTextFromSpanValue } from "./text-extraction";
import type {
  FailureTaxonomyLabel,
  TraceDiagnostic,
  TraceWithEvaluations,
} from "./types";

const LOW_SCORE_EVAL_THRESHOLD_DEFAULT = 0.6;

const feedbackVoteForEvent = (event: Event): number | null => {
  if (event.event_type !== "thumbs_up_down") {
    return null;
  }

  const vote = event.metrics.vote;
  return typeof vote === "number" ? vote : null;
};

const countNegativeFeedback = (events: Event[] | undefined): number => {
  return (events ?? []).filter((event) => {
    const vote = feedbackVoteForEvent(event);
    return vote !== null && vote < 0;
  }).length;
};

const averageEvaluationScore = (evaluations: Evaluation[]): number | null => {
  const scores = evaluations
    .map((evaluation) => evaluation.score)
    .filter((score): score is number => typeof score === "number");

  if (scores.length === 0) {
    return null;
  }

  const sum = scores.reduce((total, score) => total + score, 0);
  return Number((sum / scores.length).toFixed(3));
};

const countLowScoreEvaluations = (
  evaluations: Evaluation[],
  threshold: number,
): number => {
  return evaluations.filter((evaluation) => {
    if (evaluation.passed === false) {
      return true;
    }

    return typeof evaluation.score === "number" && evaluation.score < threshold;
  }).length;
};

const classifyEvaluationDrivenLabels = (
  evaluations: Evaluation[],
  threshold: number,
): {
  labels: FailureTaxonomyLabel[];
  reasons: string[];
  signalTags: string[];
} => {
  const labels = new Set<FailureTaxonomyLabel>();
  const reasons: string[] = [];
  const signalTags = new Set<string>();

  for (const evaluation of evaluations) {
    const score = evaluation.score;
    const isBad =
      evaluation.passed === false ||
      (typeof score === "number" && score < threshold);

    if (!isBad) {
      continue;
    }

    signalTags.add("low_eval");

    const name = `${evaluation.name} ${evaluation.label ?? ""}`.toLowerCase();

    if (
      name.includes("ground") ||
      name.includes("retriev") ||
      name.includes("faithful")
    ) {
      labels.add("weak_retrieval_grounding");
      reasons.push(
        `Low evaluation signal on ${evaluation.name} suggests weak grounding.`,
      );
    }

    if (
      name.includes("hallucin") ||
      name.includes("factual") ||
      name.includes("capab")
    ) {
      labels.add("hallucinated_capability");
      reasons.push(
        `Low evaluation signal on ${evaluation.name} suggests unsupported or fabricated claims.`,
      );
      signalTags.add("capability_mismatch");
    }

    if (name.includes("tool")) {
      labels.add("wrong_tool_selection");
      reasons.push(
        `Low evaluation signal on ${evaluation.name} points to weak tool choice.`,
      );
    }

    if (name.includes("complet") || name.includes("quality")) {
      labels.add("shallow_final_answer");
      reasons.push(
        `Low evaluation signal on ${evaluation.name} suggests the final answer is incomplete.`,
      );
    }
  }

  return {
    labels: [...labels],
    reasons,
    signalTags: [...signalTags],
  };
};

const isAmbiguousRequest = (trace: TraceWithEvaluations): boolean => {
  const input = trace.input?.value?.toLowerCase() ?? "";

  if (!input) {
    return false;
  }

  const ambiguityHints = [
    /\b(best|better|alternative|should|could|improve|fix|help)\b/,
    /\bunderperform|quality|refine|optimi[sz]e\b/,
    /\bor\b/,
  ];

  return ambiguityHints.filter((pattern) => pattern.test(input)).length >= 2;
};

const countQuestionLikeOutputs = (spans: Span[]): number => {
  return spans.reduce((count, span) => {
    const outputText = extractTextFromSpanValue(span.output).trim();
    if (!outputText) {
      return count;
    }

    return outputText.includes("?") ? count + 1 : count;
  }, 0);
};

const firstQuestionTimestamp = (spans: Span[]): number | null => {
  const questionSpan = [...spans]
    .filter((span) => extractTextFromSpanValue(span.output).includes("?"))
    .sort((a, b) => a.timestamps.started_at - b.timestamps.started_at)[0];

  return questionSpan?.timestamps.started_at ?? null;
};

const firstToolTimestamp = (spans: Span[]): number | null => {
  const toolSpan = [...spans]
    .filter((span) => span.type === "tool")
    .sort((a, b) => a.timestamps.started_at - b.timestamps.started_at)[0];

  return toolSpan?.timestamps.started_at ?? null;
};

const ragContextCount = (trace: TraceWithEvaluations): number => {
  const traceContexts = trace.contexts?.length ?? 0;
  const spanContexts = trace.spans.reduce((count, span) => {
    if (span.type !== "rag") {
      return count;
    }

    return count + (span.contexts?.length ?? 0);
  }, 0);

  return traceContexts + spanContexts;
};

const totalRuntimeMs = (trace: TraceWithEvaluations): number => {
  return (
    trace.metrics?.total_time_ms ??
    Math.max(
      0,
      (trace.timestamps.updated_at ?? trace.timestamps.started_at) -
        trace.timestamps.started_at,
    )
  );
};

export const deriveTraceDiagnostic = (
  trace: TraceWithEvaluations,
  threshold = LOW_SCORE_EVAL_THRESHOLD_DEFAULT,
): TraceDiagnostic => {
  const labels = new Set<FailureTaxonomyLabel>();
  const signalTags = new Set<string>();
  const signalDetails: string[] = [];
  const evaluations = trace.evaluations ?? [];
  const toolSpans = trace.spans.filter((span) => span.type === "tool");
  const ragSpans = trace.spans.filter((span) => span.type === "rag");
  const toolErrorCount = toolSpans.filter((span) => span.error).length;
  const questionCount = countQuestionLikeOutputs(trace.spans);
  const averageScore = averageEvaluationScore(evaluations);
  const lowScoreCount = countLowScoreEvaluations(evaluations, threshold);
  const negativeFeedbackCount = countNegativeFeedback(trace.events);
  const outputLength = trace.output?.value?.trim().length ?? 0;
  const ambiguousRequest = isAmbiguousRequest(trace);
  const firstToolAt = firstToolTimestamp(trace.spans);
  const firstQuestionAt = firstQuestionTimestamp(trace.spans);
  const runtimeMs = totalRuntimeMs(trace);
  const contextCount = ragContextCount(trace);

  if (ambiguousRequest) {
    signalTags.add("ambiguous_request");
  }

  if (toolSpans.length > 0) {
    signalTags.add("tool_usage");
  }

  if (ragSpans.length > 0 || contextCount > 0) {
    signalTags.add("rag_usage");
  }

  if (negativeFeedbackCount > 0) {
    signalTags.add("negative_feedback");
    signalDetails.push(
      `${negativeFeedbackCount} negative feedback event(s) attached to this trace.`,
    );
  }

  if (lowScoreCount > 0) {
    signalTags.add("low_eval");
    signalDetails.push(
      `${lowScoreCount} evaluation(s) scored below the current threshold.`,
    );
  }

  const evaluationDriven = classifyEvaluationDrivenLabels(
    evaluations,
    threshold,
  );
  for (const label of evaluationDriven.labels) {
    labels.add(label);
  }
  for (const reason of evaluationDriven.reasons) {
    signalDetails.push(reason);
  }
  for (const tag of evaluationDriven.signalTags) {
    signalTags.add(tag);
  }

  if (ambiguousRequest && toolSpans.length > 0 && questionCount === 0) {
    labels.add("too_few_clarifying_questions");
    signalDetails.push(
      "The trace uses tools on an ambiguous request without asking a clarifying question.",
    );
  }

  if (
    firstToolAt !== null &&
    (firstQuestionAt === null || firstToolAt < firstQuestionAt) &&
    ambiguousRequest
  ) {
    labels.add("premature_tool_execution");
    signalDetails.push(
      "A tool call happened before the trace showed a clarifying question.",
    );
  }

  if (questionCount >= 3 && outputLength < 160) {
    labels.add("too_many_clarifying_questions");
    signalTags.add("question_heavy");
    signalDetails.push(
      "The trace spends several turns asking questions without a substantial final answer.",
    );
  }

  if (toolSpans.length > 0 && lowScoreCount > 0 && toolErrorCount === 0) {
    labels.add("wrong_tool_selection");
    signalDetails.push(
      "The trace uses tools but still scores poorly, which can indicate weak tool choice rather than pure execution failure.",
    );
  }

  if ((ragSpans.length > 0 || contextCount > 0) && contextCount === 0) {
    labels.add("weak_retrieval_grounding");
    signalDetails.push(
      "The trace indicates retrieval activity but exposes no supporting retrieval context.",
    );
  }

  if (toolErrorCount > 0 || trace.error) {
    labels.add("weak_error_recovery");
    signalTags.add("tool_errors");
    signalDetails.push(
      "The trace contains tool or top-level errors without evidence of graceful recovery.",
    );
  }

  if (runtimeMs > 45_000 || trace.spans.length >= 8) {
    labels.add("excessive_reasoning_or_latency");
    signalTags.add("long_runtime");
    signalDetails.push(
      "The trace takes many steps or too much time relative to the outcome.",
    );
  }

  if (
    outputLength > 0 &&
    outputLength < 120 &&
    (lowScoreCount > 0 || negativeFeedbackCount > 0)
  ) {
    labels.add("shallow_final_answer");
    signalTags.add("short_output");
    signalDetails.push(
      "The final answer is short relative to the negative quality signals on the trace.",
    );
  }

  return {
    traceId: trace.trace_id,
    labels: [...labels],
    signalTags: [...signalTags],
    signalDetails,
    averageEvaluationScore: averageScore,
    negativeFeedbackCount,
  };
};
