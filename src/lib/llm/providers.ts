import { createAnthropic } from "@ai-sdk/anthropic";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import type { LanguageModel } from "ai";
import { env } from "@/lib/env";
import { connectionForUse } from "@/lib/providers/store";
import { PROVIDER_BASE_URLS, type ConnectionForUse } from "@/lib/providers/types";

// Provider `local` = Lemonade Server na localhost (API zgodne z OpenAI).
// Providerzy publiczni (Faza 5): własne połączenia użytkownika (OpenRouter, OpenAI,
// Anthropic), base URL stały w kodzie (providers/types.ts), klucz z connectionForUse().

/** "local" albo id ProviderConnection użytkownika. */
export type ProviderRef = string;
export const LOCAL_PROVIDER_REF = "local";

export type ResolvedProvider = { kind: "local" } | { kind: "public"; connection: ConnectionForUse };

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

/** Model providera publicznego. `fetchImpl` podmieniany w testach (bez sieci). */
export function publicModel(connection: ConnectionForUse, fetchImpl?: typeof fetch): LanguageModel {
  const baseURL = PROVIDER_BASE_URLS[connection.type];
  if (connection.type === "ANTHROPIC") {
    return createAnthropic({ baseURL, apiKey: connection.key, fetch: fetchImpl })(connection.model);
  }
  const provider = createOpenAICompatible({
    name: connection.type === "OPENROUTER" ? "openrouter" : "openai",
    baseURL,
    apiKey: connection.key,
    fetch: fetchImpl,
  });
  return provider.chatModel(connection.model);
}

/**
 * Ref sesji -> provider do gatewaya. null = połączenie nie istnieje (usunięte albo cudze).
 * Gość zawsze `local` (userId null).
 */
export async function resolveProvider(
  ref: ProviderRef,
  userId: string | null,
): Promise<ResolvedProvider | null> {
  if (ref === LOCAL_PROVIDER_REF) return { kind: "local" };
  if (!userId) return null;
  const connection = await connectionForUse(userId, ref);
  return connection ? { kind: "public", connection } : null;
}
