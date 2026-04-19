import type { FailureTaxonomyLabel } from "./types";

export const failureTaxonomy: Record<
  FailureTaxonomyLabel,
  { title: string; description: string }
> = {
  too_few_clarifying_questions: {
    title: "Too few clarifying questions",
    description:
      "The agent appears to act on ambiguous requests before collecting enough missing information.",
  },
  too_many_clarifying_questions: {
    title: "Too many clarifying questions",
    description:
      "The agent burns turns on unnecessary questions instead of making progress with the context it already has.",
  },
  premature_tool_execution: {
    title: "Premature tool execution",
    description:
      "Tools are invoked before ambiguity is resolved or before the agent has formed a reliable execution plan.",
  },
  wrong_tool_selection: {
    title: "Wrong tool selection",
    description:
      "The trace suggests the agent is reaching for the wrong tool path for the task it is trying to complete.",
  },
  weak_retrieval_grounding: {
    title: "Weak retrieval grounding",
    description:
      "The agent is using retrieval poorly or grounding its answer on insufficient context.",
  },
  hallucinated_capability: {
    title: "Hallucinated capability",
    description:
      "The agent is behaving as if it can do more than the observed tools, context, or system state actually permit.",
  },
  weak_error_recovery: {
    title: "Weak error recovery",
    description:
      "The agent encounters errors but does not recover gracefully with retries, fallbacks, or explicit handoffs.",
  },
  excessive_reasoning_or_latency: {
    title: "Excessive reasoning or latency",
    description:
      "The agent uses too many steps or too much time relative to the quality of the final outcome.",
  },
  shallow_final_answer: {
    title: "Shallow final answer",
    description:
      "The final response is too thin, under-explained, or incomplete relative to the task complexity.",
  },
};
