# ArcVisione - instrukcje dla Claude Code

Aplikacja webowa do tworzenia kart postaci SillyTavern przy pomocy LLM.
Pełna architektura: `docs/ARCHITECTURE.md`. Plan i fazy: `docs/PLAN.md`.
Stan prac między sesjami: `docs/HANDOFF.md`. Praca w chmurze: `docs/AUTOPILOT.md`.
Zakres obecny: PC autora, dostęp w LAN (`http://IP:3000`) i przez Tailscale (`tailscale serve`).

## Stos
Next.js (App Router) + TypeScript strict, Tailwind + shadcn/ui, next-intl (pl, en),
SQLite + Prisma, Better Auth, Vercel AI SDK, zod, sharp, Vitest.
Bez Dockera na tym etapie. Uruchamianie natywne: `pnpm build && pnpm start`.

## Package manager
- Ten projekt używa **pnpm**, nie npm (wersja przypięta w `package.json` -> `packageManager`).
- Nigdy nie używaj `npm install`, `npm ci` ani `npx`. Używaj `pnpm add`, `pnpm install`, `pnpm exec`, `pnpm dlx`.
- Lockfile: `pnpm-lock.yaml`. Nigdy nie twórz `package-lock.json`.
- Nowe zależności dodawaj jawnie przez `pnpm add` (lub `pnpm add -D` dla dev dependencies).
- Skrypty instalacyjne zależności: tylko zatwierdzone w `pnpm-workspace.yaml` -> `allowBuilds`
  (`pnpm approve-builds <pakiet>`); nowe zatwierdza autor.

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
- Tryb mock (`LOCAL_LLM_MODE=mock`) musi działać zawsze: każda zmiana w gateway / UI kreatora
  sprawdzana także bez Lemonade. W chmurze (brak `localhost:13305`) używaj wyłącznie trybu mock.

## Ciągłość pracy
- Na starcie sesji przeczytaj `docs/HANDOFF.md`.
- Pracuj małymi krokami. **Po każdym skończonym kroku** (testy przechodzą): zaktualizuj
  `docs/HANDOFF.md` (data, co zrobione, konkretny następny krok, blokery) i zrób commit.
  Sesja może zostać przerwana w każdej chwili (limit tokenów), więc HANDOFF nigdy nie może
  być dalej niż jeden krok za kodem.
- Push na gałąź fazy po każdych kilku commitach i zawsze na koniec sesji.
- Commit z prefiksem `WIP:` oznacza pracę przerwaną przez autora bez aktualizacji HANDOFF.
  Zanim ruszysz dalej: porównaj HANDOFF z faktycznym stanem (`git log`, `git diff`, testy),
  napraw to, co zepsute, i uzupełnij HANDOFF.
- Nigdy nie zmieniaj `autopilot.yml`. To przełącznik autora, edytowany tylko na `main`.
- Testy ręczne autora: `docs/TESTS-TODO.md` jako `- [ ]` (nie w HANDOFF). Zaliczony (`[x]` albo
  „ok” od autora) = przeniesienie do `docs/TESTS-DONE.md`.
- Gdy faza jest skończona w zakresie możliwym bez sprzętu autora, ustaw w `HANDOFF.md`
  `status: phase-complete` i wypisz, co autor ma sprawdzić ręcznie.
- Kroki wymagające sprzętu autora (Lemonade, firewall Windows, Tailscale, import do
  SillyTavern) wpisuj do "Blokery", nie obchodź ich.
- Nigdy nie pushuj na `main` i nie mergeuj gałęzi faz. To robi autor.
- Commity z adresem noreply (`git config user.email 323630827+dpiorkowski-cyber@users.noreply.github.com`
  w repo; GitHub odrzuca push z prywatnym e-mailem). Pracujesz tylko w `ArcVisione-dev`; publiczne
  `ArcVisione` aktualizuje wyłącznie autor skryptem `publish-public` (też w chmurze nie ruszać).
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
- pnpm blokuje skrypty instalacyjne; dozwolone są w `pnpm-workspace.yaml` -> `allowBuilds`.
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
- Windows + Claude Code w VS Code: powłoka startuje w `c:\...` (mała litera dysku), a Vitest
  ładuje się wtedy dwa razy i każdy plik testowy pada z "Vitest failed to find the runner".
  `pnpm test` obchodzi to przez `scripts/vitest.mjs` (kanoniczna ścieżka); nie wołaj `pnpm exec vitest`.
- Tryb auto ignoruje szerokie reguły `Bash`: polecenia wysyłaj pojedynczo (bez `&&`, `|`),
  żeby pasowały do wąskich reguł z `.claude/settings.local.json` i nie wymagały zgody.
- Z Fazy 4: tryb mock w `src/lib/llm/mock.ts` (fixture'y `tests/fixtures/<recipeKey>/<scenariusz>/NN.md`,
  poza Prettierem). Better Auth w `src/lib/auth/server.ts`: dwie instancje (HTTP / HTTPS, bo flaga
  `secure` jest stała na instancję), endpointy przez `handleAuthRequest` (nasza kontrola Origin).
  Nowe pola użytkownika = `user.additionalFields` (`input: false` dla wszystkiego, czego klient
  nie może ustawić). Sesja kreatora ma `Owner` (gość / użytkownik) z `currentOwner()`;
  `nsfwAllowed` liczone przy każdym żądaniu. Pola szkicu ustawiane tylko przez serwer
  (`imageKey`, `sourceCardId`) muszą być pominięte w `PUT /draft`.
- Testy wymagające pustej bazy (pierwsze konto = ADMIN) albo route handlerów z sesją:
  `createIsolatedDatabase()` z `tests/setup/isolated-db.ts` + `vi.mock("next/headers")`
  (wzór: `tests/routes-visibility.test.ts`).

- Z Fazy 4.1: kategoria karty to `Card.rating` (SAFE | ADULT | NSFW, `src/lib/cards/rating.ts`),
  nie flaga `nsfw`. Uprawnienia: `allowedRatings` (visibility.ts), `ownerMaxRating`
  (sessions/store.ts; NSFW tylko `providerRef: local`). Kategoria ponad uprawnienia = 403
  `rating_not_allowed`, nigdy ciche obniżenie (wyjątek: uprawnienia wyłączone w trakcie sesji -
  wtedy ostrzeżenie przy zapisie). Karta nigdy nie zawiera ograniczeń treści („keep it SFW”,
  „fade to black”) - kategorię pilnuje aplikacja. Instrukcje dla roleplayu wolno (decyzja autora
  2026-12-08): jako nakazy z konkretem, nigdy zakazy „Do NOT” - postać: sekcja `[Roleplay Notes]`
  w Description (przed `[Intimacy]`), świat: `[How to Play]`, bloki narratora, wpisy `rule`.
  Persona bez instrukcji.
- Parametr recipe `nsfw` = off / limited / on. First Message nigdy nie jest skracany (Small Card,
  kompresor). Kompresor zawsze tworzy nową kartę Small (fork), nie nadpisuje źródła.
- Filtry galerii (`src/lib/cards/filters.ts`) tylko zawężają warunek z visibility.ts (AND).
- `router.refresh()` w kreatorze odradzane (stan rozmowy); świeże dane przez osobny GET
  (`/api/sessions/[id]/rating`). Formularze poza kreatorem: `useRefreshOnFocus`.
- Edycje plików przez `node -e` w Bashu psują backticki (podstawienie komend): skrypty
  jednorazowe zapisuj w `data/tmp/*.mjs` (Write) i uruchamiaj `node data/tmp/...`.
- Katalog projektu jest synchronizowany przez dysk w chmurze, który przy konflikcie zmienia nazwy
  folderów na `nazwa (# Name clash <data> <id> #)` (tak zniknęło `.next/server` i `data/tmp/test`).
  Objaw: 500 „client reference manifest … does not exist”. Najpierw `ls .next` / szukaj
  „Name clash”; naprawa = `pnpm build` + restart. Autor ma wyłączyć z synchronizacji `.next`,
  `node_modules` i `data/` (baza SQLite!). Po `pnpm typecheck` i tak buduj przed restartem.
- Karty NSFW są rozmyte dla każdego, także dla autora (galeria, Moje karty, strona karty),
  do kliknięcia „Odsłoń grafiki” / „Odsłoń kartę” (`?reveal=1`).
- `pnpm start` w tle po `TaskStop` zostawia osierocony `next-server` na porcie 3000 (blokuje
  SQLite przy migracji): sprawdź `Get-NetTCPConnection -LocalPort 3000` i zatrzymaj ten PID.

- Znacznik sceny (`src/lib/cards/scene-header.ts`): pierwsza linia First Message, parametr recipe
  `scene_header` (modern / fantasy / off). Wersja modelu zapamiętana w `draft.scene.model` /
  `Card.sceneHeaderModel` (przełącznik model / stałe); w tekście karty zawsze zwykły tekst.

- Z Fazy 5: klucze API tylko przez `src/lib/crypto.ts` i `connectionForUse` (`providers/store.ts`);
  widoki połączeń (`ConnectionView`) nigdy nie mają pól klucza. Zmiana `APP_ENCRYPTION_KEY` =
  zapisane klucze nie do odczytania (`key_unreadable` / SSE `provider_key`), naprawa: nowy klucz
  w ustawieniach. Testy nigdy nie wołają prawdziwych API: `fetch` wstrzykiwany albo
  `vi.stubGlobal("fetch")`. Nowa trasa z kluczem = sprawdzenie w `tests/key-leak.test.ts`.
- AI SDK domyślnie loguje błąd strumienia (`console.error` z pełną odpowiedzią providera):
  `streamText` w gatewayu ma `onError: () => {}`, a błąd idzie przez zredagowany `providerError`.
- Recipe mają domyślnie `nsfw: on` (przycinane do uprawnień): sesja bez parametru na koncie z NSFW
  i modelem lokalnym jest sesją NSFW. W testach podawaj `nsfw` jawnie.

- Z poprawek 2026-11-21: Description w edytorach dzielony na sekcje tylko jako widok
  (`lib/cards/description-sections.ts`, `joinSections(splitSections(t)) === t`). Modyfikator 2.0:
  model oddaje zmienione sekcje („Description sections”), a do modelu idzie `toModelMessages`
  (pierwsza wiadomość z BIEŻĄCYM szkicem, stare bloki skompaktowane) - kreator robi `flush()`
  szkicu przed wysłaniem. Recipe i ustawienia modelu z panelu admina są w bazie (`RecipeOverride`,
  `AppSetting`) i w pamięci procesu: nowa ścieżka czytająca recipe / `env()` przed `loadSession` /
  `createSession` musi wołać `ensureRuntimeConfig()`. `baseEnv()` = sam .env.
- Bez zgody autora nie używaj Lemonade (także lokalnie) - tylko tryb mock.
- Z poprawek 2026-11-22: liczba tokenów Description z tokenizera Lemonade (`src/lib/llm/tokenize.ts`,
  `POST /api/sessions/[id]/tokens`; poza generacją i kolejką GPU, jak health). Liczba podawana przez
  model jest zaniżona, a znaki/4 myli się dla polskiego - do limitów używaj `countTokens`.
- Pętla powtórzeń modelu: `src/lib/llm/repetition.ts` w gatewayu (przerwanie, SSE `restart`, jedno
  ponowienie, potem błąd `repetition`). Zmiana progów = sprawdzenie na wszystkich fixture'ach
  (`tests/repetition.test.ts`). Fazy Big Card muszą iść w kolejności sekcji DESCRIPTION FORMAT.

- Z Fazy 5.1 (Open World): lorebooki tylko przez `visibility.ts` (`visibleLorebooksWhere`, `canEditLorebook`,
  `lorebookFitsCard`: kategoria karty >= lorebooka, inaczej 403). Tryby kreatora świata sprawdzaj
  `isWorldMode` / `isWorldRecipe`, nie porównaniem z "world". Parametry recipe wypełniane przez aplikację
  (`world_state`, `start_scene`, parametry generatora) nigdy nie przychodzą od klienta. `entryId` /
  `baseLorebookId` w szkicu ustawia tylko serwer; zapis karty świata bierze wpisy ze szkicu NA SERWERZE
  (klient robi `flush()` przed zapisem / eksportem). Generator wpisów (`lorebook-generator`) nie tworzy
  sesji: trasa SSE `/api/lorebooks/[id]/generate`, mock przez `mockScenario`. Dopasowanie kluczy jak w ST
  (`match.ts`): bez całych słów, polskie litery są granicą słowa - klucze z odmianą.
- Z poprawek 2026-12-08: pula imion `name_pool` (`src/lib/names/`) losowana przez serwer -
  `createSession` zawsze nadpisuje wartość od klienta (zapis w `params` = ta sama pula przez sesję),
  generator wpisów losuje przy każdym wywołaniu. Parametr i sekcja `# NAMES` we wszystkich recipe
  poza kompresorem; nowe recipe tworzące imiona też ją dostają (`tests/names.test.ts`).
- `tests/external/` (gitignore): cudze przykłady kart i lorebooków do analizy, tylko lokalnie -
  nigdy fixture w repo.
- Kategoria wpisu `style` (Writing Style): jeden na lorebook (model nadpisuje istniejący w szkicu,
  `mergeEntries`; lint `duplicate_style`), zawsze w kontekście, `position` 4 (@D, głębokość 4),
  bez kluczy; nie liczy się do limitu wpisów stałych. Ustawienia nowych wpisów kreatora tylko przez
  `worldEntryDefaults` (`world-blocks.ts`). Treść wpisów wg `# ENTRY TEMPLATES` w recipe świata i
  generatora.
- Skrypty jednorazowe z heredoc: template literal z `\n` / `\p` i zagnieżdżonymi backtickami psuje się -
  kod z regexami i `\n` wstawiaj przez Edit / Write.

- Z Fazy 5.2: połączenie `TAILNET` (serwer LLM w tailnecie) tylko dla admina (`usableWhere` w
  `providers/store.ts`), adres tylko przez `assertTailnetUrl` (`tailnet-url.ts`: `*.ts.net` /
  100.64.0.0/10 po DNS, także przed każdym żądaniem w gatewayu). NSFW: `ownerMaxRating(owner,
  localModel)` z `providerIsLocalLike` / `connectionIsLocalLike` - tailnet = jak lokalny. Edycja
  karty zapisuje wersję (`cards/versions.ts`) w tej samej transakcji co `updateCard`.

## Komendy
- `pnpm dev` - tryb deweloperski
- `pnpm build && pnpm start` - uruchomienie dla sieci (0.0.0.0:3000)
- `SKRYPTY\start.bat` / `SKRYPTY\stop.bat` - start w tle (build tylko gdy brak / „Name clash”,
  `-Build` wymusza; migracje; logi w `data\logs`) i zatrzymanie (port 3000 + osierocony
  `next start`). `SKRYPTY\db-last-change.bat` - najnowszy znacznik czasu w każdej tabeli
  (tylko odczyt, działa też przy uruchomionym serwerze). Skrypty .bat/.ps1 mają CRLF (`.gitattributes`), teksty bez polskich znaków.
- `SKRYPTY\update-prod.bat` (`-DryRun` = podgląd) - instalacja / aktualizacja produkcji (inny katalog na
  tym PC) z katalogu testowego: kopia (`git ls-files`) albo git (`git archive origin/<gałąź>`).
  Nigdy nie kopiuje `data/`, `.env`, `node_modules`, `.next`; manifest SHA-256 w `data\deploy\` produkcji
  (ręczne zmiany kodu = przerwanie), kopia `data\` + `.env` do `data\backups\<czas>\`, błąd builda /
  migracji = powrót do poprzedniej wersji. Zapamiętany katalog produkcji: `data\update-prod.json`.
  Test: `-Target <katalog>` (bez zapamiętywania), odpowiedzi na stdin.
- Repo: prywatne (praca, gałęzie faz, HANDOFF) = `dpiorkowski-cyber/ArcVisione-dev` (`origin`);
  publiczne `dpiorkowski-cyber/ArcVisione` - nigdy nie pushuj tam ręcznie, tylko skryptem poniżej.
- `SKRYPTY\publish-public.bat` (`-DryRun` = podgląd, `-Target <url>` za pierwszym razem) - publikacja
  `main` do publicznego repo przez `git filter-repo` (bez plików prywatnych i starych fixture'ów,
  e-mail -> noreply). Push bez --force; listy w skrypcie zmieniać tylko świadomie (inne hashe).
  Fixture'y i przykłady: tylko własne treści, bez cudzych postaci / lorebooków (repo publiczne).
- `pnpm exec prisma migrate dev` - migracje (`pnpm db:migrate`)
- `pnpm test` - testy; `pnpm typecheck`, `pnpm lint`, `pnpm format`
- `tailscale serve --bg 3000` - HTTPS w tailnecie

## Status
- [x] Faza 0 - Fundament
- [x] Faza 1 - Recipe Engine + czat z lokalnym LLM
- [x] Faza 2 - Parser, edytor, eksport
- [x] Faza 3 - Zapis kart i galeria
- [x] Faza 4 - Konta, akceptacja, karty prywatne, NSFW (z poprawkami po testach autora)
- [x] Faza 4.1 - Kategorie treści (Safe/+18/NSFW), filtry, import ST, Big/Small Card
- [x] Faza 5 - Własne połączenia API (do testów ręcznych autora, patrz HANDOFF)
- [x] Faza 5.1 - Open World RPG: lorebooki, karty świata, kreatory, generatory (`docs/OPEN-WORLD.md`; do testów ręcznych autora)
- [x] Faza 5.2 - Wersje kart, forki, warianty FM, eksport V3, serwery LLM w tailnecie, kompresja kontekstu, monogram (do testów ręcznych autora)
- [ ] Faza 6 - Społeczność
- [ ] Faza 7 - Utwardzenie i wygoda
- [ ] Faza 8 - Wystawienie do internetu (później)
