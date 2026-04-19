import { createLogger } from "../../utils/logger/server";
import { improvementHypothesisPatterns } from "./pattern-library";
import { deriveTraceDiagnostic } from "./signal-extraction";
import { failureTaxonomy } from "./taxonomy";
import type {
  FailureCluster,
  FailureSeverity,
  ImprovementHypothesesOptions,
  ImprovementHypothesesResult,
  ImprovementHypothesis,
  ImprovementHypothesisPattern,
  RecommendationConfidence,
  TraceDiagnostic,
  TraceWithEvaluations,
} from "./types";

const defaultOptions: ImprovementHypothesesOptions = {
  maxHypothesesPerCluster: 3,
  minClusterSize: 1,
  evaluationScoreThreshold: 0.6,
};

const average = (numbers: number[]): number | null => {
  if (numbers.length === 0) {
    return null;
  }

  return Number(
    (
      numbers.reduce((total, value) => total + value, 0) / numbers.length
    ).toFixed(3),
  );
};

const severityFromCluster = (
  traceCount: number,
  negativeFeedbackCount: number,
  averageEvaluationScore: number | null,
): FailureSeverity => {
  const score =
    traceCount * 2 +
    negativeFeedbackCount +
    (averageEvaluationScore !== null && averageEvaluationScore < 0.4 ? 2 : 0);

  if (score >= 5) {
    return "high";
  }

  if (score >= 3) {
    return "medium";
  }

  return "low";
};

const confidenceFromScore = (score: number): RecommendationConfidence => {
  if (score >= 4.4) {
    return "high";
  }

  if (score >= 3.2) {
    return "medium";
  }

  return "low";
};

const rankPatterns = (
  label: keyof typeof failureTaxonomy,
  recurringSignals: string[],
): ImprovementHypothesisPattern[] => {
  return improvementHypothesisPatterns
    .filter((pattern) => pattern.problemTags.includes(label))
    .map((pattern) => {
      const signalOverlap =
        pattern.requiredSignals?.filter((signal) =>
          recurringSignals.includes(signal),
        ).length ?? 0;

      const score = pattern.evidenceStrength * 3 + signalOverlap;

      return {
        pattern,
        score,
      };
    })
    .sort((left, right) => right.score - left.score)
    .map((entry) => entry.pattern);
};

const buildHypothesis = (
  label: keyof typeof failureTaxonomy,
  pattern: ImprovementHypothesisPattern,
  recurringSignals: string[],
): ImprovementHypothesis => {
  const signalOverlap =
    pattern.requiredSignals?.filter((signal) =>
      recurringSignals.includes(signal),
    ).length ?? 0;
  const rawScore = pattern.evidenceStrength * 3 + signalOverlap;

  return {
    id: `${label}:${pattern.id}`,
    title: pattern.title,
    rationale: `${failureTaxonomy[label].title} keeps appearing in this cluster. ${pattern.summary}`,
    implementationSummary: pattern.implementationSummary,
    confidence: confidenceFromScore(rawScore),
    interventionTypes: pattern.interventionTypes,
    tradeoffs: pattern.tradeoffs,
    suggestedEval: pattern.suggestedEval,
    supportingPattern: {
      id: pattern.id,
      sourceType: pattern.sourceType,
      sourceName: pattern.sourceName,
    },
  };
};

export class ImprovementHypothesesService {
  private readonly logger = createLogger(
    "langwatch:improvement-hypotheses:service",
  );

  generate(
    traces: TraceWithEvaluations[],
    options?: Partial<ImprovementHypothesesOptions>,
  ): ImprovementHypothesesResult {
    const resolvedOptions = {
      ...defaultOptions,
      ...options,
    };

    const diagnostics = traces.map((trace) =>
      deriveTraceDiagnostic(trace, resolvedOptions.evaluationScoreThreshold),
    );

    const clusters = this.buildClusters(diagnostics, resolvedOptions);
    const lowScoreEvaluationCount = traces.reduce((count, trace) => {
      return (
        count +
        (trace.evaluations ?? []).filter((evaluation) => {
          if (evaluation.passed === false) {
            return true;
          }

          return (
            typeof evaluation.score === "number" &&
            evaluation.score < resolvedOptions.evaluationScoreThreshold
          );
        }).length
      );
    }, 0);

    const negativeFeedbackCount = diagnostics.reduce(
      (count, diagnostic) => count + diagnostic.negativeFeedbackCount,
      0,
    );

    this.logger.info(
      {
        tracesAnalyzed: traces.length,
        clustersGenerated: clusters.length,
      },
      "Generated improvement hypotheses",
    );

    return {
      generatedAt: Date.now(),
      summary: {
        tracesAnalyzed: traces.length,
        clustersGenerated: clusters.length,
        negativeFeedbackCount,
        lowScoreEvaluationCount,
      },
      clusters,
    };
  }

  private buildClusters(
    diagnostics: TraceDiagnostic[],
    options: ImprovementHypothesesOptions,
  ): FailureCluster[] {
    const buckets = new Map<
      keyof typeof failureTaxonomy,
      {
        traceIds: string[];
        signalDetails: string[];
        signalTags: string[];
        evaluationScores: number[];
        negativeFeedbackCount: number;
      }
    >();

    for (const diagnostic of diagnostics) {
      for (const label of diagnostic.labels) {
        const bucket = buckets.get(label) ?? {
          traceIds: [],
          signalDetails: [],
          signalTags: [],
          evaluationScores: [],
          negativeFeedbackCount: 0,
        };

        bucket.traceIds.push(diagnostic.traceId);
        bucket.signalDetails.push(...diagnostic.signalDetails);
        bucket.signalTags.push(...diagnostic.signalTags);
        if (typeof diagnostic.averageEvaluationScore === "number") {
          bucket.evaluationScores.push(diagnostic.averageEvaluationScore);
        }
        bucket.negativeFeedbackCount += diagnostic.negativeFeedbackCount;
        buckets.set(label, bucket);
      }
    }

    return [...buckets.entries()]
      .filter(([, bucket]) => bucket.traceIds.length >= options.minClusterSize)
      .map(([label, bucket]) => {
        const recurringSignals = [...new Set(bucket.signalTags)];
        const topSignalDetails = [...new Set(bucket.signalDetails)].slice(0, 3);
        const averageEvaluationScore = average(bucket.evaluationScores);
        const rankedPatterns = rankPatterns(label, recurringSignals).slice(
          0,
          options.maxHypothesesPerCluster,
        );

        return {
          label,
          title: failureTaxonomy[label].title,
          description: failureTaxonomy[label].description,
          severity: severityFromCluster(
            bucket.traceIds.length,
            bucket.negativeFeedbackCount,
            averageEvaluationScore,
          ),
          supportingTraceIds: bucket.traceIds,
          evidence: {
            traceCount: bucket.traceIds.length,
            averageEvaluationScore,
            negativeFeedbackCount: bucket.negativeFeedbackCount,
            recurringSignals: topSignalDetails,
          },
          hypotheses: rankedPatterns.map((pattern) =>
            buildHypothesis(label, pattern, recurringSignals),
          ),
        } satisfies FailureCluster;
      })
      .sort((left, right) => {
        const severityOrder = { high: 3, medium: 2, low: 1 };
        return severityOrder[right.severity] - severityOrder[left.severity];
      });
  }
}
