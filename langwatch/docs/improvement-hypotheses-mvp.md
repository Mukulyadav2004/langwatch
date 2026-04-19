# Improvement Hypotheses MVP

This MVP adds a first backend slice for the `Improvement Hypotheses` feature we designed.

## What it does

- analyzes project traces and attached evaluations
- uses lightweight heuristics to detect recurring failure modes
- clusters traces by failure taxonomy label
- ranks seeded improvement patterns
- returns evidence-backed hypotheses that teams can review before implementing changes

## First API shape

`POST /api/traces/hypotheses`

Request body:

```json
{
  "traceIds": ["trace-1", "trace-2"],
  "maxHypothesesPerCluster": 3,
  "minClusterSize": 1,
  "evaluationScoreThreshold": 0.6
}
```

Or:

```json
{
  "startDate": 1735689600000,
  "endDate": 1735776000000,
  "pageSize": 50
}
```

Response highlights:

- `summary`
- `clusters[]`
- `clusters[].evidence`
- `clusters[].hypotheses[]`

## Current taxonomy

- `too_few_clarifying_questions`
- `too_many_clarifying_questions`
- `premature_tool_execution`
- `wrong_tool_selection`
- `weak_retrieval_grounding`
- `hallucinated_capability`
- `weak_error_recovery`
- `excessive_reasoning_or_latency`
- `shallow_final_answer`

## MVP limitations

- uses heuristic rules rather than learned root-cause analysis
- uses a seeded pattern library rather than dynamic repo or paper retrieval
- does not yet create experiments or requirements automatically
- does not yet have a dedicated UI surface

## Why this is still valuable

It proves the core product loop inside LangWatch:

1. observe bad traces
2. classify the failure
3. suggest improvement hypotheses
4. attach evidence and tradeoffs
5. keep humans in control
