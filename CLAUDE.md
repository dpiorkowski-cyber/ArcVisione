# ArcVisione - instrukcje dla Claude Code

Aplikacja webowa do tworzenia kart postaci SillyTavern przy pomocy LLM.
Pełna architektura: `docs/ARCHITECTURE.md`. Plan i fazy: `docs/PLAN.md`.
Zakres obecny: PC autora, dostęp w LAN (`http://IP:3000`) i przez Tailscale (`tailscale serve`).

## Stos
Next.js (App Router) + TypeScript strict, Tailwind + shadcn/ui, next-intl (pl, en),
SQLite + Prisma, Better Auth, Vercel AI SDK, zod, sharp, Vitest.
Bez Dockera na tym etapie. Uruchamianie natywne: `npm run build && npm start`.

## Zasady
- Recipe w `recipes/*.yaml` są źródłem prawdy dla zachowania kreatorów. Nie kopiuj
  promptów do kodu i nie modyfikuj YAML-i bez wyraźnej prośby.
- Renderer szablonów podstawia tylko parametry zadeklarowane w recipe. Makra
  SillyTavern `{{char}}` i `{{user}}` nigdy nie mogą zostać podmienione.
- LLM wołany wyłącznie po stronie serwera, przez `src/lib/llm/gateway.ts`.
  Lemonade działa na `localhost:13305` i nie jest wystawiany do sieci.
- Base URL providerów publicznych (OpenRouter, OpenAI, Anthropic) jest stały w kodzie.
- Klucze API użytkowników: tylko zaszyfrowane (`src/lib/crypto.ts`), nigdy w
  odpowiedziach API ani w logach.
- Widoczność kart (prywatne, NSFW, status) wyłącznie przez `src/lib/cards/visibility.ts`,
  używane w galerii, stronie karty, eksporcie, obrazach i FM Builderze.
  Gość i użytkownik bez 18+ nigdy nie dostaje karty NSFW. Ukrycie w UI to nie zabezpieczenie.
- Dla gościa i użytkownika bez 18+ serwer wymusza `nsfw = off` w kreatorze.
- Konta: nowe konto `PENDING` do akceptacji admina, pierwsze konto w bazie = ADMIN.
- Prisma przenośna na PostgreSQL: bez `String[]`, bez `@db.*`, wartości wyliczeniowe
  jako `String` + zod, JSON jako `String`, bez surowego SQL.
- Wszystkie teksty UI przez next-intl, zawsze w obu słownikach (pl, en).
  Do modelu idą oryginalne komendy z recipe, nie przetłumaczone etykiety.
- Treści użytkowników renderowane jako tekst. Zakaz `dangerouslySetInnerHTML`.
- Obrazy zawsze przez `sharp` (re-encode do PNG, bez metadanych), serwowane przez
  endpoint z kontrolą dostępu.
- Eksport karty: Character Card V2 (`chara_card_v2`), PNG z chunkiem tEXt `chara`.
  Po każdej zmianie eksportera przypomnij o ręcznym teście importu w SillyTavern.
- Ciasteczka: `secure` zależnie od protokołu (HTTPS przez tailscale serve, HTTP w LAN),
  origin weryfikowany względem `APP_ORIGINS`.
- Walidacja wejścia zod-em na każdym endpoincie i server action.
- Parser kart testowany na fixture'ach z `tests/fixtures/`.
- Przed większą zmianą pokaż plan plików, potem pisz kod.
- Nie dodawaj zależności bez uzasadnienia.

## Wersje i pułapki (ustalone w Fazie 0)
- Next.js 16: `src/proxy.ts` zamiast middleware, `cacheComponents` włączone (dane dynamiczne
  w `<Suspense>`), typy `PageProps`/`LayoutProps` z `next typegen`. Przed kodem Next sprawdź
  `node_modules/next/dist/docs/` (patrz `AGENTS.md`).
- Prisma 7: adres bazy w `prisma.config.ts`, nie w `schema.prisma`. Klient generowany do
  `src/generated/prisma` (import `@/generated/prisma/client`), runtime przez adapter
  `@prisma/adapter-better-sqlite3` w `src/lib/db.ts` (jedyne miejsce zależne od SQLite, tam też WAL).
- `DATABASE_URL` liczone od katalogu głównego projektu (`file:./data/arcvisione.db`).
- Tabele Better Auth (`user`, `session`, `account`, `verification`) są w schemacie; w Fazie 4
  porównaj je z wyjściem CLI Better Auth. Relacja User -> CreatorSession to `creatorSessions`.
- npm 11 blokuje skrypty instalacyjne; dozwolone są w `package.json` -> `allowScripts`.
- Zgodność słowników pl/en pilnuje `tests/messages.test.ts`.
- Z Fazy 1: AI SDK 7 - prompt systemowy przez `instructions` (nie jako wiadomość `system`),
  strumień przez `result.stream` (części `text-delta`, `reasoning-delta`, `finish`, `error`).
- Modele z fazą rozumowania (np. Orion) bez `enable_thinking: false` zużywają cały
  `max_tokens` na myślenie i zwracają pusty tekst. Sterowane `LOCAL_LLM_THINKING`
  (`src/lib/llm/providers.ts`). Treść rozumowania nigdy nie idzie do UI ani bazy.
- `LOCAL_LLM_TIMEOUT_MS` to timeout bezczynności (brak nowego tokenu), nie łączny czas.
- Teksty w słownikach next-intl to ICU: makra `{{user}}` trzeba ujmować w apostrofy (`'{{user}}'`).
- Komponenty klienckie z `usePathname()` w layoucie muszą być w `<Suspense>` (cacheComponents).
- Z Fazy 2: szkic karty w `CreatorSession.draft` (`src/lib/cards/schema.ts`), łączony z
  wynikami parsera w `src/lib/cards/draft.ts`; pola edytowane ręcznie nie są nadpisywane
  (wersja modelu trafia do `pending`). `imageKey` ustawia wyłącznie upload, nigdy klient.
- Modele łamią format z recipe (brak etykiet bloków, licznik tokenów w bloku, ucięcie +
  „continue”). Nowe przypadki: najpierw fixture w `tests/fixtures/`, potem poprawka parsera.
- Chunki PNG obsługuje własny `src/lib/cards/png.ts`, nie biblioteki `png-chunks-*`.
- Z Fazy 3: każde zapytanie o karty przez `visibleCardsWhere` / `galleryCardsWhere` /
  `canEditCard` z `visibility.ts` (także obrazy: `imageVisibleTo`). Nowa ścieżka do kart =
  nowy test w `tests/visibility.test.ts`.
- Testy integracyjne używają tymczasowej bazy (`tests/setup/db.ts`, migracje od zera),
  nigdy `data/arcvisione.db`. Zmienne testowe w `vitest.config.mts`.
- Wyszukiwanie po nazwie przez `Card.searchName` (lowercase), bo `mode: insensitive`
  nie działa na SQLite.
- Migracja wymaga zatrzymanego serwera (blokada pliku SQLite).

## Komendy
- `npm run dev` - tryb deweloperski
- `npm run build && npm start` - uruchomienie dla sieci (0.0.0.0:3000)
- `npx prisma migrate dev` - migracje (`npm run db:migrate`)
- `npm test` - testy; `npm run typecheck`, `npm run lint`, `npm run format`
- `tailscale serve --bg 3000` - HTTPS w tailnecie

## Status
- [x] Faza 0 - Fundament
- [x] Faza 1 - Recipe Engine + czat z lokalnym LLM
- [x] Faza 2 - Parser, edytor, eksport
- [x] Faza 3 - Zapis kart i galeria
- [ ] Faza 4 - Konta, akceptacja, karty prywatne, NSFW
- [ ] Faza 5 - Własne połączenia API
- [ ] Faza 6 - Społeczność
- [ ] Faza 7 - Utwardzenie i wygoda
- [ ] Faza 8 - Wystawienie do internetu (później)
