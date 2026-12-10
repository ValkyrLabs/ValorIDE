import "should";
import { it } from "@jest/globals";
import { calculateApiCostAnthropic, calculateApiCostOpenAI } from "@utils/cost";
import { ModelInfo, openAiNativeModels } from "@shared/api";
import { normalizeOpenAiUsageChunk } from "@api/transform/openai-usage";

describe("Cost Utilities", () => {
  describe("calculateApiCostAnthropic", () => {
    it("should calculate basic input/output costs", () => {
      const modelInfo: ModelInfo = {
        supportsPromptCache: false,
        inputPrice: 3.0, // $3 per million tokens
        outputPrice: 15.0, // $15 per million tokens
      };

      const cost = calculateApiCostAnthropic(modelInfo, 1000, 500);
      // Input: (3.0 / 1_000_000) * 1000 = 0.003
      // Output: (15.0 / 1_000_000) * 500 = 0.0075
      // Total: 0.003 + 0.0075 = 0.0105
      cost.should.equal(0.0105);
    });

    it("should handle missing prices", () => {
      const modelInfo: ModelInfo = {
        supportsPromptCache: true,
        // No prices specified
      };

      const cost = calculateApiCostAnthropic(modelInfo, 1000, 500);
      cost.should.equal(0);
    });

    it("should use real model configuration (ClaudeX 3.5 Sonnet)", () => {
      const modelInfo: ModelInfo = {
        maxTokens: 8192,
        contextWindow: 200_000,
        supportsImages: true,
        supportsPromptCache: true,
        inputPrice: 3.0,
        outputPrice: 15.0,
        cacheWritesPrice: 3.75,
        cacheReadsPrice: 0.3,
      };

      const cost = calculateApiCostAnthropic(modelInfo, 2000, 1000, 1500, 500);
      // Cache writes: (3.75 / 1_000_000) * 1500 = 0.005625
      // Cache reads: (0.3 / 1_000_000) * 500 = 0.00015
      // Input: (3.0 / 1_000_000) * 2000 = 0.006
      // Output: (15.0 / 1_000_000) * 1000 = 0.015
      // Total: 0.005625 + 0.00015 + 0.006 + 0.015 = 0.026775
      cost.should.equal(0.026775);
    });

    it("should handle zero token counts", () => {
      const modelInfo: ModelInfo = {
        supportsPromptCache: true,
        inputPrice: 3.0,
        outputPrice: 15.0,
        cacheWritesPrice: 3.75,
        cacheReadsPrice: 0.3,
      };

      const cost = calculateApiCostAnthropic(modelInfo, 0, 0, 0, 0);
      cost.should.equal(0);
    });
  });

  describe("calculateApiCostOpenAI", () => {
    it.each([
      ["gpt-6.2-sol", 2, 10, 0.1, 4, 15, 0.2],
      ["gpt-6.2-astra", 8, 40, 0.4, 16, 60, 0.8],
    ] as const)("prices %s at the 272K boundary using total input including cached tokens", (id, input, output, cached, longInput, longOutput, longCached) => {
      const info = openAiNativeModels[id];
      expect(calculateApiCostOpenAI(info, 272_000, 1000, 0, 1000))
        .toBeCloseTo((271_000 * input + 1000 * cached + 1000 * output) / 1_000_000);
      expect(calculateApiCostOpenAI(info, 272_001, 1000, 0, 1000))
        .toBeCloseTo((271_001 * longInput + 1000 * longCached + 1000 * longOutput) / 1_000_000);
    });

    it("should calculate basic input/output costs", () => {
      const modelInfo: ModelInfo = {
        supportsPromptCache: false,
        inputPrice: 3.0, // $3 per million tokens
        outputPrice: 15.0, // $15 per million tokens
      };

      const cost = calculateApiCostOpenAI(modelInfo, 1000, 500);
      // Input: (3.0 / 1_000_000) * 1000 = 0.003
      // Output: (15.0 / 1_000_000) * 500 = 0.0075
      // Total: 0.003 + 0.0075 = 0.0105
      cost.should.equal(0.0105);
    });

    it("should handle missing prices", () => {
      const modelInfo: ModelInfo = {
        supportsPromptCache: true,
        // No prices specified
      };

      const cost = calculateApiCostOpenAI(modelInfo, 1000, 500);
      cost.should.equal(0);
    });

    it("should use real model configuration (ClaudeX 3.5 Sonnet)", () => {
      const modelInfo: ModelInfo = {
        maxTokens: 8192,
        contextWindow: 200_000,
        supportsImages: true,
        supportsPromptCache: true,
        inputPrice: 3.0,
        outputPrice: 15.0,
        cacheWritesPrice: 3.75,
        cacheReadsPrice: 0.3,
      };

      const cost = calculateApiCostOpenAI(modelInfo, 2100, 1000, 1500, 500);
      // Cache writes: (3.75 / 1_000_000) * 1500 = 0.005625
      // Cache reads: (0.3 / 1_000_000) * 500 = 0.00015
      // Input: (3.0 / 1_000_000) * (2100 - 1500 - 500) = 0.0003
      // Output: (15.0 / 1_000_000) * 1000 = 0.015
      // Total: 0.005625 + 0.00015 + 0.0003 + 0.015 = 0.021075
      cost.should.equal(0.021075);
    });

    it("should handle zero token counts", () => {
      const modelInfo: ModelInfo = {
        supportsPromptCache: true,
        inputPrice: 3.0,
        outputPrice: 15.0,
        cacheWritesPrice: 3.75,
        cacheReadsPrice: 0.3,
      };

      const cost = calculateApiCostOpenAI(modelInfo, 0, 0, 0, 0);
      cost.should.equal(0);
    });

    it("normalizes modern OpenAI usage shapes into priced stream usage", () => {
      const modelInfo: ModelInfo = {
        supportsPromptCache: true,
        inputPrice: 2,
        outputPrice: 8,
        cacheReadsPrice: 0.5,
      };

      const usage = normalizeOpenAiUsageChunk(modelInfo, {
        input_tokens: 1000,
        output_tokens: 250,
        input_tokens_details: { cached_tokens: 200 },
      });

      usage.inputTokens.should.equal(800);
      usage.outputTokens.should.equal(250);
      usage.cacheReadTokens.should.equal(200);
      usage.totalCost!.should.equal(0.0037);
    });
  });
});
