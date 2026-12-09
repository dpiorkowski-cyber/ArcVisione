import { createAnthropic } from "@ai-sdk/anthropic";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import type { LanguageModel } from "ai";
import { env } from "@/lib/env";
import { connectionForUse } from "@/lib/providers/store";
import { TailnetUrlError } from "@/lib/providers/tailnet-url";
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
export function localProviderOptions(name: string = LOCAL_PROVIDER_NAME) {
  return {
    [name]: {
      chat_template_kwargs: { enable_thinking: env().LOCAL_LLM_THINKING === "on" },
    },
  };
}

const TAILNET_PROVIDER_NAME = "tailnet";

/** Opcje żądania serwera w tailnecie (llama.cpp / Lemonade: wyłączenie rozumowania jak lokalnie). */
export function tailnetProviderOptions() {
  return localProviderOptions(TAILNET_PROVIDER_NAME);
}

/**
 * Serwer w tailnecie (M7): własny GPU autora, więc limity czasu, max_tokens i kategoria NSFW
 * jak dla modelu lokalnego. Kolejka GPU Lemonade go nie dotyczy (inna maszyna).
 */
export function isTailnetProvider(provider: ResolvedProvider): boolean {
  return provider.kind === "public" && provider.connection.type === "TAILNET";
}

/** Model lokalny albo serwer w tailnecie (limity jak dla Lemonade). */
export function isLocalLikeProvider(provider: ResolvedProvider): boolean {
  return provider.kind === "local" || isTailnetProvider(provider);
}

/**
 * Model providera publicznego albo serwera w tailnecie. `fetchImpl` podmieniany w testach.
 * TAILNET: `connection.baseUrl` musi być już sprawdzony przez assertTailnetUrl (gateway).
 */
export function publicModel(connection: ConnectionForUse, fetchImpl?: typeof fetch): LanguageModel {
  if (connection.type === "TAILNET") {
    if (!connection.baseUrl) throw new TailnetUrlError("tailnet_url_invalid");
    return createOpenAICompatible({
      name: TAILNET_PROVIDER_NAME,
      baseURL: connection.baseUrl,
      apiKey: connection.key || undefined,
      fetch: fetchImpl,
    }).chatModel(connection.model);
  }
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
