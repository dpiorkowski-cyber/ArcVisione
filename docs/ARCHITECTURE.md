# ArcVisione - Roleplay Character Card Creator
## Architektura aplikacji

Wersja 0.2 - 2026-11-11 (zakres: sieć domowa + tailnet, decyzje z sekcji 11 zatwierdzone)

---

## 1. Cel i zakres

Aplikacja webowa, która prowadzi użytkownika przez tworzenie karty postaci do SillyTavern przy pomocy LLM. Logika rozmowy pochodzi z trzech gotowych recipe Goose (YAML). Efekt końcowy: karta gotowa do importu w SillyTavern (PNG z osadzonym JSON lub sam JSON).

**Zakres obecny:** aplikacja działa na PC autora, dostępna w sieci domowej (LAN) i przez Tailscale (tailnet). Wystawienie do internetu to osobny etap (Faza 8 w PLAN.md).

**Trzy tryby (1 recipe = 1 tryb):**

| Tryb | Recipe | Wejście | Wyjście |
|---|---|---|---|
| Pełny kreator | `sillytavern-character-card-builder.yaml` | koncept postaci | Description + First Message + tagi |
| Szybki kreator | `sillytavern-character-card-quick.yaml` | koncept postaci | Description + First Message + tagi + lista "wymyśleń" do weta |
| First Message Builder | `sillytavern-first-message-builder.yaml` | istniejąca karta (Description) | First Message (+ opcjonalnie skrócone Relationships) |

**Role użytkowników:**

| Funkcja | Gość | Zalogowany (zatwierdzony) | Admin |
|---|---|---|---|
| Galeria publicznych kart | tak, **bez kart NSFW** | tak; NSFW po włączeniu 18+ w ustawieniach | jak zalogowany |
| Tworzenie karty | tak, tylko lokalny LLM, **`nsfw: off` wymuszone** | tak, lokalny LLM lub własny provider, NSFW wg wyboru | jak zalogowany |
| Zapis karty | tylko publiczna | publiczna lub prywatna | jak zalogowany |
| Edycja karty po zapisie | 24 h z tego samego cookie | własne karty bez limitu | wszystkie karty |
| Ulubione, komentarze | nie | tak | tak |
| Własne połączenie API | nie | OpenRouter, OpenAI, Anthropic | + serwery w tailnecie |
| Pobranie karty (PNG/JSON) | tak, oprócz NSFW | tak | tak |
| Zatwierdzanie kont, moderacja | nie | nie | tak |

---

## 2. Najważniejsze decyzje architektoniczne

1. **Jeden język w całym stosie: TypeScript.** Frontend i backend w jednym projekcie Next.js.
2. **Recipe jako pliki w repo, nie w kodzie.** Aplikacja ładuje YAML-e z `recipes/`, renderuje `instructions` jako system prompt, a `prompt` jako pierwszą wiadomość użytkownika. Zmiana zachowania kreatora = edycja YAML-a. To samo źródło prawdy działa dalej w Goose.
3. **LLM wołany wyłącznie z serwera.** Przeglądarka nigdy nie zna adresu Lemonade ani kluczy API użytkownika.
4. **Edytor karty jest źródłem prawdy, nie czat.** Odpowiedź modelu jest parsowana do pól karty, ale użytkownik zawsze może poprawić pola przed zapisem.
5. **Lekka infrastruktura na etap LAN: SQLite + natywny Node, bez Dockera.** Aplikacja i Lemonade na tym samym PC, Lemonade tylko na `localhost`. Kod przenośny na PostgreSQL (wszystko przez Prismę, zero surowego SQL, brak typów specyficznych dla jednej bazy).
6. **Jedna kolejka do lokalnego GPU.** Jedna generacja naraz, widoczna pozycja w kolejce.
7. **NSFW filtrowane po stronie serwera.** Widoczność kart NSFW to reguła w warstwie danych, nie tylko rozmycie w UI.

---

## 3. Stos technologiczny

| Warstwa | Wybór | Uzasadnienie |
|---|---|---|
| Framework | Next.js (App Router) + TypeScript (strict) | frontend + API w jednym repo |
| UI | Tailwind CSS + shadcn/ui | gotowe komponenty, łatwe do modyfikacji |
| i18n | next-intl, słowniki `messages/pl.json` i `messages/en.json` | UI w PL i EN od początku |
| Baza danych | SQLite (tryb WAL), plik w `data/` | zero instalacji, backup = kopia pliku |
| ORM | Prisma | migracje, późniejsza zmiana na PostgreSQL przez zmianę `provider` |
| Auth | Better Auth (email + hasło) | sesje w bazie, rozszerzalny model użytkownika |
| LLM SDK | Vercel AI SDK (`ai`, `@ai-sdk/openai-compatible`, `@ai-sdk/openai`, `@ai-sdk/anthropic`) | streaming do UI, jeden interfejs dla wszystkich providerów |
| Parsowanie YAML | `yaml` | ładowanie recipe |
| Obrazy | `sharp` | walidacja, konwersja do PNG, resize, usunięcie metadanych |
| PNG chunki | własny moduł `src/lib/cards/png.ts` (`zlib.crc32` z Node) | osadzenie JSON karty w chunku `chara`; biblioteki `png-chunks-*` bez typów i nieutrzymywane od 2022 |
| Walidacja | `zod` | wejście API, schemat karty, konfiguracja, pola "enum" |
| Uruchamianie | `npm run build && npm start` (opcjonalnie pm2 / usługa Windows) | natywnie, bez narzutu Docker Desktop |
| Dostęp zdalny | Tailscale + `tailscale serve` | HTTPS z certyfikatem `*.ts.net`, bez port forwardingu |

---

## 4. Widok ogólny

```mermaid
flowchart LR
    subgraph PC[PC autora]
        N[Next.js app :3000<br/>UI + API + LLM Gateway]
        D[(SQLite<br/>data/arcvisione.db)]
        I[(Obrazy<br/>data/images)]
        L[Lemonade Server<br/>localhost:13305]
        TS[tailscale serve<br/>:443 -> :3000]
        N --> D
        N --> I
        N -->|http://localhost:13305/api/v1| L
        TS --> N
    end
    LAN[Urządzenia w LAN] -->|http://IP-PC:3000| N
    TN[Urządzenia w tailnecie] -->|https://pc.tailnet.ts.net| TS
    N -->|HTTPS + klucz usera| X[OpenRouter / OpenAI / Anthropic]
    R[recipes/*.yaml] -.ładowane przy starcie.-> N
```

**Dostęp:**
- **LAN:** `http://IP-PC:3000`. Bez HTTPS, więc ciasteczka sesji w tym trybie bez flagi `secure`.
- **Tailnet:** `tailscale serve --bg 3000` wystawia aplikację pod `https://<nazwa-pc>.<tailnet>.ts.net` z certyfikatem od Tailscale. Ciasteczka z flagą `secure`.
- Flaga `secure` ustawiana dynamicznie na podstawie protokołu żądania (`x-forwarded-proto` od `tailscale serve`).
- Oba adresy w `APP_ORIGINS` (lista dozwolonych originów dla Better Auth i weryfikacji Origin).
- **Lemonade nie jest w tailnecie ani w LAN** - nasłuchuje tylko na `localhost`.
- Znajomi spoza domu: udostępnienie maszyny w panelu Tailscale (device sharing) + ACL ograniczający dostęp do portu 443.
- Firewall Windows: port 3000 otwarty tylko dla profilu sieci prywatnej.

---

## 5. Moduły aplikacji

### 5.1 Recipe Engine (`src/lib/recipes/`)

**Ładowanie:** przy starcie wczytuje `recipes/*.yaml`, waliduje zod-em (`version`, `title`, `description`, `instructions`, `prompt`, `activities`, `parameters`), trzyma w pamięci. Klucz recipe = nazwa pliku, wersja = pole `version`.

**Renderowanie szablonu:**
- Podstawia tylko **parametry zadeklarowane** w sekcji `parameters` (`concept`, `card`, `chat_language`, `card_language`, `nsfw`), regexem `\{\{\s*(\w+)\s*\}\}`.
- Nieznane `{{ ... }}` zostają bez zmian, więc makra SillyTavern `{{char}}` / `{{user}}` są bezpieczne.
- Wartości domyślne z `parameters[].default`.
- **Reguła NSFW:** dla gościa i dla zalogowanego bez włączonego 18+ serwer zawsze wymusza `nsfw = off`, niezależnie od tego, co przyszło z formularza.

**Mapowanie na rozmowę:**

| Element recipe | W aplikacji |
|---|---|
| `instructions` (po renderze) | wiadomość `system` |
| `prompt` (po renderze) | pierwsza wiadomość `user` (pokazana jako "Koncept") |
| parametry z `requirement: user_prompt` | pole formularza startowego (koncept / wybór karty) |
| parametry opcjonalne | język rozmowy, język karty, NSFW on/off |
| `activities` | przyciski szybkich akcji pod czatem |
| komendy z instrukcji (`status`, `draft`, `skip`, `back <sekcja>`, `finish`) | przyciski w pełnym kreatorze |

Etykiety przycisków są tłumaczone przez i18n, ale do modelu zawsze idzie oryginalny tekst komendy z recipe (np. `skip`, `you decide`).

### 5.2 LLM Gateway (`src/lib/llm/`)

```
gateway.streamChat({ sessionId, providerRef, messages }) -> stream tokenów
```

**Providerzy:**

| Typ | Konfiguracja | Kto może używać |
|---|---|---|
| `local` | `LOCAL_LLM_MODE=lemonade`, `LOCAL_LLM_BASE_URL=http://localhost:13305/api/v1`, `LOCAL_LLM_MODEL` | wszyscy |
| `local` w trybie mock | `LOCAL_LLM_MODE=mock`, `MOCK_SCENARIO` | dev, testy, sesje w chmurze bez GPU |
| `openrouter` | klucz + model, base URL stały | zalogowani |
| `openai` | klucz + model, base URL stały | zalogowani |
| `anthropic` | klucz + model | zalogowani |

Base URL publicznych providerów jest wpisany w kod, użytkownik podaje tylko klucz i model. Dzięki temu nie ma powierzchni SSRF.

**Tryb mock (`src/lib/llm/mock.ts`):** zamiennik Lemonade dla środowisk bez GPU (testy, CI, sesje Claude Code w chmurze). Działa za tym samym interfejsem co provider `local`, więc UI, kolejka, zapis sesji i parser działają bez zmian.
- Odtwarza po kolei odpowiedzi asystenta z `tests/fixtures/<recipeKey>/<scenario>/` (pliki `01.md`, `02.md`, ...), jedną na każdą wiadomość użytkownika. Po ostatnim pliku powtarza ostatni.
- Scenariusz z `MOCK_SCENARIO` (domyślnie `happy`). Przykładowe scenariusze: `happy` (poprawny format), `broken-format` (brak bloków ` ```text `), `literal-macros` (`@char` zamiast `{{char}}`), `long` (pełny kreator, 12 faz).
- Symuluje streaming: tokeny wysyłane porcjami z opóźnieniem `MOCK_DELAY_MS`.
- Health check w trybie mock zawsze zwraca "online (mock)", a UI pokazuje widoczny znacznik trybu mock.
- Tryb mock jest niedostępny, gdy `NODE_ENV=production` i nie ustawiono jawnie `ALLOW_MOCK=true`.
- Na start fixture'y mogą być ręcznie napisane według formatu z recipe. Prawdziwe odpowiedzi z Lemonade dochodzą w trakcie Fazy 1.

**Kolejka lokalnego GPU:** semafor o pojemności `LOCAL_LLM_CONCURRENCY` (domyślnie 1). UI dostaje pozycję w kolejce przez SSE. Timeout bezczynności (`LOCAL_LLM_TIMEOUT_MS`: maks. czas bez nowego tokenu) i limit `max_tokens`. Faza rozumowania modeli "thinking" domyślnie wyłączona (`LOCAL_LLM_THINKING=off`, w żądaniu `chat_template_kwargs.enable_thinking`); treść rozumowania nie trafia do UI ani bazy.

**Health check:** co 30 s `GET /models` na Lemonade. Status w UI: online / offline / zajęty (kolejka: N).

**Limity (łagodne w LAN/tailnecie, konfigurowalne w `.env`):** sesje gościa dziennie na `guest_id`, wiadomości na sesję, maksymalna długość wiadomości.

**Kontekst:** model lokalny działa z oknem 32k (przetestowany z pełnym kreatorem w Goose). Gateway i tak liczy przybliżone tokeny historii i ostrzega przy ~80% okna, bo providerzy publiczni mogą mieć inne limity.

### 5.3 Card Parser (`src/lib/cards/parser.ts`)

Z ostatniej odpowiedzi asystenta wyciąga strukturę karty, korzystając z formatu wymuszonego przez recipe:
- bloki ` ```text ` z etykietą w linii powyżej (`Description`, `First Message`, `Relationships (@user part)`),
- linia z szacowaną liczbą tokenów przed blokiem Description,
- linia z 5-8 tagami po blokach,
- imię z `[Basic Info] Name:` w Description,
- (pełny kreator) linia `Status:` kończąca wiadomość, do paska faz.

**Wynik:** `{ name, description, firstMessage, tags[], tokenEstimate, relationshipsTrim?, phaseStatus? }` + lista ostrzeżeń.

**Tryb awaryjny:** gdy brak bloków, UI pozwala ręcznie przenieść fragment odpowiedzi do pola karty.

**Walidacja:** automatyczna zamiana literalnych `@char` / `@user` na `{{char}}` / `{{user}}` z informacją, niepusty Description, własny licznik tokenów.

### 5.4 Card Exporter (`src/lib/cards/export.ts`)

**Character Card V2** (`spec: "chara_card_v2"`, `spec_version: "2.0"`):

| Pole V2 | Źródło |
|---|---|
| `name`, `description`, `first_mes`, `tags` | karta |
| `personality`, `scenario`, `mes_example`, `system_prompt`, `post_history_instructions` | puste stringi |
| `alternate_greetings` | `[]` (później: warianty z FM Buildera) |
| `creator` | nazwa użytkownika lub "ArcVisione guest" |
| `creator_notes` | "Created with ArcVisione" |
| `character_version` | wersja karty w aplikacji |
| `extensions` | `{ arcvisione: { cardId, recipe, recipeVersion } }` |

Pola V1 dublowane na najwyższym poziomie JSON-a dla kompatybilności.

**Formaty:** PNG (chunk `tEXt` `chara` = base64(JSON), przed `IEND`) oraz JSON.

### 5.5 Image Service (`src/lib/images/`)

- Upload maks. 5 MB, PNG/JPEG/WebP.
- `sharp`: dekodowanie, konwersja do PNG, przycięcie do 2:3 (512x768), usunięcie metadanych (usuwa też cudze chunki `chara`).
- Brak uploadu: `public/default-avatar.png`.
- Storage: `data/images/` na dysku, za interfejsem `StorageAdapter`.
- Obrazy kart NSFW serwowane przez endpoint z kontrolą dostępu, nie jako pliki statyczne.

### 5.6 Auth i konta (`src/lib/auth/`)

- Better Auth, email + hasło.
- **Rejestracja z akceptacją admina:** nowe konto ma `status = PENDING`, nie może się zalogować (komunikat "konto czeka na akceptację"). Admin zatwierdza lub odrzuca w panelu `/admin/users`.
- **Pierwsze konto w bazie** dostaje automatycznie `role = ADMIN` i `status = ACTIVE`.
- Reset hasła: w etapie LAN przez admina (link resetu generowany w panelu), bez wysyłki maili.
- Ustawienia konta: język UI, **pokaż treści 18+** (domyślnie wyłączone, wymaga potwierdzenia pełnoletności przy włączeniu).
- Gość = anonimowy `guest_id` w podpisanym cookie. Po rejestracji i akceptacji karty z tym `guest_id` mogą zostać przypisane do konta.

### 5.7 Provider Connections (`src/lib/providers/`)

- Typy: OpenRouter, OpenAI, Anthropic. Użytkownik podaje etykietę, klucz i model (lista modeli pobierana z API providera po teście klucza).
- Klucz szyfrowany AES-256-GCM (`APP_ENCRYPTION_KEY` w `.env`), w bazie ciphertext + IV + tag, w UI tylko maska `sk-...a3F9`.
- Klucz nigdy nie wraca do przeglądarki ani do logów.
- Implementacja (Faza 5): `crypto.ts` (szyfrowanie, maska), `providers/types.ts` (stałe base URL),
  `providers/store.ts` (CRUD zawsze `where userId`; `connectionForUse` = jedyne odszyfrowanie,
  błąd odszyfrowania = `ConnectionKeyError`), `providers/check.ts` (test klucza / lista modeli,
  `fetch` wstrzykiwany), trasy `/api/me/providers*`, strona `/settings/providers`.
- Gateway: `ResolvedProvider` (`llm/providers.ts`: `resolveProvider(ref, userId)`), kolejka GPU
  tylko dla `local`, publiczni z `PUBLIC_LLM_MAX_TOKENS` / `PUBLIC_LLM_TIMEOUT_MS`; błędy SDK
  redagowane (`redactSecret`), domyślny log AI SDK (`onError`) wyłączony. Tryb mock obejmuje
  wszystkich providerów.
- Sesja zapisuje `providerRef` (`local` albo id połączenia); NSFW tylko na `local`
  (`ownerMaxRating`). Okno kontekstu: `ProviderConnection.contextLength` (z listy modeli) albo
  `PUBLIC_LLM_CONTEXT`. Fallback: `POST /api/sessions/[id]/provider` (nie dla sesji NSFW).
- (Backlog) serwery w tailnecie z dowolnym base URL tylko dla admina.

### 5.8 Społeczność i NSFW

**Galeria:** siatka kart (obraz, imię, tagi, autor, liczba ulubionych), tagi, wyszukiwanie po nazwie, sortowanie nowe / popularne.

**Reguły NSFW (w warstwie danych, `src/lib/cards/visibility.ts`):**

| Kto | Karty NSFW |
|---|---|
| Gość | niewidoczne nigdzie: galeria, wyszukiwarka, link bezpośredni (404 / "zaloguj się"), eksport, wybór w FM Builderze, obraz |
| Zalogowany bez 18+ | jak gość |
| Zalogowany z 18+ | widoczne, **domyślnie rozmyte** (obraz z blur, opis ukryty); kliknięcie odsłania kartę |
| Autor karty | zawsze widzi własne karty |

- Flaga `nsfw` ustawiana automatycznie, gdy kreator działał z `nsfw: on`. Autor może ją zmienić, admin może ją wymusić.

**Od Fazy 4.1** flagę `nsfw` zastąpiła kategoria `Card.rating`: SAFE | ADULT („+18”) | NSFW.
Gość i konto bez +18 widzą tylko SAFE; +18 (`User.showAdult`) dodaje ADULT bez rozmycia;
+18 i NSFW (`User.showNsfw`) dodaje NSFW (rozmyte). Kreator: parametr recipe `nsfw` = off /
limited / on (= SAFE / ADULT / NSFW; NSFW tylko model lokalny). Kategoria ponad uprawnienia
jest odrzucana (403 `rating_not_allowed`), nie obniżana po cichu; admin ustawia każdą.
Wszystkie reguły w `src/lib/cards/visibility.ts` i `src/lib/cards/rating.ts`.
- Rozmycie robione na serwerze (osobny wariant obrazu z blur), żeby pełny obraz nie trafiał do przeglądarki przed kliknięciem.

**Ulubione** (przełącznik, lista, licznik), **komentarze** (płaskie, plain text, edycja i usuwanie własnych), **zgłoszenia** (karta, komentarz) + panel admina.

---

## 6. Model danych (Prisma, SQLite, przenośny)

Zasady przenośności: brak `String[]` (tagi w osobnej tabeli), brak `@db.*`, pola wyliczeniowe jako `String` walidowane zod-em, JSON jako `String` serializowany w kodzie.

```prisma
datasource db {
  provider = "sqlite"
  url      = env("DATABASE_URL")
}

model User {
  id          String   @id @default(cuid())
  email       String   @unique
  username    String   @unique
  role        String   @default("USER")     // USER | ADMIN
  status      String   @default("PENDING")  // PENDING | ACTIVE | REJECTED | BLOCKED
  showAdult   Boolean  @default(false)      // +18 (Faza 4.1)
  showNsfw    Boolean  @default(false)      // NSFW, działa tylko razem z showAdult
  adultConfirmedAt DateTime?
  locale      String   @default("pl")       // pl | en
  createdAt   DateTime @default(now())
  cards       Card[]
  favorites   Favorite[]
  comments    Comment[]
  connections ProviderConnection[]
  sessions    CreatorSession[]
  // + tabele Better Auth (Session, Account, Verification)
}

model Card {
  id              String   @id @default(cuid())
  ownerId         String?
  guestId         String?
  guestEditUntil  DateTime?          // createdAt + 24 h dla kart gości
  visibility      String             // PUBLIC | PRIVATE
  status          String   @default("ACTIVE") // ACTIVE | HIDDEN | DELETED
  name            String
  searchName      String   @default("") // name małymi literami: wyszukiwanie przenośne SQLite/PostgreSQL
  description     String
  firstMessage    String
  imagePrompt     String?            // tylko w ArcVisione, poza eksportem ST
  rating          String   @default("SAFE") // SAFE | ADULT | NSFW (Faza 4.1)
  artStyle        String?            // styl grafiki, poza eksportem ST
  cardSize        String   @default("BIG")  // BIG | SMALL
  imageKey        String?
  tokenEstimate   Int?
  version         Int      @default(1)
  sourceRecipe    String?
  sourceRecipeVer String?
  forkedFromId    String?
  createdAt       DateTime @default(now())
  updatedAt       DateTime @updatedAt
  tags            CardTag[]
  favorites       Favorite[]
  comments        Comment[]
  @@index([visibility, status, rating, createdAt])
}

model Tag {
  id    String    @id @default(cuid())
  name  String    @unique   // lowercase
  cards CardTag[]
}

model CardTag {
  cardId String
  tagId  String
  @@id([cardId, tagId])
}

model Favorite {
  userId    String
  cardId    String
  createdAt DateTime @default(now())
  @@id([userId, cardId])
}

model Comment {
  id        String   @id @default(cuid())
  cardId    String
  userId    String
  body      String
  status    String   @default("ACTIVE") // ACTIVE | HIDDEN | DELETED
  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt
}

model CreatorSession {
  id            String   @id @default(cuid())
  userId        String?
  guestId       String?
  recipeKey     String   // builder | quick | first-message
  recipeVersion String
  params        String   // JSON: chat_language, card_language, nsfw, concept/card
  providerRef   String   // "local" albo id ProviderConnection
  messages      String   // JSON: [{role, content, createdAt}]
  draft         String?  // JSON: ostatni wynik parsera
  cardId        String?
  status        String   // ACTIVE | FINISHED | ABANDONED
  createdAt     DateTime @default(now())
  updatedAt     DateTime @updatedAt
}

model ProviderConnection {
  id        String   @id @default(cuid())
  userId    String
  label     String
  type      String   // OPENROUTER | OPENAI | ANTHROPIC
  model     String
  keyCipher Bytes
  keyIv     Bytes
  keyTag    Bytes
  keyHint   String
  createdAt DateTime @default(now())
}

model Report {
  id         String   @id @default(cuid())
  targetType String   // CARD | COMMENT
  targetId   String
  reporterId String
  reason     String
  resolved   Boolean  @default(false)
  createdAt  DateTime @default(now())
}

model RateLimitEvent {
  id        String   @id @default(cuid())
  subject   String   // guest:..., user:..., ip:...
  action    String   // session_start | message | comment | card_save
  createdAt DateTime @default(now())
  @@index([subject, action, createdAt])
}
```

Zapis wiadomości sesji: raz po zakończeniu streamu odpowiedzi (nie przy każdym tokenie), żeby nie obciążać SQLite.

---

## 7. Przepływy

### 7.1 Tworzenie karty (pełny / szybki kreator)

```mermaid
sequenceDiagram
    participant U as Użytkownik
    participant UI as Next.js UI
    participant API as API / Gateway
    participant LLM as Lemonade / Provider
    U->>UI: tryb, koncept, języki, NSFW, (obraz), provider
    UI->>API: POST /api/sessions
    API->>API: wymuszenie nsfw=off dla gościa / bez 18+
    API->>API: render recipe -> system + pierwsza wiadomość
    API->>LLM: stream chat (kolejka GPU, jeśli local)
    LLM-->>UI: stream odpowiedzi (SSE)
    loop wywiad
        U->>UI: odpowiedź / przycisk akcji
        UI->>API: POST /api/sessions/:id/messages
        API->>LLM: historia + nowa wiadomość
        LLM-->>UI: stream
    end
    API->>API: parser wykrywa bloki Description / First Message
    UI->>U: panel "Karta" wypełniony, gotowy do edycji
    U->>UI: poprawki + Zapisz (publiczna / prywatna)
    UI->>API: POST /api/cards
    U->>UI: Pobierz PNG / JSON
```

**Ekran kreatora:** po lewej czat z przyciskami akcji, po prawej panel karty (obraz, imię, Description, First Message, tagi, licznik tokenów, ostrzeżenia). W pełnym kreatorze pasek faz z linii `Status:`.

### 7.2 First Message Builder

1. Źródło karty: "Moje karty", galeria publiczna (zapis jako fork, z poszanowaniem reguł NSFW), wklejenie Description albo import PNG/JSON.
2. Description trafia do parametru `{{ card }}`.
3. Po zatwierdzeniu First Message zapisywany do karty. Zaakceptowane skrócenie Relationships pokazywane jako diff i podmieniane w Description.
4. Warianty z "another variant" mogą trafić do `alternate_greetings`.

### 7.3 Zapis i widoczność

- **Gość:** tylko `PUBLIC`, tylko `nsfw = false`. Edycja i usunięcie przez 24 h z tego samego `guest_id`, potem karta zamrożona.
- **Zalogowany:** `PUBLIC` / `PRIVATE`, pełna edycja własnych kart, soft delete.
- **Prywatna karta:** dostęp tylko dla właściciela i admina, sprawdzane w każdym zapytaniu.

### 7.4 Rejestracja

```
rejestracja -> status PENDING -> admin w /admin/users: Akceptuj / Odrzuć
           -> ACTIVE: logowanie możliwe, karty z guest_id przypięte do konta
```

---

## 8. Bezpieczeństwo (etap LAN + tailnet)

| Zagrożenie | Środek |
|---|---|
| Dostęp do Lemonade z sieci | Lemonade tylko na `localhost`, aplikacja jedyną drogą do modelu |
| Dostęp do PC przez tailnet | device sharing + ACL tylko na port 443; firewall Windows: port 3000 tylko w profilu prywatnym |
| Nadużycie GPU | kolejka, limity na `guest_id` / usera, `max_tokens`, timeout |
| Kradzież kluczy API | AES-256-GCM, klucz główny poza bazą, brak zwrotu klucza do klienta i logów |
| SSRF | base URL providerów stały w kodzie |
| Wyciek NSFW do gości | filtr w warstwie danych + kontrolowany endpoint obrazów + testy dla gościa / usera bez 18+ |
| XSS | treści jako tekst, brak `dangerouslySetInnerHTML`, CSP |
| IDOR | autoryzacja w warstwie danych |
| Złośliwe obrazy | `sharp` re-encode, limity, losowe nazwy plików |
| CSRF | same-site cookies, weryfikacja Origin względem `APP_ORIGINS` |
| Utrata danych | kopia `data/` (baza + obrazy) np. raz dziennie na inny dysk / NAS |

Kwestie prawne (DSA, RODO, regulamin) wracają przy wystawieniu do internetu.

---

## 9. Struktura repozytorium

```
arcvisione/
├── CLAUDE.md
├── autopilot.yml                 # przełącznik autopilota (edytuje tylko autor, na main)
├── docs/
│   ├── ARCHITECTURE.md
│   ├── PLAN.md
│   ├── HANDOFF.md                # stan prac między sesjami + przełącznik autopilota
│   └── AUTOPILOT.md              # instrukcja włączenia pracy w chmurze
├── recipes/
│   ├── sillytavern-character-card-builder.yaml
│   ├── sillytavern-character-card-quick.yaml
│   └── sillytavern-first-message-builder.yaml
├── messages/
│   ├── pl.json
│   └── en.json
├── prisma/
│   └── schema.prisma
├── public/
│   └── default-avatar.png
├── data/                         # w .gitignore: baza SQLite + obrazy
├── src/
│   ├── app/
│   │   └── [locale]/
│   │       ├── page.tsx                      # galeria
│   │       ├── cards/[id]/page.tsx
│   │       ├── create/page.tsx               # wybór trybu
│   │       ├── create/[mode]/page.tsx        # full | quick | first-message
│   │       ├── create/session/[id]/page.tsx  # kreator (czat + karta)
│   │       ├── me/cards/page.tsx
│   │       ├── me/favorites/page.tsx
│   │       ├── settings/page.tsx             # język, 18+
│   │       ├── settings/providers/page.tsx
│   │       ├── admin/users/page.tsx          # akceptacja kont
│   │       ├── admin/reports/page.tsx
│   │       └── (auth)/login, register
│   │   └── api/
│   │       ├── sessions/route.ts
│   │       ├── sessions/[id]/messages/route.ts   # SSE
│   │       ├── sessions/[id]/draft/route.ts      # zapis szkicu karty z edytora
│   │       ├── sessions/[id]/image/route.ts      # upload obrazu (sharp)
│   │       ├── sessions/[id]/export/route.ts     # pobranie PNG/JSON przed zapisem karty
│   │       ├── cards/[id]/export/route.ts        # ?format=png|json
│   │       ├── images/[key]/route.ts             # serwowanie z kontrolą dostępu
│   │       └── llm/status/route.ts
│   ├── components/
│   │   ├── creator/  (ChatPane, ActionBar, CardPanel, PhaseStatus, QueueBadge)
│   │   ├── cards/    (CardTile, CardGrid, CardEditor, NsfwGate)
│   │   └── ui/
│   ├── i18n/         (konfiguracja next-intl)
│   ├── lib/
│   │   ├── recipes/  (loader.ts, render.ts, schema.ts)
│   │   ├── llm/      (gateway.ts, providers.ts, mock.ts, queue.ts, health.ts, tokens.ts)
│   │   ├── cards/    (parser.ts, export.ts, png.ts, schema.ts, visibility.ts)
│   │   ├── images/   (process.ts, storage.ts)
│   │   ├── auth/
│   │   ├── crypto.ts
│   │   ├── ratelimit.ts
│   │   └── db.ts
│   └── server/       # server actions
├── tests/
│   ├── fixtures/
│   │   └── <recipeKey>/<scenario>/01.md, 02.md, ...   # używane przez parser i tryb mock
│   └── *.test.ts
└── .env.example
```

---

## 10. Konfiguracja (`.env.example`)

```bash
DATABASE_URL=file:../data/arcvisione.db
APP_ORIGINS=http://192.168.1.10:3000,https://pc-name.tailnet-name.ts.net
APP_ENCRYPTION_KEY=           # 32 bajty base64
BETTER_AUTH_SECRET=
DEFAULT_LOCALE=pl

LOCAL_LLM_MODE=lemonade       # lemonade | mock
LOCAL_LLM_BASE_URL=http://localhost:13305/api/v1
LOCAL_LLM_MODEL=              # model z 32k kontekstu, nazwa z GET /api/v1/models
MOCK_SCENARIO=happy
MOCK_DELAY_MS=20
LOCAL_LLM_CONTEXT=32768
LOCAL_LLM_CONCURRENCY=1
LOCAL_LLM_MAX_TOKENS=2048
LOCAL_LLM_TIMEOUT_MS=180000        # maks. czas bez nowego tokenu
LOCAL_LLM_THINKING=off

GUEST_SESSIONS_PER_DAY=10
GUEST_MESSAGES_PER_SESSION=80
GUEST_EDIT_HOURS=24

STORAGE_DIR=./data/images
```

---

## 11. Decyzje (zatwierdzone 2026-11-11)

| # | Temat | Decyzja |
|---|---|---|
| 1 | Uruchomienie | SQLite + natywny Node na PC, bez Dockera; PostgreSQL + Docker dopiero przy wystawieniu do internetu |
| 1b | Dostęp zdalny | Tailscale od początku (`tailscale serve`, HTTPS `*.ts.net`) |
| 2 | Dostęp w LAN | `http://IP-PC:3000`, bez HTTPS |
| 3 | Karty gości | edycja i usunięcie przez 24 h z tego samego cookie, potem zamrożone |
| 4 | NSFW | goście nie widzą kart NSFW; zalogowani po włączeniu 18+ w ustawieniach; karty domyślnie rozmyte, odsłaniane kliknięciem |
| 4b | NSFW w kreatorze gościa | wymuszone `nsfw: off`, przełącznik nieaktywny z podpowiedzią o koncie |
| 5 | Providerzy publiczni | OpenRouter, OpenAI, Anthropic |
| 6 | Język UI | PL + EN od początku (next-intl) |
| 7 | Rejestracja | otwarta, ale konto aktywne dopiero po akceptacji admina; pierwsze konto = admin |
| - | Model lokalny | model z 32k kontekstu, przetestowany z recipe w Goose |
| 8 | Praca bez GPU | tryb mock providera `local` odtwarzający fixture'y |
| 9 | Praca w chmurze | Claude GitHub App na repo (bez `gh`); autopilot opcjonalny, przełącznik `autopilot.yml` na `main`, postęp w `docs/HANDOFF.md` na gałęzi fazy, instrukcja w `docs/AUTOPILOT.md` |
