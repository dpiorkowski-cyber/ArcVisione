import { describe, expect, it } from "vitest";
import {
  TailnetUrlError,
  assertTailnetUrl,
  isTailnetIp,
  normalizeTailnetUrl,
  type LookupAll,
} from "@/lib/providers/tailnet-url";

// M7: adres serwera LLM w tailnecie (ochrona przed SSRF). DNS podmieniony - bez sieci.

const code = (fn: () => unknown) => {
  try {
    fn();
  } catch (err) {
    return err instanceof TailnetUrlError ? err.code : "other";
  }
  return null;
};

const fakeLookup =
  (table: Record<string, string[]>): LookupAll =>
  async (host) => {
    const found = table[host];
    if (!found) throw new Error("ENOTFOUND");
    return found.map((address) => ({ address }));
  };

describe("isTailnetIp", () => {
  it("100.64.0.0/10 i fd7a:115c:a1e0::/48", () => {
    expect(isTailnetIp("100.64.0.1")).toBe(true);
    expect(isTailnetIp("100.127.255.254")).toBe(true);
    expect(isTailnetIp("100.63.255.255")).toBe(false);
    expect(isTailnetIp("100.128.0.1")).toBe(false);
    expect(isTailnetIp("127.0.0.1")).toBe(false);
    expect(isTailnetIp("192.168.1.10")).toBe(false);
    expect(isTailnetIp("fd7a:115c:a1e0::1")).toBe(true);
    expect(isTailnetIp("fd7a:115c:a1e1::1")).toBe(false);
    expect(isTailnetIp("::1")).toBe(false);
    expect(isTailnetIp("gpu.ts.net")).toBe(false);
  });
});

describe("normalizeTailnetUrl", () => {
  it("akceptuje *.ts.net i IP Tailscale, usuwa ukośnik na końcu", () => {
    expect(normalizeTailnetUrl(" http://GPU-Box.tail1234.ts.net:8000/api/v1/ ")).toBe(
      "http://gpu-box.tail1234.ts.net:8000/api/v1",
    );
    expect(normalizeTailnetUrl("https://100.101.102.103/v1")).toBe("https://100.101.102.103/v1");
    expect(normalizeTailnetUrl("http://[fd7a:115c:a1e0::5]:8080/v1")).toBe(
      "http://[fd7a:115c:a1e0::5]:8080/v1",
    );
  });

  it("odrzuca adresy spoza tailnetu", () => {
    for (const url of [
      "http://localhost:13305/api/v1",
      "http://127.0.0.1:13305/api/v1",
      "http://192.168.1.10:8000/v1",
      "http://10.0.0.5/v1",
      "http://169.254.169.254/latest",
      "https://api.openai.com/v1",
      "http://ts.net/v1",
      "http://evil.ts.net.example.com/v1",
      "http://gpu-box/v1",
      // Zapisy IPv4 inne niż dziesiętny z kropkami są normalizowane przez URL (0x7f.1 = 127.0.0.1).
      "http://0x7f.1/v1",
      "http://2130706433/v1",
    ]) {
      expect(
        code(() => normalizeTailnetUrl(url)),
        url,
      ).toBe("tailnet_address");
    }
  });

  it("odrzuca złą składnię, login, zapytanie i inne protokoły", () => {
    for (const url of [
      "",
      "gpu.ts.net",
      "ftp://gpu.ts.net/v1",
      "file:///etc/passwd",
      "http://user:pass@gpu.ts.net/v1",
      "http://gpu.ts.net/v1?x=1",
      "http://gpu.ts.net/v1#a",
      `http://gpu.ts.net/${"a".repeat(400)}`,
    ]) {
      expect(
        code(() => normalizeTailnetUrl(url)),
        url,
      ).toBe("tailnet_url_invalid");
    }
  });

  it("przechodzi przez IP w 100.64/10 zapisane w innej formie", () => {
    // 100.100.1.1 jako liczba - URL normalizuje do postaci dziesiętnej.
    expect(normalizeTailnetUrl("http://1684275457/v1")).toBe("http://100.100.1.1/v1");
  });
});

describe("assertTailnetUrl (DNS)", () => {
  it("nazwa *.ts.net musi wskazywać wyłącznie adresy Tailscale", async () => {
    const lookup = fakeLookup({
      "gpu.tail1.ts.net": ["100.101.102.103", "fd7a:115c:a1e0::9"],
      "rebind.tail1.ts.net": ["100.101.102.103", "127.0.0.1"],
      "lan.tail1.ts.net": ["192.168.1.10"],
      "empty.tail1.ts.net": [],
    });
    await expect(assertTailnetUrl("http://gpu.tail1.ts.net:8000/v1/", lookup)).resolves.toBe(
      "http://gpu.tail1.ts.net:8000/v1",
    );
    for (const host of ["rebind", "lan", "empty", "missing"]) {
      await expect(
        assertTailnetUrl(`http://${host}.tail1.ts.net/v1`, lookup),
        host,
      ).rejects.toMatchObject({ code: "tailnet_address" });
    }
  });

  it("IP Tailscale bez zapytania DNS", async () => {
    const lookup: LookupAll = async () => {
      throw new Error("DNS nie powinien być wołany");
    };
    await expect(assertTailnetUrl("http://100.64.0.7:8000/v1", lookup)).resolves.toBe(
      "http://100.64.0.7:8000/v1",
    );
  });
});
