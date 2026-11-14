import { EncryptionKeyMissingError, decryptSecret, encryptSecret, secretHint } from "@/lib/crypto";
import { db } from "@/lib/db";
import {
  MAX_CONNECTIONS_PER_USER,
  providerTypeSchema,
  type ConnectionForUse,
  type ConnectionView,
  type ProviderType,
} from "./types";

// Połączenia użytkownika z providerami. Każde zapytanie zawsze z `userId` (cudze = brak).
// Klucz: szyfrowany przy zapisie, odszyfrowywany wyłącznie w connectionForUse().

export class ConnectionLimitError extends Error {
  constructor() {
    super("connection_limit");
    this.name = "ConnectionLimitError";
  }
}

/**
 * Zapisanego klucza nie da się odszyfrować (np. zmieniony APP_ENCRYPTION_KEY). Naprawa:
 * nowy klucz w ustawieniach połączenia.
 */
export class ConnectionKeyError extends Error {
  constructor() {
    super("connection_key_unreadable");
    this.name = "ConnectionKeyError";
  }
}

const viewSelect = {
  id: true,
  label: true,
  type: true,
  model: true,
  keyHint: true,
  contextLength: true,
  createdAt: true,
} as const;

function toView(row: {
  id: string;
  label: string;
  type: string;
  model: string;
  keyHint: string;
  contextLength: number | null;
  createdAt: Date;
}): ConnectionView {
  return {
    id: row.id,
    label: row.label,
    type: providerTypeSchema.parse(row.type),
    model: row.model,
    keyHint: row.keyHint,
    contextLength: row.contextLength,
    createdAt: row.createdAt.toISOString(),
  };
}

function encryptedKey(key: string) {
  const secret = encryptSecret(key);
  return {
    keyCipher: secret.cipher,
    keyIv: secret.iv,
    keyTag: secret.tag,
    keyHint: secretHint(key),
  };
}

export async function listConnections(userId: string): Promise<ConnectionView[]> {
  const rows = await db.providerConnection.findMany({
    where: { userId },
    select: viewSelect,
    orderBy: { createdAt: "asc" },
  });
  return rows.map(toView);
}

export async function getConnection(userId: string, id: string): Promise<ConnectionView | null> {
  const row = await db.providerConnection.findFirst({ where: { id, userId }, select: viewSelect });
  return row ? toView(row) : null;
}

export async function createConnection(
  userId: string,
  input: {
    label: string;
    type: ProviderType;
    model: string;
    key: string;
    contextLength?: number | null;
  },
): Promise<ConnectionView> {
  const count = await db.providerConnection.count({ where: { userId } });
  if (count >= MAX_CONNECTIONS_PER_USER) throw new ConnectionLimitError();
  const row = await db.providerConnection.create({
    data: {
      userId,
      label: input.label,
      type: input.type,
      model: input.model,
      contextLength: input.contextLength ?? null,
      ...encryptedKey(input.key),
    },
    select: viewSelect,
  });
  return toView(row);
}

/** null = brak połączenia (albo cudze). */
export async function updateConnection(
  userId: string,
  id: string,
  input: { label?: string; model?: string; key?: string; contextLength?: number | null },
): Promise<ConnectionView | null> {
  const existing = await db.providerConnection.findFirst({
    where: { id, userId },
    select: { id: true },
  });
  if (!existing) return null;
  const row = await db.providerConnection.update({
    where: { id: existing.id },
    data: {
      ...(input.label !== undefined ? { label: input.label } : {}),
      ...(input.model !== undefined ? { model: input.model } : {}),
      ...(input.contextLength !== undefined ? { contextLength: input.contextLength } : {}),
      ...(input.key !== undefined ? encryptedKey(input.key) : {}),
    },
    select: viewSelect,
  });
  return toView(row);
}

/** false = brak połączenia (albo cudze). */
export async function deleteConnection(userId: string, id: string): Promise<boolean> {
  const { count } = await db.providerConnection.deleteMany({ where: { id, userId } });
  return count > 0;
}

/**
 * Jedyne miejsce odszyfrowania klucza. Wynik tylko dla gatewaya / testu klucza,
 * nigdy do odpowiedzi API ani logów.
 */
export async function connectionForUse(
  userId: string,
  id: string,
): Promise<ConnectionForUse | null> {
  const row = await db.providerConnection.findFirst({ where: { id, userId } });
  if (!row) return null;
  let key: string;
  try {
    key = decryptSecret({ cipher: row.keyCipher, iv: row.keyIv, tag: row.keyTag });
  } catch (err) {
    if (err instanceof EncryptionKeyMissingError) throw err;
    console.error(
      "[providers] nie można odszyfrować klucza połączenia (zmieniony APP_ENCRYPTION_KEY?)",
    );
    throw new ConnectionKeyError();
  }
  return { id: row.id, type: providerTypeSchema.parse(row.type), model: row.model, key };
}
