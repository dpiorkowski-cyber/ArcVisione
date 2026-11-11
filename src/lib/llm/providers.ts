import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import type { LanguageModel } from "ai";
import { env } from "@/lib/env";

// Provider `local` = Lemonade Server na localhost (API zgodne z OpenAI).
// Providerzy publiczni (OpenRouter, OpenAI, Anthropic) dojdą w Fazie 5,
// z base URL wpisanym na stałe w kodzie.

export type ProviderRef = "local";

const LOCAL_PROVIDER_NAME = "lemonade";

export function localModel(): LanguageModel {
  const { LOCAL_LLM_BASE_URL, LOCAL_LLM_MODEL } = env();
  const provider = createOpenAICompatible({
    name: LOCAL_PROVIDER_NAME,
    baseURL: LOCAL_LLM_BASE_URL,
  });
  return provider.chatModel(LOCAL_LLM_MODEL);
}

/**
 * Dodatkowe pola żądania do Lemonade (llama.cpp). `enable_thinking: false`
 * wyłącza fazę rozumowania w modelach, które ją mają; bez tego rozumowanie
 * potrafi zużyć cały limit max_tokens przed właściwą odpowiedzią.
 */
export function localProviderOptions() {
  return {
    [LOCAL_PROVIDER_NAME]: {
      chat_template_kwargs: { enable_thinking: env().LOCAL_LLM_THINKING === "on" },
    },
  };
}
