import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import {
  ConnectionLimitError,
  connectionForUse,
  createConnection,
  deleteConnection,
  getConnection,
  listConnections,
  updateConnection,
} from "@/lib/providers/store";
import { MAX_CONNECTIONS_PER_USER } from "@/lib/providers/types";

// Faza 5 krok 2: połączenia z providerami - dane, szyfrowanie, izolacja kont.

const KEY = "sk-or-v1-TOPSECRETMIDDLEPART-0123456789-zz99";

async function newUser() {
  const { db } = await import("@/lib/db");
  const u = await db.user.create({
    data: {
      email: `${randomUUID()}@test.local`,
      username: randomUUID(),
      name: "P",
      status: "ACTIVE",
    },
  });
  return u.id;
}

let alice = "";
let bob = "";

beforeAll(async () => {
  alice = await newUser();
  bob = await newUser();
});

describe("providers store", () => {
  it("zapis szyfruje klucz, widok nie ma pól klucza", async () => {
    const c = await createConnection(alice, {
      label: "Mój OR",
      type: "OPENROUTER",
      model: "openai/gpt-4o-mini",
      key: KEY,
    });
    expect(c.keyHint).toBe("sk-...zz99");
    expect(Object.keys(c).sort()).toEqual(
      ["baseUrl", "contextLength", "createdAt", "id", "keyHint", "label", "model", "type"].sort(),
    );
    expect(JSON.stringify(c)).not.toContain("TOPSECRET");

    const list = await listConnections(alice);
    expect(list.map((x) => x.id)).toContain(c.id);
    expect(JSON.stringify(list)).not.toContain("TOPSECRET");

    const { db } = await import("@/lib/db");
    const row = await db.providerConnection.findUniqueOrThrow({ where: { id: c.id } });
    const stored = JSON.stringify({
      ...row,
      keyCipher: Buffer.from(row.keyCipher).toString("utf8"),
      keyIv: Buffer.from(row.keyIv).toString("utf8"),
      keyTag: Buffer.from(row.keyTag).toString("utf8"),
    });
    expect(stored).not.toContain("TOPSECRET");
    expect(stored).not.toContain(KEY);

    const use = await connectionForUse(alice, c.id);
    expect(use).toEqual({
      id: c.id,
      type: "OPENROUTER",
      model: "openai/gpt-4o-mini",
      key: KEY,
      baseUrl: null,
    });
  });

  it("cudze połączenie = brak dostępu", async () => {
    const c = await createConnection(alice, {
      label: "A",
      type: "OPENAI",
      model: "gpt-4o-mini",
      key: KEY,
    });
    expect(await getConnection(bob, c.id)).toBeNull();
    expect(await connectionForUse(bob, c.id)).toBeNull();
    expect(await updateConnection(bob, c.id, { label: "hack" })).toBeNull();
    expect(await deleteConnection(bob, c.id)).toBe(false);
    expect((await listConnections(bob)).map((x) => x.id)).not.toContain(c.id);
    expect((await getConnection(alice, c.id))?.label).toBe("A");
  });

  it("aktualizacja etykiety, modelu i klucza; usunięcie", async () => {
    const c = await createConnection(alice, {
      label: "B",
      type: "ANTHROPIC",
      model: "claude-x",
      key: KEY,
    });
    const u = await updateConnection(alice, c.id, {
      label: "B2",
      model: "claude-y",
      key: "sk-ant-NEWKEY-abcdefghij-1234",
    });
    expect(u).toMatchObject({ label: "B2", model: "claude-y", keyHint: "sk-...1234" });
    expect((await connectionForUse(alice, c.id))?.key).toBe("sk-ant-NEWKEY-abcdefghij-1234");
    expect(await deleteConnection(alice, c.id)).toBe(true);
    expect(await getConnection(alice, c.id)).toBeNull();
  });

  it("limit połączeń na konto", async () => {
    const carol = await newUser();
    for (let i = 0; i < MAX_CONNECTIONS_PER_USER; i++) {
      await createConnection(carol, { label: `c${i}`, type: "OPENAI", model: "m", key: KEY });
    }
    await expect(
      createConnection(carol, { label: "over", type: "OPENAI", model: "m", key: KEY }),
    ).rejects.toBeInstanceOf(ConnectionLimitError);
  });
});
