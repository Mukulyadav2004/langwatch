import { describe, expect, it } from "vitest";
import { ImprovementHypothesesService } from "../improvement-hypotheses.service";
import type { TraceWithEvaluations } from "../types";

const makeTrace = (
  overrides: Partial<TraceWithEvaluations>,
): TraceWithEvaluations => ({
  trace_id: "trace-1",
  project_id: "project-1",
  metadata: {},
  timestamps: {
    started_at: 0,
    inserted_at: 0,
    updated_at: 60_000,
  },
  input: {
    value:
      "What is the best way to improve gateway quality or should we replace it?",
  },
  output: {
    value: "We should use the gateway tool now.",
  },
  spans: [
    {
      span_id: "span-1",
      trace_id: "trace-1",
      type: "tool",
      name: "gateway_lookup",
      timestamps: {
        started_at: 1_000,
        finished_at: 2_000,
      },
    },
  ],
  events: [
    {
      event_id: "event-1",
      event_type: "thumbs_up_down",
      project_id: "project-1",
      metrics: { vote: -1 },
      event_details: { feedback: "Agent jumped into a tool call too fast." },
      trace_id: "trace-1",
      timestamps: {
        started_at: 3_000,
        inserted_at: 3_000,
        updated_at: 3_000,
      },
    },
  ],
  evaluations: [
    {
      evaluation_id: "eval-1",
      evaluator_id: "evaluator-1",
      name: "tool_choice_quality",
      status: "processed",
      score: 0.2,
      passed: false,
      timestamps: {
        started_at: 3_000,
        finished_at: 3_100,
      },
    },
  ],
  ...overrides,
});

describe("ImprovementHypothesesService", () => {
  it("clusters ambiguous tool-first traces into actionable hypotheses", () => {
    const service = new ImprovementHypothesesService();
    const result = service.generate([makeTrace({})], {
      maxHypothesesPerCluster: 2,
    });

    expect(result.summary.tracesAnalyzed).toBe(1);
    expect(result.clusters.length).toBeGreaterThan(0);
    expect(result.clusters.map((cluster) => cluster.label)).toContain(
      "too_few_clarifying_questions",
    );
    expect(result.clusters[0]?.hypotheses.length).toBeGreaterThan(0);
  });

  it("identifies weak retrieval grounding when retrieval has no contexts", () => {
    const service = new ImprovementHypothesesService();
    const result = service.generate([
      makeTrace({
        trace_id: "trace-rag",
        spans: [
          {
            span_id: "span-rag",
            trace_id: "trace-rag",
            type: "rag",
            contexts: [],
            timestamps: {
              started_at: 1_000,
              finished_at: 2_000,
            },
          },
        ],
        evaluations: [
          {
            evaluation_id: "eval-ground",
            evaluator_id: "evaluator-ground",
            name: "groundedness",
            status: "processed",
            score: 0.3,
            passed: false,
            timestamps: {
              started_at: 3_000,
              finished_at: 3_100,
            },
          },
        ],
      }),
    ]);

    expect(result.clusters.map((cluster) => cluster.label)).toContain(
      "weak_retrieval_grounding",
    );
  });
});
