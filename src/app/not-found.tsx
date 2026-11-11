import Link from "next/link";

// Ścieżki spoza [locale] (proxy zwykle przekierowuje na /pl lub /en).
export default function GlobalNotFound() {
  return (
    <html lang="pl">
      <body>
        <main style={{ padding: "2rem", fontFamily: "sans-serif" }}>
          <h1>404</h1>
          <Link href="/">ArcVisione</Link>
        </main>
      </body>
    </html>
  );
}
