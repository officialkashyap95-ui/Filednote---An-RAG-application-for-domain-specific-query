import dotenv from "dotenv";

dotenv.config({ path: ".env.local" });

const { ollamaLLMProvider } = await import(
  "../src/services/llm/ollama-llm.provider.js"
);

async function testLLMProvider() {
  console.log("Testing Fieldnotes Ollama LLM provider...\n");

  const result = await ollamaLLMProvider.generateText({
    systemPrompt:
      "You are a helpful AI assistant. Answer clearly and concisely.",

    userPrompt:
      "Explain what Retrieval-Augmented Generation (RAG) means in two sentences.",

    temperature: 0.2,
    maxTokens: 150,
  });

  console.log("MODEL:", result.model);
  console.log("\nGENERATED RESPONSE:\n");
  console.log(result.text);

  console.log("\nUSAGE:");
  console.log({
    promptTokens: result.promptTokens,
    completionTokens: result.completionTokens,
    totalDurationNs: result.totalDurationNs,
  });

  console.log("\nLLM PROVIDER TEST PASSED.");
}

testLLMProvider().catch((error) => {
  console.error("LLM provider test failed:", error.message);
  process.exitCode = 1;
});