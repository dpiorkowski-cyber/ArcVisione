import { z } from "zod";

// Typy połączeń z publicznymi providerami (Faza 5, ARCHITECTURE.md 5.7).
// Base URL jest stały w kodzie - użytkownik podaje tylko etykietę, klucz i model (bez SSRF).

export const PROVIDER_TYPES = ["OPENROUTER", "OPENAI", "ANTHROPIC"] as const;
export const providerTypeSchema = z.enum(PROVIDER_TYPES);
export type ProviderType = z.infer<typeof providerTypeSchema>;

export const PROVIDER_BASE_URLS: Record<ProviderType, string> = {
  OPENROUTER: "https://openrouter.ai/api/v1",
  OPENAI: "https://api.openai.com/v1",
  ANTHROPIC: "https://api.anthropic.com/v1",
};

/** Maks. liczba połączeń na konto. */
export const MAX_CONNECTIONS_PER_USER = 10;

export const connectionLabelSchema = z.string().trim().min(1).max(60);
export const connectionModelSchema = z.string().trim().min(1).max(200);
// Klucz: bez białych znaków w środku (wklejenie z nową linią), rozsądny limit długości.
export const connectionKeySchema = z.string().trim().min(8).max(400).regex(/^\S+$/);

/** Połączenie bez klucza - jedyny kształt, który wychodzi poza serwer. */
export type ConnectionView = {
  id: string;
  label: string;
  type: ProviderType;
  model: string;
  keyHint: string;
  /** Okno kontekstu modelu, jeśli provider je podał. */
  contextLength: number | null;
  createdAt: string;
};

/** Połączenie z odszyfrowanym kluczem - tylko dla gatewaya / testu klucza, nigdy do klienta. */
export type ConnectionForUse = {
  id: string;
  type: ProviderType;
  model: string;
  key: string;
};
