import type { LanguageModelChatSelector } from "../api/providers/types";

export type ApiProvider =
  | "anthropic"
  | "openrouter"
  | "moonshot"
  | "minimax"
  | "bedrock"
  | "vertex"
  | "openai"
  | "ollama"
  | "lmstudio"
  | "gemini"
  | "openai-native"
  | "requesty"
  | "together"
  | "deepseek"
  | "qwen"
  | "doubao"
  | "mistral"
  | "vscode-lm"
  | "valkyrai"
  | "valoride"
  | "litellm"
  | "asksage"
  | "xai"
  | "sambanova";

export interface ApiHandlerOptions {
  governedCodingInference?: import("../services/swarm/SwarmCodingInference").GovernedCodingTaskBinding;
  /** Transient credential accessor/authorization check; never written to task history. */
  governedCodingRevalidate?: () => Promise<void>;
  apiModelId?: string;
  apiKey?: string; // anthropic
  valorideApiKey?: string;
  taskId?: string; // Used to identify the task in API requests
  liteLlmBaseUrl?: string;
  liteLlmModelId?: string;
  liteLlmApiKey?: string;
  liteLlmUsePromptCache?: boolean;
  openAiHeaders?: Record<string, string>; // Custom headers for OpenAI requests
  anthropicBaseUrl?: string;
  openRouterApiKey?: string;
  openRouterModelId?: string;
  openRouterModelInfo?: ModelInfo;
  openRouterProviderSorting?: string;
  moonshotApiKey?: string;
  moonshotApiLine?: string; // "international" | "china"
  minimaxApiKey?: string;
  minimaxApiLine?: string; // "international" | "china"
  awsAccessKey?: string;
  awsSecretKey?: string;
  awsSessionToken?: string;
  awsRegion?: string;
  awsUseCrossRegionInference?: boolean;
  awsBedrockUsePromptCache?: boolean;
  awsUseProfile?: boolean;
  awsProfile?: string;
  awsBedrockEndpoint?: string;
  vertexProjectId?: string;
  vertexRegion?: string;
  openAiBaseUrl?: string;
  openAiApiKey?: string;
  openAiModelId?: string;
  openAiModelInfo?: OpenAiCompatibleModelInfo;
  ollamaModelId?: string;
  ollamaBaseUrl?: string;
  ollamaApiOptionsCtxNum?: string;
  ollamaRequestTimeout?: string; // milliseconds, e.g. "60000"
  ollamaKeepAlive?: string; // e.g. "5m"
  ollamaTemperature?: string; // e.g. "0.7"
  ollamaTopP?: string; // e.g. "0.9"
  ollamaTopK?: string; // e.g. "40"
  ollamaRepeatPenalty?: string; // e.g. "1.1"
  ollamaNumPredict?: string; // max tokens to predict
  ollamaMirostat?: string; // 0 = disabled, 1 or 2 = enabled
  lmStudioModelId?: string;
  lmStudioBaseUrl?: string;
  geminiApiKey?: string;
  geminiBaseUrl?: string;
  openAiNativeApiKey?: string;
  openAiNativeOAuthToken?: string;
  deepSeekApiKey?: string;
  requestyApiKey?: string;
  requestyModelId?: string;
  requestyModelInfo?: ModelInfo;
  togetherApiKey?: string;
  togetherModelId?: string;
  qwenApiKey?: string;
  doubaoApiKey?: string;
  mistralApiKey?: string;
  azureApiVersion?: string;
  vsCodeLmModelSelector?: LanguageModelChatSelector;
  o3MiniReasoningEffort?: string;
  qwenApiLine?: string;
  asksageApiUrl?: string;
  asksageApiKey?: string;
  xaiApiKey?: string;
  thinkingBudgetTokens?: number;
  reasoningEffort?: string;
  sambanovaApiKey?: string;
  // new Gemini 3 options
  geminiPlanModeThinkingLevel?: string; // e.g. "standard" | "deep"
  geminiActModeThinkingLevel?: string; // same enum
  // Valkyrai pass-through settings
  valkyraiHost?: string; // e.g. http://localhost:8080
  valkyraiJwt?: string; // optional bearer
  valkyraiSessionJwt?: string; // active ValorIDE login bearer fallback, not persisted
  valkyraiServiceId?: string; // selected LlmDetails.id
  valkyraiModelInfo?: ModelInfo; // selected LlmDetails runtime budget/profile
}

export type ApiConfiguration = ApiHandlerOptions & {
  apiProvider?: ApiProvider;
  favoritedModelIds?: string[];
};

// Models

interface PriceTier {
  tokenLimit: number; // Upper limit (inclusive) of *input* tokens for this price. Use Infinity for the highest tier.
  price: number; // Price per million tokens for this tier.
}

export interface ModelInfo {
  maxTokens?: number;
  contextWindow?: number;
  supportsImages?: boolean;
  supportsPromptCache: boolean; // this value is hardcoded for now
  inputPrice?: number; // Keep for non-tiered input models
  inputPriceTiers?: PriceTier[]; // Add for tiered input pricing
  outputPrice?: number; // Keep for non-tiered output models
  outputPriceTiers?: PriceTier[]; // Add for tiered output pricing
  thinkingConfig?: {
    maxBudget?: number; // Max allowed thinking budget tokens
    outputPrice?: number; // Output price per million tokens when budget > 0
    outputPriceTiers?: PriceTier[]; // Optional: Tiered output price when budget > 0
  };
  cacheWritesPrice?: number;
  cacheReadsPrice?: number;
  cacheWritesPriceTiers?: PriceTier[];
  cacheReadsPriceTiers?: PriceTier[];
  description?: string;
}

export interface OpenAiCompatibleModelInfo extends ModelInfo {
  temperature?: number;
  isR1FormatRequired?: boolean;
}

// Anthropic
// https://platform.claude.com/docs/en/about-claude/models/overview
export type AnthropicModelId = keyof typeof anthropicModels;
export const anthropicDefaultModelId: AnthropicModelId = "claude-sonnet-5-5";
export const anthropicModels = {
  "claude-fable-5-1": {
    maxTokens: 128_000,
    contextWindow: 1_000_000,
    supportsImages: true,
    supportsPromptCache: true,
    inputPrice: 10.0,
    outputPrice: 50.0,
    cacheWritesPrice: 12.5,
    cacheReadsPrice: 0.25,
    description:
      "Claude Fable 5.1 - Anthropic's highest-capability model for advanced research and long-running autonomous agents.",
  },
  "claude-opus-5-5": {
    maxTokens: 128_000,
    contextWindow: 1_000_000,
    supportsImages: true,
    supportsPromptCache: true,
    inputPrice: 4.0,
    outputPrice: 20.0,
    cacheWritesPrice: 5.0,
    cacheReadsPrice: 0.2,
    description:
      "Claude Opus 5.5 - Anthropic's model for long-running agentic coding and knowledge work.",
  },
  "claude-sonnet-5-5": {
    maxTokens: 128_000,
    contextWindow: 1_000_000,
    supportsImages: true,
    supportsPromptCache: true,
    inputPrice: 2.0,
    outputPrice: 10.0,
    cacheWritesPrice: 2.5,
    cacheReadsPrice: 0.1,
    description:
      "Claude Sonnet 5.5 - Anthropic's latest balanced model for coding, reasoning, and agent workflows.",
  },
  "claude-haiku-5-5": {
    maxTokens: 128_000,
    contextWindow: 1_000_000,
    supportsImages: true,
    supportsPromptCache: true,
    inputPrice: 0.1,
    outputPrice: 0.5,
    cacheWritesPrice: 0.125,
    cacheReadsPrice: 0.01,
    description:
      "Claude Haiku 5.5 - Anthropic's fastest model for high-volume, latency-sensitive classification, extraction, and routing.",
  },
  "claude-fable-5": {
    maxTokens: 128_000,
    contextWindow: 1_000_000,
    supportsImages: true,
    supportsPromptCache: true,
    inputPrice: 10.0,
    outputPrice: 50.0,
    cacheWritesPrice: 12.5,
    cacheReadsPrice: 1.0,
    description:
      "Claude Fable 5 - Anthropic's highest-capability model for long-running autonomous agents.",
  },
  "claude-opus-5": {
    maxTokens: 128_000,
    contextWindow: 1_000_000,
    supportsImages: true,
    supportsPromptCache: true,
    inputPrice: 5.0,
    outputPrice: 25.0,
    cacheWritesPrice: 6.25,
    cacheReadsPrice: 0.5,
    description:
      "Claude Opus 5 - Anthropic's recommended model for complex agentic coding and enterprise work.",
  },
  "claude-sonnet-5": {
    maxTokens: 128_000,
    contextWindow: 1_000_000,
    supportsImages: true,
    supportsPromptCache: true,
    inputPrice: 3.0,
    outputPrice: 15.0,
    cacheWritesPrice: 3.75,
    cacheReadsPrice: 0.3,
    description:
      "Claude Sonnet 5 - Anthropic's latest fast, balanced model for coding and agent workflows.",
  },
  "claude-opus-4-8": {
    maxTokens: 128_000,
    contextWindow: 1_000_000,
    supportsImages: true,
    supportsPromptCache: true,
    inputPrice: 5.0,
    outputPrice: 25.0,
    cacheWritesPrice: 6.25,
    cacheReadsPrice: 0.5,
    description:
      "Claude Opus 4.8 - Anthropic's most capable Opus-tier model for complex reasoning and agentic coding.",
  },
  "claude-sonnet-4-6": {
    maxTokens: 128_000,
    contextWindow: 1_000_000,
    supportsImages: true,
    supportsPromptCache: true,
    inputPrice: 3.0,
    outputPrice: 15.0,
    cacheWritesPrice: 3.75,
    cacheReadsPrice: 0.3,
    description:
      "Claude Sonnet 4.6 - current balanced Claude model for speed, intelligence, coding, and agent workflows.",
  },
  "claude-haiku-4-5-20251001": {
    maxTokens: 64_000,
    contextWindow: 200_000,
    supportsImages: true,
    supportsPromptCache: true,
    inputPrice: 1.0,
    outputPrice: 5.0,
    cacheWritesPrice: 1.25,
    cacheReadsPrice: 0.1,
    description:
      "Claude Haiku 4.5 - current fastest Claude model with near-frontier intelligence for high-throughput subagent work.",
  },
} as const satisfies Record<string, ModelInfo>; // as const assertion makes the object deeply readonly

// AWS Bedrock
// https://docs.aws.amazon.com/bedrock/latest/userguide/conversation-inference.html
export type BedrockModelId = keyof typeof bedrockModels;
export const bedrockDefaultModelId: BedrockModelId =
  "anthropic.claude-sonnet-4-6";
export const bedrockModels = {
  "amazon.nova-pro-v1:0": {
    maxTokens: 5000,
    contextWindow: 300_000,
    supportsImages: true,

    supportsPromptCache: false,
    inputPrice: 0.8,
    outputPrice: 3.2,
  },
  "amazon.nova-lite-v1:0": {
    maxTokens: 5000,
    contextWindow: 300_000,
    supportsImages: true,

    supportsPromptCache: false,
    inputPrice: 0.06,
    outputPrice: 0.24,
  },
  "amazon.nova-micro-v1:0": {
    maxTokens: 5000,
    contextWindow: 128_000,
    supportsImages: false,

    supportsPromptCache: false,
    inputPrice: 0.035,
    outputPrice: 0.14,
  },
  "anthropic.claude-opus-4-8": {
    maxTokens: 128_000,
    contextWindow: 1_000_000,
    supportsImages: true, // vision
    supportsPromptCache: true, // assume prompt cache is supported
    inputPrice: 5.0,
    outputPrice: 25.0,
    cacheWritesPrice: 6.25,
    cacheReadsPrice: 0.5,
    description:
      "Claude Opus 4.8 - Anthropic's most capable Opus-tier model for complex reasoning and agentic coding.",
  },
  "anthropic.claude-sonnet-4-6": {
    maxTokens: 128_000,
    contextWindow: 1_000_000,
    supportsImages: true,
    supportsPromptCache: true,
    inputPrice: 3.0,
    outputPrice: 15.0,
    cacheWritesPrice: 3.75,
    cacheReadsPrice: 0.3,
    description:
      "Claude Sonnet 4.6 - current balanced Claude model for speed, intelligence, coding, and agent workflows.",
  },
  "anthropic.claude-haiku-4-5-20251001-v1:0": {
    maxTokens: 64_000,
    contextWindow: 200_000,
    supportsImages: true,
    supportsPromptCache: true,
    inputPrice: 1.0,
    outputPrice: 5.0,
    cacheWritesPrice: 1.25,
    cacheReadsPrice: 0.1,
    description:
      "Claude Haiku 4.5 - current fastest Claude model with near-frontier intelligence for high-throughput subagent work.",
  },
  "deepseek.r1-v1:0": {
    maxTokens: 8_000,
    contextWindow: 64_000,
    supportsImages: false,
    supportsPromptCache: false,
    inputPrice: 1.35,
    outputPrice: 5.4,
  },
} as const satisfies Record<string, ModelInfo>;

// OpenRouter
// https://openrouter.ai/models?order=newest&supported_parameters=tools
export const openRouterDefaultModelId = "anthropic/claude-sonnet-5"; // will always exist in openRouterModels
export const openRouterDefaultModelInfo: ModelInfo = {
  maxTokens: 128_000,
  contextWindow: 1_000_000,
  supportsImages: true,

  supportsPromptCache: true,
  inputPrice: 3.0,
  outputPrice: 15.0,
  cacheWritesPrice: 3.75,
  cacheReadsPrice: 0.3,
  description:
    "Claude Sonnet 5 is Anthropic's latest balanced model for speed, intelligence, coding, and agent workflows.",
};

// Kimi (Moonshot) models available via OpenRouter and partner routers
export const kimiOpenRouterModelIds = [
  "moonshotai/kimi-k3",
  "moonshotai/kimi-k2.7-code",
  "moonshotai/kimi-k2.6",
  "moonshotai/kimi-k2.5",
  "moonshotai/kimi-k2",
  "moonshotai/kimi-k2:exacto",
  "moonshotai/kimi-k2-instruct",
  "moonshotai/kimi-k2-instruct-0905",
  "accounts/fireworks/models/kimi-k2-instruct",
  "accounts/fireworks/models/kimi-k2-instruct-0905",
  "kimi-k2-0905-preview",
  "kimi-k2-0711-preview",
  "kimi-k2-turbo-preview",
  "kimi-k2-thinking",
  "kimi-k2-thinking-turbo",
] as const;

// Moonshot AI Studio
// https://platform.moonshot.ai/docs/pricing/chat
export const moonshotModels = {
  "kimi-k2.7-code": {
    maxTokens: 32_768,
    contextWindow: 262_144,
    supportsImages: false,
    supportsPromptCache: true,
    inputPrice: 0.95,
    outputPrice: 4.0,
    cacheWritesPrice: 0,
    cacheReadsPrice: 0.19,
    temperature: 1.0,
    description:
      "Kimi K2.7 Code agentic coding model with a 262K context window and prompt caching.",
  },
  "kimi-k2.7-code-highspeed": {
    maxTokens: 32_768,
    contextWindow: 262_144,
    supportsImages: false,
    supportsPromptCache: true,
    inputPrice: 1.9,
    outputPrice: 8.0,
    cacheWritesPrice: 0,
    cacheReadsPrice: 0.38,
    temperature: 1.0,
    description:
      "Kimi K2.7 Code high-speed variant with a 262K context window for lower-latency agentic coding.",
  },
  "kimi-k2.6": {
    maxTokens: 32_768,
    contextWindow: 262_144,
    supportsImages: true,
    supportsPromptCache: true,
    inputPrice: 0.95,
    outputPrice: 4.0,
    cacheWritesPrice: 0,
    cacheReadsPrice: 0.16,
    temperature: 1.0,
    description:
      "Kimi K2.6 multimodal model with text, image, and video understanding, thinking mode, tool calling, and 262K context.",
  },
  "kimi-k3": {
    maxTokens: 128_000,
    contextWindow: 1_048_576,
    supportsImages: true,
    supportsPromptCache: true,
    inputPrice: 3.0,
    outputPrice: 15.0,
    cacheWritesPrice: 3.75,
    cacheReadsPrice: 0.3,
    temperature: 1.0,
    description:
      "Kimi K3 multimodal reasoning model with 1M context for large repositories and long-horizon agent work.",
  },
  "kimi-k2.5": {
    maxTokens: 32_768,
    contextWindow: 262_144,
    supportsImages: true,
    supportsPromptCache: true,
    inputPrice: 0.6,
    outputPrice: 3.0,
    cacheWritesPrice: 0,
    cacheReadsPrice: 0.1,
    temperature: 1.0,
    description:
      "Kimi K2.5 multimodal model with 262K context, thinking/non-thinking modes, and prompt caching.",
  },
  "kimi-k2-0711-preview": {
    maxTokens: 32_000,
    contextWindow: 131_072,
    supportsImages: false,
    supportsPromptCache: true,
    inputPrice: 0.6,
    outputPrice: 2.5,
    cacheWritesPrice: 0,
    cacheReadsPrice: 0.15,
    temperature: 0.6,
    description:
      "Kimi K2 preview with 131K context window and prompt caching support.",
  },
  "kimi-k2-0905-preview": {
    maxTokens: 16_384,
    contextWindow: 262_144,
    supportsImages: false,
    supportsPromptCache: true,
    inputPrice: 0.6,
    outputPrice: 2.5,
    cacheWritesPrice: 0,
    cacheReadsPrice: 0.15,
    temperature: 0.6,
    description:
      "Kimi K2 preview with 262K context window and updated agentic coding performance.",
  },
  "kimi-k2-turbo-preview": {
    maxTokens: 32_000,
    contextWindow: 262_144,
    supportsImages: false,
    supportsPromptCache: true,
    inputPrice: 2.4,
    outputPrice: 10,
    cacheWritesPrice: 0,
    cacheReadsPrice: 0.6,
    temperature: 0.6,
    description:
      "Kimi K2 turbo preview optimized for high throughput with prompt caching.",
  },
  "kimi-k2-thinking": {
    maxTokens: 16_000,
    contextWindow: 262_144,
    supportsImages: false,
    supportsPromptCache: true,
    inputPrice: 0.6,
    outputPrice: 2.5,
    cacheWritesPrice: 0,
    cacheReadsPrice: 0.15,
    temperature: 1.0,
    description:
      "Kimi K2 thinking model tuned for deeper reasoning and multi-step tool use.",
  },
  "kimi-k2-thinking-turbo": {
    maxTokens: 32_000,
    contextWindow: 262_144,
    supportsImages: false,
    supportsPromptCache: true,
    inputPrice: 2.4,
    outputPrice: 10,
    cacheWritesPrice: 0,
    cacheReadsPrice: 0.6,
    temperature: 1.0,
    description:
      "Kimi K2 thinking turbo model optimized for faster reasoning throughput.",
  },
} as const satisfies Record<string, OpenAiCompatibleModelInfo>;
export type MoonshotModelId = keyof typeof moonshotModels;
export const moonshotDefaultModelId = "kimi-k3" satisfies MoonshotModelId;

// MiniMax API (M2.7)
// https://platform.minimax.io/docs/api-reference/text-openai-api
// https://platform.minimax.io/docs/api-reference/text-chatcompletion
// https://platform.minimax.io/docs/guides/pricing-paygo
export const minimaxModels = {
  "MiniMax-M2.7": {
    maxTokens: 8_192,
    contextWindow: 204_800,
    supportsImages: false,
    supportsPromptCache: true,
    inputPrice: 0.3,
    outputPrice: 1.2,
    cacheWritesPrice: 0.375,
    cacheReadsPrice: 0.06,
    temperature: 1.0,
    description:
      "MiniMax M2.7 text model with 204.8K context and balanced latency/quality.",
  },
  "MiniMax-M2.7-highspeed": {
    maxTokens: 8_192,
    contextWindow: 204_800,
    supportsImages: false,
    supportsPromptCache: true,
    inputPrice: 0.6,
    outputPrice: 2.4,
    cacheWritesPrice: 0.375,
    cacheReadsPrice: 0.06,
    temperature: 1.0,
    description:
      "MiniMax M2.7 highspeed variant optimized for lower latency and faster throughput.",
  },
} as const satisfies Record<string, OpenAiCompatibleModelInfo>;
export type MinimaxModelId = keyof typeof minimaxModels;
export const minimaxDefaultModelId = "MiniMax-M2.7" satisfies MinimaxModelId;

// Vertex AI
// https://cloud.google.com/vertex-ai/generative-ai/docs/partner-models/use-valoride
// https://cloud.google.com/vertex-ai/generative-ai/pricing#partner-models
export type VertexModelId = keyof typeof vertexModels;
export const vertexDefaultModelId: VertexModelId = "claude-sonnet-4-6";
export const vertexModels = {
  "claude-opus-4-8": {
    maxTokens: 128_000,
    contextWindow: 1_000_000,
    supportsImages: true, // vision
    supportsPromptCache: true, // assume prompt cache is supported
    inputPrice: 5.0,
    outputPrice: 25.0,
    cacheWritesPrice: 6.25,
    cacheReadsPrice: 0.5,
    description:
      "Claude Opus 4.8 - Anthropic's most capable Opus-tier model for complex reasoning and agentic coding.",
  },
  "claude-sonnet-4-6": {
    maxTokens: 128_000,
    contextWindow: 1_000_000,
    supportsImages: true,
    supportsPromptCache: true,
    inputPrice: 3.0,
    outputPrice: 15.0,
    cacheWritesPrice: 3.75,
    cacheReadsPrice: 0.3,
    description:
      "Claude Sonnet 4.6 - current balanced Claude model for speed, intelligence, coding, and agent workflows.",
  },
  "claude-haiku-4-5@20251001": {
    maxTokens: 64_000,
    contextWindow: 200_000,
    supportsImages: true,
    supportsPromptCache: true,
    inputPrice: 1.0,
    outputPrice: 5.0,
    cacheWritesPrice: 1.25,
    cacheReadsPrice: 0.1,
    description:
      "Claude Haiku 4.5 - current fastest Claude model with near-frontier intelligence for high-throughput subagent work.",
  },
  "gemini-2.0-flash-001": {
    maxTokens: 8192,
    contextWindow: 1_048_576,
    supportsImages: true,
    supportsPromptCache: false,
    inputPrice: 0.1,
    outputPrice: 0.4,
  },
  "gemini-2.0-flash-thinking-exp-1219": {
    maxTokens: 8192,
    contextWindow: 32_767,
    supportsImages: true,
    supportsPromptCache: false,
    inputPrice: 0,
    outputPrice: 0,
  },
  "gemini-2.5-flash": {
    maxTokens: 8192,
    contextWindow: 1_048_576,
    supportsImages: true,
    supportsPromptCache: false,
    inputPrice: 0,
    outputPrice: 0,
  },
  "gemini-2.5-flash-lite": {
    maxTokens: 65536,
    contextWindow: 1_048_576,
    supportsImages: true,
    supportsPromptCache: false,
    inputPrice: 0,
    outputPrice: 0,
  },
  "gemini-2.5-pro-preview-03-25": {
    maxTokens: 65536,
    contextWindow: 1_048_576,
    supportsImages: true,
    supportsPromptCache: false,
    // inputPrice: 1.25, // Removed
    // outputPrice: 10, // Removed
    inputPriceTiers: [
      { tokenLimit: 200000, price: 1.25 }, // Input price for <= 200k input tokens
      { tokenLimit: Infinity, price: 2.5 }, // Input price for > 200k input tokens
    ],
    outputPriceTiers: [
      { tokenLimit: 200000, price: 10.0 }, // Output price for <= 200k input tokens
      { tokenLimit: Infinity, price: 15.0 }, // Output price for > 200k input tokens
    ],
  },
  "gemini-2.5-pro": {
    maxTokens: 65536,
    contextWindow: 1_048_576,
    supportsImages: true,
    supportsPromptCache: false,
    inputPrice: 0.15,
    outputPrice: 0.6,
    thinkingConfig: {
      maxBudget: 24576,
      outputPrice: 3.5,
    },
  },
  "gemini-2.0-flash-thinking-exp-01-21": {
    maxTokens: 65_536,
    contextWindow: 1_048_576,
    supportsImages: true,
    supportsPromptCache: false,
    inputPrice: 0,
    outputPrice: 0,
  },
  "gemini-exp-1206": {
    maxTokens: 8192,
    contextWindow: 2_097_152,
    supportsImages: true,
    supportsPromptCache: false,
    inputPrice: 0,
    outputPrice: 0,
  },
  "gemini-1.5-flash-002": {
    maxTokens: 8192,
    contextWindow: 1_048_576,
    supportsImages: true,
    supportsPromptCache: false,
    inputPrice: 0,
    outputPrice: 0,
  },
  "gemini-1.5-flash-exp-0827": {
    maxTokens: 8192,
    contextWindow: 1_048_576,
    supportsImages: true,
    supportsPromptCache: false,
    inputPrice: 0,
    outputPrice: 0,
  },
  "gemini-1.5-flash-8b-exp-0827": {
    maxTokens: 8192,
    contextWindow: 1_048_576,
    supportsImages: true,
    supportsPromptCache: false,
    inputPrice: 0,
    outputPrice: 0,
  },
  "gemini-1.5-pro-002": {
    maxTokens: 8192,
    contextWindow: 2_097_152,
    supportsImages: true,
    supportsPromptCache: false,
    inputPrice: 0,
    outputPrice: 0,
  },
  "gemini-1.5-pro-exp-0827": {
    maxTokens: 8192,
    contextWindow: 2_097_152,
    supportsImages: true,
    supportsPromptCache: false,
    inputPrice: 0,
    outputPrice: 0,
  },
} as const satisfies Record<string, ModelInfo>;

export const openAiModelInfoSaneDefaults: OpenAiCompatibleModelInfo = {
  maxTokens: -1,
  contextWindow: 128_000,
  supportsImages: true,
  supportsPromptCache: false,
  isR1FormatRequired: false,
  inputPrice: 0,
  outputPrice: 0,
  temperature: 0,
};

// can we use IMAGE GEN models?
// https://ai.google.dev/gemini-api/docs/imagen

// Gemini
// https://ai.google.dev/gemini-api/docs/models/gemini
export type GeminiModelId = keyof typeof geminiModels;
export const geminiDefaultModelId: GeminiModelId = "gemini-3-pro-preview";
export const geminiModels = {
  "gemini-3.1-pro-preview": {
    maxTokens: 65_536,
    contextWindow: 1_048_576,
    supportsImages: true,
    supportsPromptCache: false,
    inputPriceTiers: [
      { tokenLimit: 200_000, price: 2.0 },
      { tokenLimit: Infinity, price: 4.0 },
    ],
    outputPriceTiers: [
      { tokenLimit: 200_000, price: 12.0 },
      { tokenLimit: Infinity, price: 18.0 },
    ],
  },
  "gemini-3-pro-preview": {
    maxTokens: 65_536, // 64k output
    contextWindow: 1_048_576, // 1M input
    supportsImages: true,
    supportsPromptCache: false,
    inputPriceTiers: [
      { tokenLimit: 200_000, price: 2.0 }, // <= 200k input tokens
      { tokenLimit: Infinity, price: 4.0 }, //  > 200k input tokens
    ],
    outputPriceTiers: [
      { tokenLimit: 200_000, price: 12.0 }, // <= 200k output tokens
      { tokenLimit: Infinity, price: 18.0 }, //  > 200k output tokens
    ],
    // Optional: if you want to mirror Cline’s thinking-level UI,
    // you'll control that via ApiHandlerOptions (planMode / actMode),
    // not via this ModelInfo.
  },
  "gemini-3-flash-preview": {
    maxTokens: 65_536,
    contextWindow: 1_048_576,
    supportsImages: true,
    supportsPromptCache: false,
    inputPrice: 0.5,
    outputPrice: 3.0,
    cacheReadsPrice: 0.05,
  },

  "gemini-2.5-flash-lite": {
    maxTokens: 65536,
    contextWindow: 1_048_576,
    supportsImages: true,
    supportsPromptCache: false,
    inputPrice: 0,
    outputPrice: 0,
  },
  "gemini-2.5-pro-preview-03-25": {
    maxTokens: 65536,
    contextWindow: 1_048_576,
    supportsImages: true,
    supportsPromptCache: false,
    inputPriceTiers: [
      { tokenLimit: 200000, price: 1.25 }, // Input price for <= 200k input tokens
      { tokenLimit: Infinity, price: 2.5 }, // Input price for > 200k input tokens
    ],
    outputPriceTiers: [
      { tokenLimit: 200000, price: 10.0 }, // Output price for <= 200k input tokens
      { tokenLimit: Infinity, price: 15.0 }, // Output price for > 200k input tokens
    ],
  },
  "gemini-2.5-pro": {
    maxTokens: 65536,
    contextWindow: 1_048_576,
    supportsImages: true,
    supportsPromptCache: false,
    inputPrice: 0.15,
    outputPrice: 0.6,
    thinkingConfig: {
      maxBudget: 24576,
      outputPrice: 3.5,
    },
  },
  "gemini-2.0-flash-001": {
    maxTokens: 8192,
    contextWindow: 1_048_576,
    supportsImages: true,
    supportsPromptCache: false,
    inputPrice: 0,
    outputPrice: 0,
  },
  "gemini-2.0-flash-lite-preview-02-05": {
    maxTokens: 8192,
    contextWindow: 1_048_576,
    supportsImages: true,
    supportsPromptCache: false,
    inputPrice: 0,
    outputPrice: 0,
  },
  "gemini-2.0-pro-exp-02-05": {
    maxTokens: 8192,
    contextWindow: 2_097_152,
    supportsImages: true,
    supportsPromptCache: false,
    inputPrice: 0,
    outputPrice: 0,
  },
  "gemini-2.0-flash-thinking-exp-01-21": {
    maxTokens: 65_536,
    contextWindow: 1_048_576,
    supportsImages: true,
    supportsPromptCache: false,
    inputPrice: 0,
    outputPrice: 0,
  },
  "gemini-2.0-flash-thinking-exp-1219": {
    maxTokens: 8192,
    contextWindow: 32_767,
    supportsImages: true,
    supportsPromptCache: false,
    inputPrice: 0,
    outputPrice: 0,
  },
  "gemini-2.5-flash": {
    maxTokens: 8192,
    contextWindow: 1_048_576,
    supportsImages: true,
    supportsPromptCache: false,
    inputPrice: 0,
    outputPrice: 0,
  },
  "gemini-1.5-flash-002": {
    maxTokens: 8192,
    contextWindow: 1_048_576,
    supportsImages: true,
    supportsPromptCache: false,
    inputPrice: 0,
    outputPrice: 0,
  },
  "gemini-1.5-flash-exp-0827": {
    maxTokens: 8192,
    contextWindow: 1_048_576,
    supportsImages: true,
    supportsPromptCache: false,
    inputPrice: 0,
    outputPrice: 0,
  },
  "gemini-1.5-flash-8b-exp-0827": {
    maxTokens: 8192,
    contextWindow: 1_048_576,
    supportsImages: true,
    supportsPromptCache: false,
    inputPrice: 0,
    outputPrice: 0,
  },
  "gemini-1.5-pro-002": {
    maxTokens: 8192,
    contextWindow: 2_097_152,
    supportsImages: true,
    supportsPromptCache: false,
    inputPrice: 0,
    outputPrice: 0,
  },
  "gemini-1.5-pro-exp-0827": {
    maxTokens: 8192,
    contextWindow: 2_097_152,
    supportsImages: true,
    supportsPromptCache: false,
    inputPrice: 0,
    outputPrice: 0,
  },
  "gemini-exp-1206": {
    maxTokens: 8192,
    contextWindow: 2_097_152,
    supportsImages: true,
    supportsPromptCache: false,
    inputPrice: 0,
    outputPrice: 0,
  },
} as const satisfies Record<string, ModelInfo>;

// Ollama local models
export const ollamaDefaultModelId = "gemma4";
export const ollamaModelPresets = {
  gemma4: {
    maxTokens: 8192,
    contextWindow: 128_000,
    supportsImages: true,
    supportsPromptCache: false,
    inputPrice: 0,
    outputPrice: 0,
    temperature: 1,
    description:
      "Gemma4 local default in Ollama. 128K context, multimodal input, and strong agentic coding performance on local hardware.",
  },
  "gemma4:latest": {
    maxTokens: 8192,
    contextWindow: 128_000,
    supportsImages: true,
    supportsPromptCache: false,
    inputPrice: 0,
    outputPrice: 0,
    temperature: 1,
    description:
      "Gemma4 latest Ollama tag with 128K context and text/image input.",
  },
  "gemma4:e2b": {
    maxTokens: 8192,
    contextWindow: 128_000,
    supportsImages: true,
    supportsPromptCache: false,
    inputPrice: 0,
    outputPrice: 0,
    temperature: 1,
    description:
      "Gemma4 E2B local model: smaller 128K-context multimodal Gemma4 variant for faster local runs.",
  },
  "gemma4:e4b": {
    maxTokens: 8192,
    contextWindow: 128_000,
    supportsImages: true,
    supportsPromptCache: false,
    inputPrice: 0,
    outputPrice: 0,
    temperature: 1,
    description:
      "Gemma4 E4B local model: balanced 128K-context multimodal Gemma4 variant.",
  },
  "gemma4:12b": {
    maxTokens: 8192,
    contextWindow: 256_000,
    supportsImages: true,
    supportsPromptCache: false,
    inputPrice: 0,
    outputPrice: 0,
    temperature: 1,
    description:
      "Gemma4 12B local workstation model with 256K context and multimodal input.",
  },
  "gemma4:26b-a4b": {
    maxTokens: 8192,
    contextWindow: 256_000,
    supportsImages: true,
    supportsPromptCache: false,
    inputPrice: 0,
    outputPrice: 0,
    temperature: 1,
    description:
      "Gemma 4 26B A4B canonical Ollama tag: 256K-context MoE model for high-quality local agent work.",
  },
  "gemma4:26b": {
    maxTokens: 8192,
    contextWindow: 256_000,
    supportsImages: true,
    supportsPromptCache: false,
    inputPrice: 0,
    outputPrice: 0,
    temperature: 1,
    description:
      "Gemma4 26B A4B local model: 256K context MoE variant for high-quality local agent work.",
  },
  "gemma4:31b": {
    maxTokens: 8192,
    contextWindow: 256_000,
    supportsImages: true,
    supportsPromptCache: false,
    inputPrice: 0,
    outputPrice: 0,
    temperature: 1,
    description:
      "Gemma4 31B local model: 256K context dense variant for capable local reasoning.",
  },
} as const satisfies Record<string, OpenAiCompatibleModelInfo>;
export type OllamaModelPresetId = keyof typeof ollamaModelPresets;

// OpenAI Native
// https://developers.openai.com/api/docs/models
export type OpenAiNativeModelId = keyof typeof openAiNativeModels;
export const openAiNativeDefaultModelId: OpenAiNativeModelId = "gpt-6.1-sol";
export const openAiNativeModels = {
  "gpt-6.2-sol": {
    maxTokens: 128_000,
    contextWindow: 1_050_000,
    supportsImages: true,
    supportsPromptCache: true,
    inputPrice: 2,
    outputPrice: 10,
    cacheWritesPrice: 2.5,
    cacheReadsPrice: 0.1,
    inputPriceTiers: [{ tokenLimit: 272_000, price: 2 }, { tokenLimit: 1_050_000, price: 4 }],
    outputPriceTiers: [{ tokenLimit: 272_000, price: 10 }, { tokenLimit: 1_050_000, price: 15 }],
    cacheWritesPriceTiers: [{ tokenLimit: 272_000, price: 2.5 }, { tokenLimit: 1_050_000, price: 5 }],
    cacheReadsPriceTiers: [{ tokenLimit: 272_000, price: 0.1 }, { tokenLimit: 1_050_000, price: 0.2 }],
    description:
      "GPT-6.2 Sol - OpenAI's model for everyday coding and agent work.",
  },
  "gpt-6.2-astra": {
    maxTokens: 128_000,
    contextWindow: 1_050_000,
    supportsImages: true,
    supportsPromptCache: true,
    inputPrice: 8,
    outputPrice: 40,
    cacheWritesPrice: 10,
    cacheReadsPrice: 0.4,
    inputPriceTiers: [{ tokenLimit: 272_000, price: 8 }, { tokenLimit: 1_050_000, price: 16 }],
    outputPriceTiers: [{ tokenLimit: 272_000, price: 40 }, { tokenLimit: 1_050_000, price: 60 }],
    cacheWritesPriceTiers: [{ tokenLimit: 272_000, price: 10 }, { tokenLimit: 1_050_000, price: 20 }],
    cacheReadsPriceTiers: [{ tokenLimit: 272_000, price: 0.4 }, { tokenLimit: 1_050_000, price: 0.8 }],
    description:
      "GPT-6.2 Astra - OpenAI's flagship model for complex reasoning and coding.",
  },
  "gpt-6.1-sol": {
    maxTokens: 128_000,
    contextWindow: 1_050_000,
    supportsImages: true,
    supportsPromptCache: true,
    inputPrice: 2.0,
    outputPrice: 10.0,
    cacheWritesPrice: 2.5,
    cacheReadsPrice: 0.1,
    description:
      "GPT-6.1 Sol - OpenAI's flagship model for complex professional and agentic work.",
  },
  "gpt-6-astra": {
    maxTokens: 128_000,
    contextWindow: 1_050_000,
    supportsImages: true,
    supportsPromptCache: true,
    inputPrice: 10.0,
    outputPrice: 50.0,
    cacheWritesPrice: 12.5,
    cacheReadsPrice: 1.0,
    description:
      "GPT-6 Astra - OpenAI's highest-capability model for difficult, high-value work.",
  },
  "gpt-6-luna": {
    maxTokens: 128_000,
    contextWindow: 1_050_000,
    supportsImages: true,
    supportsPromptCache: true,
    inputPrice: 0.1,
    outputPrice: 0.5,
    cacheWritesPrice: 0.125,
    cacheReadsPrice: 0.01,
    description:
      "GPT-6 Luna - OpenAI's fast, low-cost model for high-throughput tasks.",
  },
  "gpt-5.6-sol": {
    maxTokens: 128_000,
    contextWindow: 1_050_000,
    supportsImages: true,
    supportsPromptCache: true,
    inputPrice: 5.0,
    outputPrice: 30.0,
    cacheReadsPrice: 0.5,
    description:
      "GPT-5.6 Sol - OpenAI's frontier model for complex professional and agentic work.",
  },
  "gpt-5.6-terra": {
    maxTokens: 128_000,
    contextWindow: 1_050_000,
    supportsImages: true,
    supportsPromptCache: true,
    inputPrice: 2.5,
    outputPrice: 15.0,
    cacheReadsPrice: 0.25,
    description:
      "GPT-5.6 Terra - balanced GPT-5.6 model for coding, reasoning, and agent workflows.",
  },
  "gpt-5.6-luna": {
    maxTokens: 128_000,
    contextWindow: 1_050_000,
    supportsImages: true,
    supportsPromptCache: true,
    inputPrice: 1.0,
    outputPrice: 6.0,
    cacheReadsPrice: 0.1,
    description:
      "GPT-5.6 Luna - fast, efficient GPT-5.6 model for high-throughput agent tasks.",
  },
  "gpt-5.5": {
    maxTokens: 128_000,
    contextWindow: 1_000_000,
    supportsImages: true,
    supportsPromptCache: true,
    inputPrice: 5.0,
    outputPrice: 30.0,
    cacheReadsPrice: 0.5,
    description:
      "GPT-5.5 frontier model preset for high-capability coding and agentic workflows.",
  },
  "gpt-5.4": {
    maxTokens: 128_000,
    contextWindow: 1_000_000,
    supportsImages: true,
    supportsPromptCache: true,
    inputPrice: 2.5,
    outputPrice: 15.0,
    cacheReadsPrice: 0.25,
    description:
      "GPT-5.4 frontier model for agentic, coding, and professional workflows.",
  },
  "gpt-5.4-mini": {
    maxTokens: 128_000,
    contextWindow: 400_000,
    supportsImages: true,
    supportsPromptCache: true,
    inputPrice: 0.75,
    outputPrice: 4.5,
    cacheReadsPrice: 0.075,
    description:
      "GPT-5.4 mini for lower-latency coding, computer use, and subagent workflows.",
  },
  "gpt-5.4-nano": {
    maxTokens: 128_000,
    contextWindow: 400_000,
    supportsImages: true,
    supportsPromptCache: true,
    inputPrice: 0.2,
    outputPrice: 1.25,
    cacheReadsPrice: 0.02,
    description:
      "GPT-5.4 nano for fast, low-cost classification, extraction, ranking, and subagent tasks.",
  },
} as const satisfies Record<string, ModelInfo>;

// Azure OpenAI
// https://learn.microsoft.com/en-us/azure/ai-services/openai/api-version-deprecation
// https://learn.microsoft.com/en-us/azure/ai-services/openai/reference#api-specs
export const azureOpenAiDefaultApiVersion = "2024-08-01-preview";

// DeepSeek
// https://api-docs.deepseek.com/quick_start/pricing
export type DeepSeekModelId = keyof typeof deepSeekModels;
export const deepSeekDefaultModelId: DeepSeekModelId = "deepseek-chat";
export const deepSeekModels = {
  "deepseek-chat": {
    maxTokens: 8_000,
    contextWindow: 64_000,
    supportsImages: false,
    supportsPromptCache: true, // supports context caching, but not in the way anthropic does it (deepseek reports input tokens and reads/writes in the same usage report) FIXME: we need to show users cache stats how deepseek does it
    inputPrice: 0, // technically there is no input price, it's all either a cache hit or miss (ApiOptions will not show this). Input is the sum of cache reads and writes
    outputPrice: 1.1,
    cacheWritesPrice: 0.27,
    cacheReadsPrice: 0.07,
  },
  "deepseek-reasoner": {
    maxTokens: 8_000,
    contextWindow: 64_000,
    supportsImages: false,
    supportsPromptCache: true, // supports context caching, but not in the way anthropic does it (deepseek reports input tokens and reads/writes in the same usage report) FIXME: we need to show users cache stats how deepseek does it
    inputPrice: 0, // technically there is no input price, it's all either a cache hit or miss (ApiOptions will not show this)
    outputPrice: 2.19,
    cacheWritesPrice: 0.55,
    cacheReadsPrice: 0.14,
  },
} as const satisfies Record<string, ModelInfo>;

// Qwen
// https://bailian.console.aliyun.com/
export type MainlandQwenModelId = keyof typeof mainlandQwenModels;
export type InternationalQwenModelId = keyof typeof internationalQwenModels;
export const internationalQwenDefaultModelId: InternationalQwenModelId =
  "qwen-coder-plus-latest";
export const mainlandQwenDefaultModelId: MainlandQwenModelId =
  "qwen-coder-plus-latest";
export const internationalQwenModels = {
  "qwen2.5-coder-32b-instruct": {
    maxTokens: 8_192,
    contextWindow: 131_072,
    supportsImages: false,
    supportsPromptCache: false,
    inputPrice: 0.002,
    outputPrice: 0.006,
    cacheWritesPrice: 0.002,
    cacheReadsPrice: 0.006,
  },
  "qwen2.5-coder-14b-instruct": {
    maxTokens: 8_192,
    contextWindow: 131_072,
    supportsImages: false,
    supportsPromptCache: false,
    inputPrice: 0.002,
    outputPrice: 0.006,
    cacheWritesPrice: 0.002,
    cacheReadsPrice: 0.006,
  },
  "qwen2.5-coder-7b-instruct": {
    maxTokens: 8_192,
    contextWindow: 131_072,
    supportsImages: false,
    supportsPromptCache: false,
    inputPrice: 0.001,
    outputPrice: 0.002,
    cacheWritesPrice: 0.001,
    cacheReadsPrice: 0.002,
  },
  "qwen2.5-coder-3b-instruct": {
    maxTokens: 8_192,
    contextWindow: 32_768,
    supportsImages: false,
    supportsPromptCache: false,
    inputPrice: 0.0,
    outputPrice: 0.0,
    cacheWritesPrice: 0.0,
    cacheReadsPrice: 0.0,
  },
  "qwen2.5-coder-1.5b-instruct": {
    maxTokens: 8_192,
    contextWindow: 32_768,
    supportsImages: false,
    supportsPromptCache: false,
    inputPrice: 0.0,
    outputPrice: 0.0,
    cacheWritesPrice: 0.0,
    cacheReadsPrice: 0.0,
  },
  "qwen2.5-coder-0.5b-instruct": {
    maxTokens: 8_192,
    contextWindow: 32_768,
    supportsImages: false,
    supportsPromptCache: false,
    inputPrice: 0.0,
    outputPrice: 0.0,
    cacheWritesPrice: 0.0,
    cacheReadsPrice: 0.0,
  },
  "qwen-coder-plus-latest": {
    maxTokens: 129_024,
    contextWindow: 131_072,
    supportsImages: false,
    supportsPromptCache: false,
    inputPrice: 3.5,
    outputPrice: 7,
    cacheWritesPrice: 3.5,
    cacheReadsPrice: 7,
  },
  "qwen-plus-latest": {
    maxTokens: 129_024,
    contextWindow: 131_072,
    supportsImages: false,
    supportsPromptCache: false,
    inputPrice: 0.8,
    outputPrice: 2,
    cacheWritesPrice: 0.8,
    cacheReadsPrice: 0.2,
  },
  "qwen-turbo-latest": {
    maxTokens: 1_000_000,
    contextWindow: 1_000_000,
    supportsImages: false,
    supportsPromptCache: false,
    inputPrice: 0.8,
    outputPrice: 2,
    cacheWritesPrice: 0.8,
    cacheReadsPrice: 2,
  },
  "qwen-max-latest": {
    maxTokens: 30_720,
    contextWindow: 32_768,
    supportsImages: false,
    supportsPromptCache: false,
    inputPrice: 2.4,
    outputPrice: 9.6,
    cacheWritesPrice: 2.4,
    cacheReadsPrice: 9.6,
  },
  "qwen-coder-plus": {
    maxTokens: 129_024,
    contextWindow: 131_072,
    supportsImages: false,
    supportsPromptCache: false,
    inputPrice: 3.5,
    outputPrice: 7,
    cacheWritesPrice: 3.5,
    cacheReadsPrice: 7,
  },
  "qwen-plus": {
    maxTokens: 129_024,
    contextWindow: 131_072,
    supportsImages: false,
    supportsPromptCache: false,
    inputPrice: 0.8,
    outputPrice: 2,
    cacheWritesPrice: 0.8,
    cacheReadsPrice: 0.2,
  },
  "qwen-turbo": {
    maxTokens: 1_000_000,
    contextWindow: 1_000_000,
    supportsImages: false,
    supportsPromptCache: false,
    inputPrice: 0.3,
    outputPrice: 0.6,
    cacheWritesPrice: 0.3,
    cacheReadsPrice: 0.6,
  },
  "qwen-max": {
    maxTokens: 30_720,
    contextWindow: 32_768,
    supportsImages: false,
    supportsPromptCache: false,
    inputPrice: 2.4,
    outputPrice: 9.6,
    cacheWritesPrice: 2.4,
    cacheReadsPrice: 9.6,
  },
  "deepseek-v3": {
    maxTokens: 8_000,
    contextWindow: 64_000,
    supportsImages: false,
    supportsPromptCache: true,
    inputPrice: 0,
    outputPrice: 0.28,
    cacheWritesPrice: 0.14,
    cacheReadsPrice: 0.014,
  },
  "deepseek-r1": {
    maxTokens: 8_000,
    contextWindow: 64_000,
    supportsImages: false,
    supportsPromptCache: true,
    inputPrice: 0,
    outputPrice: 2.19,
    cacheWritesPrice: 0.55,
    cacheReadsPrice: 0.14,
  },
  "qwen-vl-max": {
    maxTokens: 30_720,
    contextWindow: 32_768,
    supportsImages: true,
    supportsPromptCache: false,
    inputPrice: 3,
    outputPrice: 9,
    cacheWritesPrice: 3,
    cacheReadsPrice: 9,
  },
  "qwen-vl-max-latest": {
    maxTokens: 129_024,
    contextWindow: 131_072,
    supportsImages: true,
    supportsPromptCache: false,
    inputPrice: 3,
    outputPrice: 9,
    cacheWritesPrice: 3,
    cacheReadsPrice: 9,
  },
  "qwen-vl-plus": {
    maxTokens: 6_000,
    contextWindow: 8_000,
    supportsImages: true,
    supportsPromptCache: false,
    inputPrice: 1.5,
    outputPrice: 4.5,
    cacheWritesPrice: 1.5,
    cacheReadsPrice: 4.5,
  },
  "qwen-vl-plus-latest": {
    maxTokens: 129_024,
    contextWindow: 131_072,
    supportsImages: true,
    supportsPromptCache: false,
    inputPrice: 1.5,
    outputPrice: 4.5,
    cacheWritesPrice: 1.5,
    cacheReadsPrice: 4.5,
  },
} as const satisfies Record<string, ModelInfo>;

export const mainlandQwenModels = {
  "qwen2.5-coder-32b-instruct": {
    maxTokens: 8_192,
    contextWindow: 131_072,
    supportsImages: false,
    supportsPromptCache: false,
    inputPrice: 0.002,
    outputPrice: 0.006,
    cacheWritesPrice: 0.002,
    cacheReadsPrice: 0.006,
  },
  "qwen2.5-coder-14b-instruct": {
    maxTokens: 8_192,
    contextWindow: 131_072,
    supportsImages: false,
    supportsPromptCache: false,
    inputPrice: 0.002,
    outputPrice: 0.006,
    cacheWritesPrice: 0.002,
    cacheReadsPrice: 0.006,
  },
  "qwen2.5-coder-7b-instruct": {
    maxTokens: 8_192,
    contextWindow: 131_072,
    supportsImages: false,
    supportsPromptCache: false,
    inputPrice: 0.001,
    outputPrice: 0.002,
    cacheWritesPrice: 0.001,
    cacheReadsPrice: 0.002,
  },
  "qwen2.5-coder-3b-instruct": {
    maxTokens: 8_192,
    contextWindow: 32_768,
    supportsImages: false,
    supportsPromptCache: false,
    inputPrice: 0.0,
    outputPrice: 0.0,
    cacheWritesPrice: 0.0,
    cacheReadsPrice: 0.0,
  },
  "qwen2.5-coder-1.5b-instruct": {
    maxTokens: 8_192,
    contextWindow: 32_768,
    supportsImages: false,
    supportsPromptCache: false,
    inputPrice: 0.0,
    outputPrice: 0.0,
    cacheWritesPrice: 0.0,
    cacheReadsPrice: 0.0,
  },
  "qwen2.5-coder-0.5b-instruct": {
    maxTokens: 8_192,
    contextWindow: 32_768,
    supportsImages: false,
    supportsPromptCache: false,
    inputPrice: 0.0,
    outputPrice: 0.0,
    cacheWritesPrice: 0.0,
    cacheReadsPrice: 0.0,
  },
  "qwen-coder-plus-latest": {
    maxTokens: 129_024,
    contextWindow: 131_072,
    supportsImages: false,
    supportsPromptCache: false,
    inputPrice: 3.5,
    outputPrice: 7,
    cacheWritesPrice: 3.5,
    cacheReadsPrice: 7,
  },
  "qwen-plus-latest": {
    maxTokens: 129_024,
    contextWindow: 131_072,
    supportsImages: false,
    supportsPromptCache: false,
    inputPrice: 0.8,
    outputPrice: 2,
    cacheWritesPrice: 0.8,
    cacheReadsPrice: 0.2,
  },
  "qwen-turbo-latest": {
    maxTokens: 1_000_000,
    contextWindow: 1_000_000,
    supportsImages: false,
    supportsPromptCache: false,
    inputPrice: 0.8,
    outputPrice: 2,
    cacheWritesPrice: 0.8,
    cacheReadsPrice: 2,
  },
  "qwen-max-latest": {
    maxTokens: 30_720,
    contextWindow: 32_768,
    supportsImages: false,
    supportsPromptCache: false,
    inputPrice: 2.4,
    outputPrice: 9.6,
    cacheWritesPrice: 2.4,
    cacheReadsPrice: 9.6,
  },
  "qwq-plus-latest": {
    maxTokens: 8_192,
    contextWindow: 131_071,
    supportsImages: false,
    supportsPromptCache: false,
    inputPrice: 0.0,
    outputPrice: 0.0,
    cacheWritesPrice: 0.0,
    cacheReadsPrice: 0.0,
  },
  "qwq-plus": {
    maxTokens: 8_192,
    contextWindow: 131_071,
    supportsImages: false,
    supportsPromptCache: false,
    inputPrice: 0.0,
    outputPrice: 0.0,
    cacheWritesPrice: 0.0,
    cacheReadsPrice: 0.0,
  },
  "qwen-coder-plus": {
    maxTokens: 129_024,
    contextWindow: 131_072,
    supportsImages: false,
    supportsPromptCache: false,
    inputPrice: 3.5,
    outputPrice: 7,
    cacheWritesPrice: 3.5,
    cacheReadsPrice: 7,
  },
  "qwen-plus": {
    maxTokens: 129_024,
    contextWindow: 131_072,
    supportsImages: false,
    supportsPromptCache: false,
    inputPrice: 0.8,
    outputPrice: 2,
    cacheWritesPrice: 0.8,
    cacheReadsPrice: 0.2,
  },
  "qwen-turbo": {
    maxTokens: 1_000_000,
    contextWindow: 1_000_000,
    supportsImages: false,
    supportsPromptCache: false,
    inputPrice: 0.3,
    outputPrice: 0.6,
    cacheWritesPrice: 0.3,
    cacheReadsPrice: 0.6,
  },
  "qwen-max": {
    maxTokens: 30_720,
    contextWindow: 32_768,
    supportsImages: false,
    supportsPromptCache: false,
    inputPrice: 2.4,
    outputPrice: 9.6,
    cacheWritesPrice: 2.4,
    cacheReadsPrice: 9.6,
  },
  "deepseek-v3": {
    maxTokens: 8_000,
    contextWindow: 64_000,
    supportsImages: false,
    supportsPromptCache: true,
    inputPrice: 0,
    outputPrice: 0.28,
    cacheWritesPrice: 0.14,
    cacheReadsPrice: 0.014,
  },
  "deepseek-r1": {
    maxTokens: 8_000,
    contextWindow: 64_000,
    supportsImages: false,
    supportsPromptCache: true,
    inputPrice: 0,
    outputPrice: 2.19,
    cacheWritesPrice: 0.55,
    cacheReadsPrice: 0.14,
  },
  "qwen-vl-max": {
    maxTokens: 30_720,
    contextWindow: 32_768,
    supportsImages: true,
    supportsPromptCache: false,
    inputPrice: 3,
    outputPrice: 9,
    cacheWritesPrice: 3,
    cacheReadsPrice: 9,
  },
  "qwen-vl-max-latest": {
    maxTokens: 129_024,
    contextWindow: 131_072,
    supportsImages: true,
    supportsPromptCache: false,
    inputPrice: 3,
    outputPrice: 9,
    cacheWritesPrice: 3,
    cacheReadsPrice: 9,
  },
  "qwen-vl-plus": {
    maxTokens: 6_000,
    contextWindow: 8_000,
    supportsImages: true,
    supportsPromptCache: false,
    inputPrice: 1.5,
    outputPrice: 4.5,
    cacheWritesPrice: 1.5,
    cacheReadsPrice: 4.5,
  },
  "qwen-vl-plus-latest": {
    maxTokens: 129_024,
    contextWindow: 131_072,
    supportsImages: true,
    supportsPromptCache: false,
    inputPrice: 1.5,
    outputPrice: 4.5,
    cacheWritesPrice: 1.5,
    cacheReadsPrice: 4.5,
  },
} as const satisfies Record<string, ModelInfo>;

// Doubao
// https://www.volcengine.com/docs/82379/1298459
// https://console.volcengine.com/ark/region:ark+cn-beijing/openManagement
export type DoubaoModelId = keyof typeof doubaoModels;
export const doubaoDefaultModelId: DoubaoModelId = "doubao-1-5-pro-256k-250115";
export const doubaoModels = {
  "doubao-1-5-pro-256k-250115": {
    maxTokens: 12_288,
    contextWindow: 256_000,
    supportsImages: false,
    supportsPromptCache: false,
    inputPrice: 0.7,
    outputPrice: 1.3,
    cacheWritesPrice: 0,
    cacheReadsPrice: 0,
  },
  "doubao-1-5-pro-32k-250115": {
    maxTokens: 12_288,
    contextWindow: 32_000,
    supportsImages: false,
    supportsPromptCache: false,
    inputPrice: 0.11,
    outputPrice: 0.3,
    cacheWritesPrice: 0,
    cacheReadsPrice: 0,
  },
  "deepseek-v3-250324": {
    maxTokens: 12_288,
    contextWindow: 128_000,
    supportsImages: false,
    supportsPromptCache: false,
    inputPrice: 0.55,
    outputPrice: 2.19,
    cacheWritesPrice: 0,
    cacheReadsPrice: 0,
  },
  "deepseek-r1-250120": {
    maxTokens: 32_768,
    contextWindow: 64_000,
    supportsImages: false,
    supportsPromptCache: false,
    inputPrice: 0.27,
    outputPrice: 1.09,
    cacheWritesPrice: 0,
    cacheReadsPrice: 0,
  },
} as const satisfies Record<string, ModelInfo>;

// Mistral
// https://docs.mistral.ai/getting-started/models/models_overview/
export type MistralModelId = keyof typeof mistralModels;
export const mistralDefaultModelId: MistralModelId = "codestral-2501";
export const mistralModels = {
  "mistral-large-2411": {
    maxTokens: 131_000,
    contextWindow: 131_000,
    supportsImages: false,
    supportsPromptCache: false,
    inputPrice: 2.0,
    outputPrice: 6.0,
  },
  "pixtral-large-2411": {
    maxTokens: 131_000,
    contextWindow: 131_000,
    supportsImages: true,
    supportsPromptCache: false,
    inputPrice: 2.0,
    outputPrice: 6.0,
  },
  "ministral-3b-2410": {
    maxTokens: 131_000,
    contextWindow: 131_000,
    supportsImages: false,
    supportsPromptCache: false,
    inputPrice: 0.04,
    outputPrice: 0.04,
  },
  "ministral-8b-2410": {
    maxTokens: 131_000,
    contextWindow: 131_000,
    supportsImages: false,
    supportsPromptCache: false,
    inputPrice: 0.1,
    outputPrice: 0.1,
  },
  "mistral-small-latest": {
    maxTokens: 131_000,
    contextWindow: 131_000,
    supportsImages: true,
    supportsPromptCache: false,
    inputPrice: 0.1,
    outputPrice: 0.3,
  },
  "mistral-small-2501": {
    maxTokens: 32_000,
    contextWindow: 32_000,
    supportsImages: false,
    supportsPromptCache: false,
    inputPrice: 0.1,
    outputPrice: 0.3,
  },
  "pixtral-12b-2409": {
    maxTokens: 131_000,
    contextWindow: 131_000,
    supportsImages: true,
    supportsPromptCache: false,
    inputPrice: 0.15,
    outputPrice: 0.15,
  },
  "open-mistral-nemo-2407": {
    maxTokens: 131_000,
    contextWindow: 131_000,
    supportsImages: false,
    supportsPromptCache: false,
    inputPrice: 0.15,
    outputPrice: 0.15,
  },
  "open-codestral-mamba": {
    maxTokens: 256_000,
    contextWindow: 256_000,
    supportsImages: false,
    supportsPromptCache: false,
    inputPrice: 0.15,
    outputPrice: 0.15,
  },
  "codestral-2501": {
    maxTokens: 256_000,
    contextWindow: 256_000,
    supportsImages: false,
    supportsPromptCache: false,
    inputPrice: 0.3,
    outputPrice: 0.9,
  },
} as const satisfies Record<string, ModelInfo>;

// LiteLLM
// https://docs.litellm.ai/docs/
export type LiteLLMModelId = string;
export const liteLlmDefaultModelId = "gpt-3.5-turbo";
export const liteLlmModelInfoSaneDefaults: ModelInfo = {
  maxTokens: -1,
  contextWindow: 128_000,
  supportsImages: true,
  supportsPromptCache: true,
  inputPrice: 0,
  outputPrice: 0,
  cacheWritesPrice: 0,
  cacheReadsPrice: 0,
};

// AskSage Models
// https://docs.asksage.ai/
export type AskSageModelId = keyof typeof askSageModels;
export const askSageDefaultModelId: AskSageModelId = "claude-35-sonnet";
export const askSageDefaultURL: string = "https://api.asksage.ai/server";
export const askSageModels = {
  "gpt-4o": {
    maxTokens: 4096,
    contextWindow: 128_000,
    supportsImages: false,
    supportsPromptCache: false,
    inputPrice: 0,
    outputPrice: 0,
  },
  "gpt-4o-gov": {
    maxTokens: 4096,
    contextWindow: 128_000,
    supportsImages: false,
    supportsPromptCache: false,
    inputPrice: 0,
    outputPrice: 0,
  },
  "claude-35-sonnet": {
    maxTokens: 8192,
    contextWindow: 200_000,
    supportsImages: false,
    supportsPromptCache: false,
    inputPrice: 0,
    outputPrice: 0,
  },
  "aws-bedrock-claude-35-sonnet-gov": {
    maxTokens: 8192,
    contextWindow: 200_000,
    supportsImages: false,
    supportsPromptCache: false,
    inputPrice: 0,
    outputPrice: 0,
  },
  "claude-37-sonnet": {
    maxTokens: 8192,
    contextWindow: 200_000,
    supportsImages: false,
    supportsPromptCache: false,
    inputPrice: 0,
    outputPrice: 0,
  },
};

// X AI
// https://docs.x.ai/docs/api-reference
export type XAIModelId = keyof typeof xaiModels;
export const xaiDefaultModelId: XAIModelId = "grok-3-beta";
export const xaiModels = {
  "grok-3-beta": {
    maxTokens: 8192,
    contextWindow: 131072,
    supportsImages: false,
    supportsPromptCache: false,
    inputPrice: 3.0,
    outputPrice: 15.0,
    description: "X AI's Grok-3 beta model with 131K context window",
  },
  "grok-3-fast-beta": {
    maxTokens: 8192,
    contextWindow: 131072,
    supportsImages: false,
    supportsPromptCache: false,
    inputPrice: 5.0,
    outputPrice: 25.0,
    description: "X AI's Grok-3 fast beta model with 131K context window",
  },
  "grok-3-mini-beta": {
    maxTokens: 8192,
    contextWindow: 131072,
    supportsImages: false,
    supportsPromptCache: false,
    inputPrice: 0.3,
    outputPrice: 0.5,
    description: "X AI's Grok-3 mini beta model with 131K context window",
  },
  "grok-3-mini-fast-beta": {
    maxTokens: 8192,
    contextWindow: 131072,
    supportsImages: false,
    supportsPromptCache: false,
    inputPrice: 0.6,
    outputPrice: 4.0,
    description: "X AI's Grok-3 mini fast beta model with 131K context window",
  },
  "grok-2-latest": {
    maxTokens: 8192,
    contextWindow: 131072,
    supportsImages: false,
    supportsPromptCache: false,
    inputPrice: 2.0,
    outputPrice: 10.0,
    description:
      "X AI's Grok-2 model - latest version with 131K context window",
  },
  "grok-2": {
    maxTokens: 8192,
    contextWindow: 131072,
    supportsImages: false,
    supportsPromptCache: false,
    inputPrice: 2.0,
    outputPrice: 10.0,
    description: "X AI's Grok-2 model with 131K context window",
  },
  "grok-2-1212": {
    maxTokens: 8192,
    contextWindow: 131072,
    supportsImages: false,
    supportsPromptCache: false,
    inputPrice: 2.0,
    outputPrice: 10.0,
    description: "X AI's Grok-2 model (version 1212) with 131K context window",
  },
  "grok-2-vision-latest": {
    maxTokens: 8192,
    contextWindow: 32768,
    supportsImages: true,
    supportsPromptCache: false,
    inputPrice: 2.0,
    outputPrice: 10.0,
    description:
      "X AI's Grok-2 Vision model - latest version with image support and 32K context window",
  },
  "grok-2-vision": {
    maxTokens: 8192,
    contextWindow: 32768,
    supportsImages: true,
    supportsPromptCache: false,
    inputPrice: 2.0,
    outputPrice: 10.0,
    description:
      "X AI's Grok-2 Vision model with image support and 32K context window",
  },
  "grok-2-vision-1212": {
    maxTokens: 8192,
    contextWindow: 32768,
    supportsImages: true,
    supportsPromptCache: false,
    inputPrice: 2.0,
    outputPrice: 10.0,
    description:
      "X AI's Grok-2 Vision model (version 1212) with image support and 32K context window",
  },
  "grok-vision-beta": {
    maxTokens: 8192,
    contextWindow: 8192,
    supportsImages: true,
    supportsPromptCache: false,
    inputPrice: 5.0,
    outputPrice: 15.0,
    description:
      "X AI's Grok Vision Beta model with image support and 8K context window",
  },
  "grok-beta": {
    maxTokens: 8192,
    contextWindow: 131072,
    supportsImages: false,
    supportsPromptCache: false,
    inputPrice: 5.0,
    outputPrice: 15.0,
    description: "X AI's Grok Beta model (legacy) with 131K context window",
  },
} as const satisfies Record<string, ModelInfo>;

// SambaNova
// https://docs.sambanova.ai/cloud/docs/get-started/supported-models
export type SambanovaModelId = keyof typeof sambanovaModels;
export const sambanovaDefaultModelId: SambanovaModelId =
  "Meta-Llama-3.3-70B-Instruct";
export const sambanovaModels = {
  "Meta-Llama-3.3-70B-Instruct": {
    maxTokens: 4096,
    contextWindow: 128_000,
    supportsImages: false,
    supportsPromptCache: false,
    inputPrice: 0,
    outputPrice: 0,
  },
  "DeepSeek-R1-Distill-Llama-70B": {
    maxTokens: 4096,
    contextWindow: 32_000,
    supportsImages: false,
    supportsPromptCache: false,
    inputPrice: 0,
    outputPrice: 0,
  },
  "Llama-3.1-Swallow-70B-Instruct-v0.3": {
    maxTokens: 4096,
    contextWindow: 16_000,
    supportsImages: false,
    supportsPromptCache: false,
    inputPrice: 0,
    outputPrice: 0,
  },
  "Llama-3.1-Swallow-8B-Instruct-v0.3": {
    maxTokens: 4096,
    contextWindow: 16_000,
    supportsImages: false,
    supportsPromptCache: false,
    inputPrice: 0,
    outputPrice: 0,
  },
  "Meta-Llama-3.1-405B-Instruct": {
    maxTokens: 4096,
    contextWindow: 16_000,
    supportsImages: false,
    supportsPromptCache: false,
    inputPrice: 0,
    outputPrice: 0,
  },
  "Meta-Llama-3.1-8B-Instruct": {
    maxTokens: 4096,
    contextWindow: 16_000,
    supportsImages: false,
    supportsPromptCache: false,
    inputPrice: 0,
    outputPrice: 0,
  },
  "Meta-Llama-3.2-1B-Instruct": {
    maxTokens: 4096,
    contextWindow: 16_000,
    supportsImages: false,
    supportsPromptCache: false,
    inputPrice: 0,
    outputPrice: 0,
  },
  "Qwen2.5-72B-Instruct": {
    maxTokens: 4096,
    contextWindow: 16_000,
    supportsImages: false,
    supportsPromptCache: false,
    inputPrice: 0,
    outputPrice: 0,
  },
  "Qwen2.5-Coder-32B-Instruct": {
    maxTokens: 4096,
    contextWindow: 16_000,
    supportsImages: false,
    supportsPromptCache: false,
    inputPrice: 0,
    outputPrice: 0,
  },
  "QwQ-32B-Preview": {
    maxTokens: 4096,
    contextWindow: 16_000,
    supportsImages: false,
    supportsPromptCache: false,
    inputPrice: 0,
    outputPrice: 0,
  },
  "QwQ-32B": {
    maxTokens: 4096,
    contextWindow: 16_000,
    supportsImages: false,
    supportsPromptCache: false,
    inputPrice: 0.5,
    outputPrice: 1.0,
  },
  "DeepSeek-V3-0324": {
    maxTokens: 4096,
    contextWindow: 8192,
    supportsImages: false,
    supportsPromptCache: false,
    inputPrice: 1.0,
    outputPrice: 1.5,
  },
} as const satisfies Record<string, ModelInfo>;

// Requesty
// https://requesty.ai/models
export const requestyDefaultModelId = "anthropic/claude-sonnet-4-6";
export const requestyDefaultModelInfo: ModelInfo = {
  maxTokens: 128_000,
  contextWindow: 1_000_000,
  supportsImages: true,

  supportsPromptCache: true,
  inputPrice: 3.0,
  outputPrice: 15.0,
  cacheWritesPrice: 3.75,
  cacheReadsPrice: 0.3,
  description:
    "Claude Sonnet 4.6 is the current balanced Claude model for speed, intelligence, coding, and agent workflows.",
};
