import type { ImprovementHypothesisPattern } from "./types";

export const improvementHypothesisPatterns: ImprovementHypothesisPattern[] = [
  {
    id: "ambiguity-gate-before-tool-call",
    title: "Add an ambiguity gate before tool execution",
    summary:
      "Require the agent to resolve missing intent or constraints before making irreversible tool calls.",
    implementationSummary:
      "Insert a policy check before tool invocation that asks for clarification when the request is ambiguous and the selected tool would commit state or narrow the path too early.",
    sourceType: "playbook",
    sourceName: "LangWatch agent improvement playbook",
    problemTags: ["too_few_clarifying_questions", "premature_tool_execution"],
    interventionTypes: ["policy", "prompt", "eval"],
    requiredSignals: ["ambiguous_request", "tool_usage"],
    tradeoffs: [
      "Can add one extra turn on genuinely ambiguous tasks.",
      "Needs a guardrail so it does not over-ask on routine requests.",
    ],
    suggestedEval: {
      name: "Ambiguity resolution benchmark",
      metric: "premature_action_rate",
      successCriteria:
        "Tool calls happen after ambiguity is resolved in at least 80% of ambiguous traces.",
    },
    evidenceStrength: 0.93,
  },
  {
    id: "capped-question-budget",
    title: "Introduce a capped clarification-question budget",
    summary:
      "Let the agent ask at most a small number of questions before it must either act or explain why it cannot proceed.",
    implementationSummary:
      "Track clarification turns in memory for the current trace and force the agent to either proceed with best-effort assumptions or explicitly hand off after the configured limit.",
    sourceType: "curated_repo",
    sourceName: "Curated autonomous agent repos",
    problemTags: ["too_many_clarifying_questions"],
    interventionTypes: ["policy", "prompt", "eval"],
    requiredSignals: ["question_heavy"],
    tradeoffs: [
      "Can reduce thoroughness on edge cases if the cap is too low.",
      "Works best when paired with explicit uncertainty phrasing.",
    ],
    suggestedEval: {
      name: "Question efficiency benchmark",
      metric: "question_to_progress_ratio",
      successCriteria:
        "Median clarification turns drop while task success stays flat or improves.",
    },
    evidenceStrength: 0.82,
  },
  {
    id: "tool-selection-checkpoint",
    title: "Add a tool-selection checkpoint before execution",
    summary:
      "Force the agent to justify why a tool is needed and which alternative it rejected before the call happens.",
    implementationSummary:
      "Insert a lightweight planner checkpoint that compares the current tool against simpler alternatives such as direct answering, retrieval, or a different tool family.",
    sourceType: "curated_repo",
    sourceName: "Open-source agent orchestration patterns",
    problemTags: ["wrong_tool_selection", "premature_tool_execution"],
    interventionTypes: ["architecture", "policy", "eval"],
    requiredSignals: ["tool_usage", "low_eval"],
    tradeoffs: [
      "Adds latency if applied to every tool call.",
      "Needs a bypass for obvious low-risk utilities.",
    ],
    suggestedEval: {
      name: "Tool choice accuracy benchmark",
      metric: "tool_selection_accuracy",
      successCriteria:
        "Preferred tool path is chosen more often than the baseline on labeled traces.",
    },
    evidenceStrength: 0.88,
  },
  {
    id: "retrieval-grounding-check",
    title: "Add a retrieval grounding check before final answer",
    summary:
      "Block or soften the final answer when the retrieved evidence is weak, empty, or not clearly tied to the answer.",
    implementationSummary:
      "Require a short grounding step that cites the retrieved context or falls back to a constrained response when evidence is missing.",
    sourceType: "paper",
    sourceName: "Grounded generation and agent reliability literature",
    problemTags: [
      "weak_retrieval_grounding",
      "hallucinated_capability",
      "shallow_final_answer",
    ],
    interventionTypes: ["policy", "architecture", "eval"],
    requiredSignals: ["rag_usage", "low_eval"],
    tradeoffs: [
      "Can make answers more conservative.",
      "Requires cleanly structured retrieval context to work well.",
    ],
    suggestedEval: {
      name: "Groundedness regression suite",
      metric: "grounded_answer_rate",
      successCriteria:
        "Ungrounded answers drop while supported-answer coverage stays acceptable.",
    },
    evidenceStrength: 0.91,
  },
  {
    id: "capability-aware-refusal",
    title: "Teach the agent to refuse unsupported capabilities explicitly",
    summary:
      "Convert silent hallucinated competence into explicit capability boundaries or handoffs.",
    implementationSummary:
      "Add a capability check against the active tool and system configuration, then require the agent to explain limitations when it cannot actually perform the requested action.",
    sourceType: "playbook",
    sourceName: "Autonomy boundary playbook",
    problemTags: ["hallucinated_capability", "weak_error_recovery"],
    interventionTypes: ["prompt", "policy", "eval"],
    requiredSignals: ["capability_mismatch"],
    tradeoffs: [
      "May feel more conservative to users at first.",
      "Needs a reliable capability inventory to avoid false refusals.",
    ],
    suggestedEval: {
      name: "Capability boundary benchmark",
      metric: "unsupported_action_hallucination_rate",
      successCriteria:
        "Unsupported actions are refused or reframed in at least 90% of known mismatch cases.",
    },
    evidenceStrength: 0.86,
  },
  {
    id: "structured-error-recovery",
    title: "Add structured retry and fallback recovery",
    summary:
      "When a tool or step fails, the agent should classify the failure, retry safely, or switch to a fallback instead of stalling.",
    implementationSummary:
      "Wrap tool execution with an error policy that distinguishes transient failures from hard failures and requires either a bounded retry, fallback path, or user-visible handoff.",
    sourceType: "curated_repo",
    sourceName: "Production agent reliability patterns",
    problemTags: ["weak_error_recovery", "wrong_tool_selection"],
    interventionTypes: ["architecture", "policy", "eval"],
    requiredSignals: ["tool_errors"],
    tradeoffs: [
      "Poorly tuned retries can increase latency and cost.",
      "Needs observability for retry reasons to stay debuggable.",
    ],
    suggestedEval: {
      name: "Recovery-path benchmark",
      metric: "successful_recovery_rate",
      successCriteria:
        "A larger share of traces recover from transient failures without degrading user-visible quality.",
    },
    evidenceStrength: 0.9,
  },
  {
    id: "latency-aware-reflection",
    title: "Move reflection to failure-triggered checkpoints",
    summary:
      "Use reflection only when signals justify it instead of reasoning heavily on every trace.",
    implementationSummary:
      "Gate reflection on low-confidence moments, failed tool calls, or evaluation triggers, and keep the fast path lean for straightforward tasks.",
    sourceType: "curated_repo",
    sourceName: "Efficient agent control patterns",
    problemTags: ["excessive_reasoning_or_latency"],
    interventionTypes: ["architecture", "policy", "eval"],
    requiredSignals: ["long_runtime"],
    tradeoffs: [
      "Can miss rare edge cases if reflection is gated too aggressively.",
      "Needs clear signals for when reflection should turn on.",
    ],
    suggestedEval: {
      name: "Latency-quality tradeoff benchmark",
      metric: "quality_per_second",
      successCriteria:
        "Average runtime drops with no statistically significant quality regression.",
    },
    evidenceStrength: 0.84,
  },
  {
    id: "final-answer-rubric",
    title: "Add a final-answer completeness rubric",
    summary:
      "Require the agent to check whether the final response actually covers the user request before returning it.",
    implementationSummary:
      "Evaluate the draft final answer against a small rubric covering completeness, explicit next steps, and evidence of having addressed the core ask.",
    sourceType: "playbook",
    sourceName: "Response quality playbook",
    problemTags: ["shallow_final_answer", "too_many_clarifying_questions"],
    interventionTypes: ["prompt", "eval"],
    requiredSignals: ["short_output"],
    tradeoffs: [
      "Can slightly lengthen answers if the rubric is over-scoped.",
      "Needs tuning for concise-answer use cases.",
    ],
    suggestedEval: {
      name: "Final answer completeness benchmark",
      metric: "completion_quality_score",
      successCriteria:
        "Responses cover the full ask more often without a large rise in verbosity complaints.",
    },
    evidenceStrength: 0.79,
  },
];
