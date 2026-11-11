import { randomBytes } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { env } from "@/lib/env";

// Przechowywanie obrazów za interfejsem, żeby później podmienić dysk na S3 itp.
// Klucz = 32 znaki hex (losowe 128 bitów), plik `<klucz>.png`.

export const IMAGE_KEY = /^[a-f0-9]{32}$/;

export interface StorageAdapter {
  put(key: string, data: Buffer): Promise<void>;
  get(key: string): Promise<Buffer | null>;
  delete(key: string): Promise<void>;
}

export function newImageKey(): string {
  return randomBytes(16).toString("hex");
}

class DiskStorage implements StorageAdapter {
  constructor(private readonly dir: string) {}

  private file(key: string): string {
    if (!IMAGE_KEY.test(key)) throw new Error("Niepoprawny klucz obrazu");
    return path.join(this.dir, `${key}.png`);
  }

  async put(key: string, data: Buffer): Promise<void> {
    await mkdir(this.dir, { recursive: true });
    await writeFile(this.file(key), data);
  }

  async get(key: string): Promise<Buffer | null> {
    try {
      return await readFile(this.file(key));
    } catch {
      return null;
    }
  }

  async delete(key: string): Promise<void> {
    await rm(this.file(key), { force: true });
  }
}

let instance: StorageAdapter | undefined;

export function imageStorage(): StorageAdapter {
  instance ??= new DiskStorage(path.resolve(env().STORAGE_DIR));
  return instance;
}
