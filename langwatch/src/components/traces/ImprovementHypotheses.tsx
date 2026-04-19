import {
  Alert,
  Badge,
  Box,
  Heading,
  HStack,
  Separator,
  Skeleton,
  Text,
  VStack,
} from "@chakra-ui/react";
import { useOrganizationTeamProject } from "~/hooks/useOrganizationTeamProject";
import { api } from "~/utils/api";

const ConfidenceBadge = ({ value }: { value: "low" | "medium" | "high" }) => {
  const colorPalette =
    value === "high" ? "green" : value === "medium" ? "yellow" : "gray";

  return (
    <Badge colorPalette={colorPalette} variant="subtle">
      {value} confidence
    </Badge>
  );
};

const SeverityBadge = ({ value }: { value: "low" | "medium" | "high" }) => {
  const colorPalette =
    value === "high" ? "red" : value === "medium" ? "orange" : "blue";

  return (
    <Badge colorPalette={colorPalette} variant="subtle">
      {value} severity
    </Badge>
  );
};

export function ImprovementHypotheses({ traceId }: { traceId: string }) {
  const { project } = useOrganizationTeamProject();

  const hypotheses = api.traces.getImprovementHypotheses.useQuery(
    {
      projectId: project?.id ?? "",
      traceId,
      maxHypothesesPerCluster: 3,
      minClusterSize: 1,
      evaluationScoreThreshold: 0.6,
    },
    {
      enabled: !!project && !!traceId,
      staleTime: 30_000,
      refetchOnWindowFocus: false,
    },
  );

  if (hypotheses.isLoading) {
    return (
      <VStack align="stretch" gap={4}>
        <Skeleton height="80px" />
        <Skeleton height="160px" />
        <Skeleton height="160px" />
      </VStack>
    );
  }

  if (hypotheses.isError) {
    return (
      <Alert.Root status="error">
        <Alert.Indicator />
        <Alert.Content>
          We could not generate improvement hypotheses for this trace right now.
        </Alert.Content>
      </Alert.Root>
    );
  }

  if (!hypotheses.data || hypotheses.data.clusters.length === 0) {
    return (
      <Alert.Root status="info">
        <Alert.Indicator />
        <Alert.Content>
          No strong improvement hypotheses were generated for this trace yet.
        </Alert.Content>
      </Alert.Root>
    );
  }

  return (
    <VStack align="stretch" gap={4}>
      <Box
        borderWidth="1px"
        borderColor="border.emphasized"
        borderRadius="lg"
        padding={4}
        background="bg.panel"
      >
        <Heading size="sm" marginBottom={2}>
          Improvement Hypotheses Summary
        </Heading>
        <HStack wrap="wrap" gap={2}>
          <Badge colorPalette="blue" variant="subtle">
            {hypotheses.data.summary.tracesAnalyzed} trace analyzed
          </Badge>
          <Badge colorPalette="purple" variant="subtle">
            {hypotheses.data.summary.clustersGenerated} cluster
            {hypotheses.data.summary.clustersGenerated === 1 ? "" : "s"}
          </Badge>
          <Badge colorPalette="red" variant="subtle">
            {hypotheses.data.summary.negativeFeedbackCount} negative feedback
          </Badge>
          <Badge colorPalette="orange" variant="subtle">
            {hypotheses.data.summary.lowScoreEvaluationCount} low-score evals
          </Badge>
        </HStack>
      </Box>

      {hypotheses.data.clusters.map((cluster) => (
        <Box
          key={cluster.label}
          borderWidth="1px"
          borderColor="border.emphasized"
          borderRadius="lg"
          padding={5}
          background="bg.panel"
        >
          <VStack align="stretch" gap={4}>
            <VStack align="stretch" gap={2}>
              <HStack justify="space-between" align="start" wrap="wrap">
                <Heading size="md">{cluster.title}</Heading>
                <SeverityBadge value={cluster.severity} />
              </HStack>
              <Text color="fg.muted">{cluster.description}</Text>
              <HStack wrap="wrap" gap={2}>
                <Badge variant="outline">
                  {cluster.evidence.traceCount} trace(s)
                </Badge>
                {typeof cluster.evidence.averageEvaluationScore ===
                  "number" && (
                  <Badge variant="outline">
                    avg eval{" "}
                    {cluster.evidence.averageEvaluationScore.toFixed(2)}
                  </Badge>
                )}
                <Badge variant="outline">
                  {cluster.evidence.negativeFeedbackCount} negative feedback
                </Badge>
              </HStack>
            </VStack>

            {cluster.evidence.recurringSignals.length > 0 && (
              <Box>
                <Text fontWeight="semibold" marginBottom={2}>
                  Why this cluster exists
                </Text>
                <VStack align="stretch" gap={1}>
                  {cluster.evidence.recurringSignals.map((signal) => (
                    <Text key={signal} fontSize="sm" color="fg.muted">
                      - {signal}
                    </Text>
                  ))}
                </VStack>
              </Box>
            )}

            <Separator />

            <VStack align="stretch" gap={4}>
              {cluster.hypotheses.map((hypothesis) => (
                <Box
                  key={hypothesis.id}
                  borderWidth="1px"
                  borderColor="border"
                  borderRadius="md"
                  padding={4}
                  background="bg.muted"
                >
                  <VStack align="stretch" gap={3}>
                    <HStack justify="space-between" align="start" wrap="wrap">
                      <Heading size="sm">{hypothesis.title}</Heading>
                      <ConfidenceBadge value={hypothesis.confidence} />
                    </HStack>

                    <Text>{hypothesis.rationale}</Text>

                    <Box>
                      <Text fontWeight="semibold" marginBottom={1}>
                        Implementation approach
                      </Text>
                      <Text color="fg.muted">
                        {hypothesis.implementationSummary}
                      </Text>
                    </Box>

                    <Box>
                      <Text fontWeight="semibold" marginBottom={1}>
                        Suggested eval
                      </Text>
                      <Text color="fg.muted">
                        {hypothesis.suggestedEval.name}:{" "}
                        {hypothesis.suggestedEval.metric}
                      </Text>
                      <Text fontSize="sm" color="fg.subtle">
                        Success looks like:{" "}
                        {hypothesis.suggestedEval.successCriteria}
                      </Text>
                    </Box>

                    <Box>
                      <Text fontWeight="semibold" marginBottom={1}>
                        Tradeoffs
                      </Text>
                      <VStack align="stretch" gap={1}>
                        {hypothesis.tradeoffs.map((tradeoff) => (
                          <Text key={tradeoff} fontSize="sm" color="fg.muted">
                            - {tradeoff}
                          </Text>
                        ))}
                      </VStack>
                    </Box>

                    <Text fontSize="sm" color="fg.subtle">
                      Source: {hypothesis.supportingPattern.sourceName}
                    </Text>
                  </VStack>
                </Box>
              ))}
            </VStack>
          </VStack>
        </Box>
      ))}
    </VStack>
  );
}
