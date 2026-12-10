import { WebviewProvider } from "../core/webview";
import { UsageTrackingService } from "../services/usage-tracking/UsageTrackingService";
import type { UsageTrackingScope } from "../services/usage-tracking/UsageTrackingService";

/**
 * Utility function to track API usage from API providers
 */
export async function trackApiUsage(
  provider: string,
  model: string,
  inputTokens: number,
  outputTokens: number,
  costPerInputToken?: number,
  costPerOutputToken?: number,
  scope?: UsageTrackingScope,
): Promise<void> {
  const webviewProvider = WebviewProvider.getVisibleInstance();
  if (!webviewProvider) {
    console.warn("No visible webview instance available for usage tracking");
    return;
  }

  await trackApiUsageWithService(
    webviewProvider.getUsageTrackingService(),
    provider,
    model,
    inputTokens,
    outputTokens,
    costPerInputToken,
    costPerOutputToken,
    scope,
  );
}

const trackApiUsageWithService = async (
  usageTrackingService: UsageTrackingService,
  provider: string,
  model: string,
  inputTokens: number,
  outputTokens: number,
  costPerInputToken?: number,
  costPerOutputToken?: number,
  scope?: UsageTrackingScope,
): Promise<void> => {
  try {
    // Calculate credits based on provider and model
    let credits = 0;

    switch (provider.toLowerCase()) {
      case "openai":
        await usageTrackingService.trackOpenAIUsage(
          model,
          inputTokens,
          outputTokens,
          costPerInputToken,
          costPerOutputToken,
          scope,
        );
        return;

      case "anthropic":
        await usageTrackingService.trackAnthropicUsage(
          model,
          inputTokens,
          outputTokens,
          costPerInputToken,
          costPerOutputToken,
          scope,
        );
        return;

      default:
        // For other providers, calculate credits manually or use default rates
        const inputCost = costPerInputToken || 0.00001; // Default fallback
        const outputCost = costPerOutputToken || 0.00002; // Default fallback
        credits = inputTokens * inputCost + outputTokens * outputCost;

        await usageTrackingService.trackGenericUsage(
          provider,
          model,
          inputTokens,
          outputTokens,
          credits,
          scope,
        );
        break;
    }
  } catch (error) {
    console.error("Failed to track API usage:", error);
    // Don't throw - usage tracking should not break the main functionality
  }
};

/**
 * Get pricing information for different models
 * This could be moved to a configuration file or fetched from an API
 */
export function getModelPricing(
  provider: string,
  model: string,
): { inputCost: number; outputCost: number } {
  const pricing: Record<
    string,
    Record<string, { inputCost: number; outputCost: number }>
  > = {
    openai: {
      "gpt-6.2-sol": { inputCost: 0.000002, outputCost: 0.00001 },
      "gpt-6.2-astra": { inputCost: 0.000008, outputCost: 0.00004 },
      "gpt-6.1-sol": { inputCost: 0.000002, outputCost: 0.00001 },
      "gpt-6-astra": { inputCost: 0.00001, outputCost: 0.00005 },
      "gpt-6-luna": { inputCost: 0.0000001, outputCost: 0.0000005 },
      "gpt-5.6-sol": { inputCost: 0.000005, outputCost: 0.00003 },
      "gpt-5.6-terra": { inputCost: 0.0000025, outputCost: 0.000015 },
      "gpt-5.6-luna": { inputCost: 0.000001, outputCost: 0.000006 },
      "gpt-5.5": { inputCost: 0.000005, outputCost: 0.00003 },
      "gpt-5.4": { inputCost: 0.0000025, outputCost: 0.000015 },
      "gpt-5.4-mini": { inputCost: 0.00000075, outputCost: 0.0000045 },
      "gpt-5.4-nano": { inputCost: 0.0000002, outputCost: 0.00000125 },
    },
    anthropic: {
      "claude-fable-5-1": {
        inputCost: 0.00001,
        outputCost: 0.00005,
      },
      "claude-opus-5-5": {
        inputCost: 0.000004,
        outputCost: 0.00002,
      },
      "claude-sonnet-5-5": {
        inputCost: 0.000002,
        outputCost: 0.00001,
      },
      "claude-haiku-5-5": {
        inputCost: 0.0000001,
        outputCost: 0.0000005,
      },
      "claude-fable-5": {
        inputCost: 0.00001,
        outputCost: 0.00005,
      },
      "claude-opus-5": {
        inputCost: 0.000005,
        outputCost: 0.000025,
      },
      "claude-sonnet-5": {
        inputCost: 0.000003,
        outputCost: 0.000015,
      },
      "claude-opus-4-8": {
        inputCost: 0.000005,
        outputCost: 0.000025,
      },
      "claude-sonnet-4-6": {
        inputCost: 0.000003,
        outputCost: 0.000015,
      },
      "claude-haiku-4-5-20251001": {
        inputCost: 0.000001,
        outputCost: 0.000005,
      },
    },
    gemini: {
      "gemini-3-pro-preview": { inputCost: 0.000002, outputCost: 0.000018 },
      "gemini-1.5-pro": { inputCost: 0.00000125, outputCost: 0.000005 },
      "gemini-1.5-flash": { inputCost: 0.000000075, outputCost: 0.0000003 },
    },
  };

  const providerPricing = pricing[provider.toLowerCase()];
  if (!providerPricing) {
    // Default fallback pricing
    return { inputCost: 0.00001, outputCost: 0.00002 };
  }

  const modelPricing = providerPricing[model.toLowerCase()];
  if (!modelPricing) {
    // Default fallback pricing for unknown models
    return { inputCost: 0.00001, outputCost: 0.00002 };
  }

  return modelPricing;
}

/**
 * Track usage with automatic pricing lookup
 */
export async function trackApiUsageWithPricing(
  provider: string,
  model: string,
  inputTokens: number,
  outputTokens: number,
  scope?: UsageTrackingScope,
): Promise<void> {
  const pricing = getModelPricing(provider, model);
  await trackApiUsage(
    provider,
    model,
    inputTokens,
    outputTokens,
    pricing.inputCost,
    pricing.outputCost,
    scope,
  );
}

/**
 * Tracks against the service that owned the completed turn. Background work
 * must not re-resolve whichever account/webview happens to be visible later.
 */
export async function trackApiUsageWithPricingForService(
  usageTrackingService: UsageTrackingService,
  provider: string,
  model: string,
  inputTokens: number,
  outputTokens: number,
  scope?: UsageTrackingScope,
): Promise<void> {
  const pricing = getModelPricing(provider, model);
  await trackApiUsageWithService(
    usageTrackingService,
    provider,
    model,
    inputTokens,
    outputTokens,
    pricing.inputCost,
    pricing.outputCost,
    scope,
  );
}
