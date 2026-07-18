type JsonPrimitive = string | number | boolean | null;
type JsonValue = JsonPrimitive | JsonValue[] | { [key: string]: JsonValue };

export type JsonSchema =
  | { type: "string"; enum?: string[] }
  | { type: "number"; minimum?: number; maximum?: number }
  | { type: "integer"; minimum?: number; maximum?: number }
  | { type: "boolean" }
  | { type: "array"; items: JsonSchema; minItems?: number; maxItems?: number }
  | {
      type: "object";
      properties: Record<string, JsonSchema>;
      required?: string[];
      additionalProperties?: boolean;
    };

export type QwenTool = {
  name: string;
  description: string;
  parameters: Extract<JsonSchema, { type: "object" }>;
};

export type QwenGatewayConfig = {
  apiKey: string;
  baseUrl: string;
  model: string;
  defaultTimeoutMs?: number;
  defaultRetries?: number;
  defaultMaxOutputTokens?: number;
  fetchImpl?: typeof fetch;
  logDecision?: (entry: QwenDecisionLogEntry) => void;
};

export type QwenMessage = {
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  toolCallId?: string;
};

export type QwenGatewayRequest<TSchema extends JsonSchema> = {
  messages: QwenMessage[];
  schema: TSchema;
  decisionSummary: string;
  tools?: QwenTool[];
  toolChoice?: "auto" | "none" | { name: string };
  temperature?: number;
  timeoutMs?: number;
  retries?: number;
  maxOutputTokens?: number;
};

export type QwenUsageMetadata = {
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number;
  estimatedCostUsd?: number;
};

export type QwenDecisionLogEntry = {
  provider: "qwen";
  model: string;
  latencyMs: number;
  usage: QwenUsageMetadata;
  decisionSummary: string;
  toolCalls: string[];
};

export type QwenGatewayResponse<TValue extends JsonValue = JsonValue> = {
  value: TValue;
  rawContent: string;
  model: string;
  latencyMs: number;
  usage: QwenUsageMetadata;
  toolCalls: QwenToolCall[];
};

export type QwenToolCall = {
  id: string;
  name: string;
  arguments: JsonValue;
};

type ChatCompletionChoice = {
  message?: {
    content?: string | null;
    tool_calls?: Array<{
      id?: string;
      function?: {
        name?: string;
        arguments?: string;
      };
    }>;
  };
};

type ChatCompletionResponse = {
  model?: string;
  choices?: ChatCompletionChoice[];
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
    total_tokens?: number;
  };
};

const defaultBaseUrl = "https://dashscope-intl.aliyuncs.com/compatible-mode/v1";
const defaultModel = "qwen-plus";
const credentialEnvNames = ["QWEN_API_KEY", "DASHSCOPE_API_KEY"];

export class QwenGatewayError extends Error {
  constructor(
    message: string,
    readonly code:
      | "missing_credentials"
      | "http_error"
      | "invalid_configuration"
      | "timeout"
      | "invalid_json"
      | "schema_validation"
      | "empty_response",
    readonly details?: string[],
  ) {
    super(redactSecrets(message));
    this.name = "QwenGatewayError";
    this.details = details?.map((detail) => redactSecrets(detail));
  }
}

export function createQwenGatewayFromEnv(env: NodeJS.ProcessEnv = process.env) {
  const apiKey = firstPresent(env, credentialEnvNames);
  const keyPlan = env.QWEN_API_KEY_PLAN?.toLowerCase();
  if (!apiKey) {
    throw new QwenGatewayError(
      "Missing QWEN_API_KEY. Configure it only in server-side environment.",
      "missing_credentials",
    );
  }
  if (keyPlan && keyPlan !== "pay-as-you-go" && keyPlan !== "free-quota") {
    throw new QwenGatewayError(
      "QWEN_API_KEY_PLAN must be pay-as-you-go or free-quota for Alibaba Cloud Model Studio compatible-mode endpoints.",
      "invalid_configuration",
    );
  }

  return new QwenGateway({
    apiKey,
    baseUrl: env.QWEN_BASE_URL ?? defaultBaseUrl,
    model: env.QWEN_MODEL ?? defaultModel,
  });
}

export class QwenGateway {
  private readonly apiKey: string;
  private readonly baseUrl: string;
  private readonly model: string;
  private readonly defaultTimeoutMs: number;
  private readonly defaultRetries: number;
  private readonly defaultMaxOutputTokens: number;
  private readonly fetchImpl: typeof fetch;
  private readonly logDecision?: (entry: QwenDecisionLogEntry) => void;

  constructor(config: QwenGatewayConfig) {
    if (!config.apiKey) {
      throw new QwenGatewayError(
        "Missing Qwen API key. Configure it only in server-side environment.",
        "missing_credentials",
      );
    }

    this.apiKey = config.apiKey;
    this.baseUrl = config.baseUrl.replace(/\/$/, "");
    this.model = config.model;
    validateCompatibleEndpoint(this.baseUrl);
    this.defaultTimeoutMs = config.defaultTimeoutMs ?? 15_000;
    this.defaultRetries = config.defaultRetries ?? 1;
    this.defaultMaxOutputTokens = config.defaultMaxOutputTokens ?? 1_000;
    this.fetchImpl = config.fetchImpl ?? fetch;
    this.logDecision = config.logDecision;
  }

  async completeJson<TValue extends JsonValue = JsonValue>(
    request: QwenGatewayRequest<JsonSchema>,
  ): Promise<QwenGatewayResponse<TValue>> {
    const startedAt = Date.now();
    const attempts = Math.max(1, (request.retries ?? this.defaultRetries) + 1);
    let lastError: QwenGatewayError | undefined;

    for (let attempt = 1; attempt <= attempts; attempt += 1) {
      try {
        const response = await this.callModel(request);
        const parsed = parseModelJson(response.rawContent);
        const validationErrors = validateSchema(parsed, request.schema);

        if (validationErrors.length > 0) {
          throw new QwenGatewayError(
            "Qwen response failed schema validation.",
            "schema_validation",
            validationErrors,
          );
        }

        this.logSanitizedDecision(request, response, startedAt);
        return { ...response, value: parsed as TValue };
      } catch (error) {
        lastError = normalizeGatewayError(error);
        if (attempt === attempts || !isRetryable(lastError)) {
          throw lastError;
        }
      }
    }

    throw lastError;
  }

  private async callModel(
    request: QwenGatewayRequest<JsonSchema>,
  ): Promise<Omit<QwenGatewayResponse, "value">> {
    const controller = new AbortController();
    const timeoutMs = request.timeoutMs ?? this.defaultTimeoutMs;
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    const startedAt = Date.now();

    try {
      const response = await this.fetchImpl(`${this.baseUrl}/chat/completions`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: this.model,
          messages: request.messages.map((message) => ({
            role: message.role,
            content: message.content,
            tool_call_id: message.toolCallId,
          })),
          temperature: request.temperature ?? 0,
          max_tokens: request.maxOutputTokens ?? this.defaultMaxOutputTokens,
          response_format: { type: "json_object" },
          tools: request.tools?.map(toOpenAiTool),
          tool_choice: toOpenAiToolChoice(request.toolChoice),
        }),
        signal: controller.signal,
      });

      if (!response.ok) {
        const text = await safeReadText(response, this.apiKey);
        throw new QwenGatewayError(
          `Qwen request failed with HTTP ${response.status}: ${text}`,
          "http_error",
        );
      }

      const payload = (await response.json()) as ChatCompletionResponse;
      const choice = payload.choices?.[0];
      const toolCalls = parseToolCalls(choice, request.tools);
      const content = choice?.message?.content ?? (toolCalls.length > 0 ? "{}" : undefined);

      if (!content) {
        throw new QwenGatewayError("Qwen returned no message content.", "empty_response");
      }

      return {
        rawContent: content,
        model: payload.model ?? this.model,
        latencyMs: Date.now() - startedAt,
        usage: {
          promptTokens: payload.usage?.prompt_tokens,
          completionTokens: payload.usage?.completion_tokens,
          totalTokens: payload.usage?.total_tokens,
        },
        toolCalls,
      };
    } catch (error) {
      if (isAbortError(error)) {
        throw new QwenGatewayError(
          `Qwen request exceeded timeout budget of ${timeoutMs}ms.`,
          "timeout",
        );
      }

      throw error;
    } finally {
      clearTimeout(timeout);
    }
  }

  private logSanitizedDecision(
    request: QwenGatewayRequest<JsonSchema>,
    response: Omit<QwenGatewayResponse, "value">,
    startedAt: number,
  ) {
    this.logDecision?.({
      provider: "qwen",
      model: response.model,
      latencyMs: Date.now() - startedAt,
      usage: response.usage,
      decisionSummary: sanitizeSummary(request.decisionSummary, [this.apiKey]),
      toolCalls: response.toolCalls.map((toolCall) => toolCall.name),
    });
  }
}

function toOpenAiTool(tool: QwenTool) {
  return {
    type: "function",
    function: {
      name: tool.name,
      description: tool.description,
      parameters: tool.parameters,
    },
  };
}

function toOpenAiToolChoice(toolChoice: QwenGatewayRequest<JsonSchema>["toolChoice"]) {
  if (!toolChoice || toolChoice === "auto" || toolChoice === "none") {
    return toolChoice;
  }

  return { type: "function", function: { name: toolChoice.name } };
}

function parseModelJson(content: string): JsonValue {
  try {
    return JSON.parse(content) as JsonValue;
  } catch (error) {
    throw new QwenGatewayError(
      `Qwen returned invalid JSON: ${error instanceof Error ? error.message : "unknown parse error"}`,
      "invalid_json",
    );
  }
}

export function validateSchema(value: JsonValue, schema: JsonSchema, path = "$"): string[] {
  switch (schema.type) {
    case "string":
      return typeof value === "string" && (!schema.enum || schema.enum.includes(value))
        ? []
        : [`${path}: expected string${schema.enum ? ` in ${schema.enum.join(", ")}` : ""}`];
    case "number":
      return validateNumber(value, schema, path, false);
    case "integer":
      return validateNumber(value, schema, path, true);
    case "boolean":
      return typeof value === "boolean" ? [] : [`${path}: expected boolean`];
    case "array":
      return validateArray(value, schema, path);
    case "object":
      return validateObject(value, schema, path);
  }
}

function validateNumber(
  value: JsonValue,
  schema: Extract<JsonSchema, { type: "number" | "integer" }>,
  path: string,
  integerOnly: boolean,
) {
  const errors: string[] = [];
  if (typeof value !== "number" || Number.isNaN(value)) {
    return [`${path}: expected ${schema.type}`];
  }
  if (integerOnly && !Number.isInteger(value)) {
    errors.push(`${path}: expected integer`);
  }
  if (schema.minimum !== undefined && value < schema.minimum) {
    errors.push(`${path}: expected >= ${schema.minimum}`);
  }
  if (schema.maximum !== undefined && value > schema.maximum) {
    errors.push(`${path}: expected <= ${schema.maximum}`);
  }
  return errors;
}

function validateArray(
  value: JsonValue,
  schema: Extract<JsonSchema, { type: "array" }>,
  path: string,
) {
  if (!Array.isArray(value)) {
    return [`${path}: expected array`];
  }

  const errors: string[] = [];
  if (schema.minItems !== undefined && value.length < schema.minItems) {
    errors.push(`${path}: expected at least ${schema.minItems} item(s)`);
  }
  if (schema.maxItems !== undefined && value.length > schema.maxItems) {
    errors.push(`${path}: expected at most ${schema.maxItems} item(s)`);
  }

  value.forEach((item, index) => {
    errors.push(...validateSchema(item, schema.items, `${path}[${index}]`));
  });
  return errors;
}

function validateObject(
  value: JsonValue,
  schema: Extract<JsonSchema, { type: "object" }>,
  path: string,
) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return [`${path}: expected object`];
  }

  const objectValue = value as Record<string, JsonValue>;
  const errors: string[] = [];
  for (const key of schema.required ?? []) {
    if (!(key in objectValue)) {
      errors.push(`${path}.${key}: required`);
    }
  }

  for (const [key, propertySchema] of Object.entries(schema.properties)) {
    if (key in objectValue) {
      errors.push(...validateSchema(objectValue[key], propertySchema, `${path}.${key}`));
    }
  }

  if (schema.additionalProperties === false) {
    for (const key of Object.keys(objectValue)) {
      if (!(key in schema.properties)) {
        errors.push(`${path}.${key}: unexpected property`);
      }
    }
  }

  return errors;
}

function validateCompatibleEndpoint(baseUrl: string) {
  const endpoint = new URL(baseUrl);
  const allowedHost =
    endpoint.hostname === "dashscope-intl.aliyuncs.com" ||
    endpoint.hostname.endsWith(".maas.aliyuncs.com");
  if (!allowedHost || !endpoint.pathname.endsWith("/compatible-mode/v1")) {
    throw new QwenGatewayError(
      "QWEN_BASE_URL must point to an Alibaba Cloud Model Studio OpenAI-compatible pay-as-you-go endpoint.",
      "invalid_configuration",
    );
  }
}

function parseToolCalls(
  choice: ChatCompletionChoice | undefined,
  tools: QwenTool[] | undefined,
): QwenToolCall[] {
  return (
    choice?.message?.tool_calls?.map((toolCall, index) => {
      const name = toolCall.function?.name ?? "unknown";
      const args = parseToolArguments(toolCall.function?.arguments, name);
      const tool = tools?.find((candidate) => candidate.name === name);
      if (tool) {
        const errors = validateSchema(args, tool.parameters, `tool.${name}.arguments`);
        if (errors.length > 0) {
          throw new QwenGatewayError(
            `Qwen tool call ${name} failed argument schema validation.`,
            "schema_validation",
            errors,
          );
        }
      }

      return {
        id: toolCall.id ?? `tool-call-${index}`,
        name,
        arguments: args,
      };
    }) ?? []
  );
}

function parseToolArguments(argumentsJson: string | undefined, toolName: string): JsonValue {
  if (!argumentsJson) {
    return {};
  }

  try {
    return JSON.parse(argumentsJson) as JsonValue;
  } catch (error) {
    throw new QwenGatewayError(
      `Qwen tool call ${toolName} returned invalid JSON arguments: ${
        error instanceof Error ? error.message : "unknown parse error"
      }`,
      "invalid_json",
    );
  }
}

function firstPresent(env: NodeJS.ProcessEnv, names: string[]) {
  for (const name of names) {
    const value = env[name];
    if (value) {
      return value;
    }
  }
  return undefined;
}

function normalizeGatewayError(error: unknown) {
  if (error instanceof QwenGatewayError) {
    return error;
  }

  return new QwenGatewayError(
    error instanceof Error ? error.message : "Unknown Qwen gateway error.",
    "http_error",
  );
}

function isRetryable(error: QwenGatewayError) {
  return error.code === "http_error" || error.code === "timeout" || error.code === "invalid_json";
}

function isAbortError(error: unknown) {
  return error instanceof DOMException && error.name === "AbortError";
}

async function safeReadText(response: Response, secret: string) {
  try {
    return redactKnownSecrets(await response.text(), [secret]);
  } catch {
    return "";
  }
}

function sanitizeSummary(summary: string, secrets: string[]) {
  return redactKnownSecrets(summary, secrets).replace(/\s+/g, " ").slice(0, 500);
}

function redactKnownSecrets(value: string, secrets: string[]) {
  let redacted = redactSecrets(value);
  for (const secret of secrets) {
    if (secret) {
      redacted = redacted.replaceAll(secret, "[REDACTED]");
    }
  }
  return redacted;
}

function redactSecrets(value: string) {
  return value
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, "Bearer [REDACTED]")
    .replace(/(QWEN_API_KEY|DASHSCOPE_API_KEY)\s*[:=]\s*[^,\s]+/gi, "$1=[REDACTED]")
    .replace(/sk-[A-Za-z0-9_-]{8,}/g, "sk-[REDACTED]")
    .replace(/dashscope[A-Za-z0-9._~+/=-]{8,}/gi, "dashscope[REDACTED]");
}
