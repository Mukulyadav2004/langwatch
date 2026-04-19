import type {
  ChatMessage,
  ChatRichContent,
  SpanInputOutput,
} from "~/server/tracer/types";

const textFromRichContent = (content: ChatRichContent): string => {
  if ("text" in content && typeof content.text === "string") {
    return content.text;
  }

  if ("content" in content && typeof content.content === "string") {
    return content.content;
  }

  if ("image_url" in content && typeof content.image_url?.url === "string") {
    return content.image_url.url;
  }

  if ("result" in content && content.result !== undefined) {
    try {
      return JSON.stringify(content.result);
    } catch {
      return String(content.result);
    }
  }

  if ("args" in content && typeof content.args === "string") {
    return content.args;
  }

  return "";
};

const textFromMessage = (message: ChatMessage): string => {
  const content = message.content ?? message.parts;

  if (typeof content === "string") {
    return content;
  }

  if (Array.isArray(content)) {
    return content.map(textFromRichContent).join(" ");
  }

  if (typeof message.reasoning_content === "string") {
    return message.reasoning_content;
  }

  return "";
};

const textFromJson = (value: unknown): string => {
  if (typeof value === "string") {
    return value;
  }

  if (!value || typeof value !== "object") {
    return "";
  }

  const json = value as Record<string, unknown>;
  const candidateKeys = [
    "text",
    "input",
    "output",
    "answer",
    "message",
    "question",
    "query",
    "prompt",
    "content",
  ];

  for (const key of candidateKeys) {
    const candidate = json[key];
    if (typeof candidate === "string" && candidate.length > 0) {
      return candidate;
    }
  }

  if (
    Array.isArray(json.messages) &&
    typeof json.messages.at(-1) === "object" &&
    json.messages.at(-1) !== null
  ) {
    const lastMessage = json.messages.at(-1) as Record<string, unknown>;
    if (typeof lastMessage.content === "string") {
      return lastMessage.content;
    }
  }

  try {
    return JSON.stringify(value);
  } catch {
    return "";
  }
};

export const extractTextFromSpanValue = (
  value?: SpanInputOutput | null,
): string => {
  if (!value) {
    return "";
  }

  switch (value.type) {
    case "text":
    case "raw":
      return value.value;
    case "chat_messages":
      return value.value.map(textFromMessage).join("\n");
    case "json":
      return textFromJson(value.value);
    case "list":
      return value.value.map(extractTextFromSpanValue).join("\n");
    case "guardrail_result":
    case "evaluation_result":
      return value.value.details ?? value.value.label ?? "";
    default:
      return "";
  }
};
