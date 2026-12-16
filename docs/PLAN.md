# ArcVisione - Plan działania

Wersja 0.2 - zakres: sieć domowa + tailnet. Wystawienie do internetu to Faza 8.

Zasada: **każda faza kończy się czymś, co działa end-to-end i da się pokazać.** Najpierw jeden pełny przebieg "koncept -> karta w SillyTavern" na lokalnym modelu, potem konta, galeria i społeczność. Fazy 0-2 to rdzeń. Pomysły spoza planu idą do backlogu (Faza 9).

Szacunki czasowe zakładają pracę z Claude Code po godzinach i są celowo zawyżone.

---

## Faza 0 - Fundament (1-2 wieczory)

**Zakres**
- Repo `arcvisione`, Next.js (App Router, TypeScript strict), Tailwind, shadcn/ui, ESLint, Prettier, Vitest.
- next-intl z routingiem `[locale]` (pl domyślny, en), słowniki `messages/pl.json` i `messages/en.json`, przełącznik języka w nagłówku.
- Prisma z SQLite (`data/arcvisione.db`, tryb WAL), pierwsza migracja, `data/` w `.gitignore`.
- Recipe w `recipes/`, dokumenty w `docs/`, `CLAUDE.md`, `.env.example`.
- Uruchomienie produkcyjne: `pnpm build && pnpm start` na `0.0.0.0:3000`.
- Sieć: reguła firewalla Windows (port 3000, profil prywatny), `tailscale serve --bg 3000`.

**Gotowe, gdy:** strona startowa otwiera się z innego urządzenia w LAN (`http://IP-PC:3000`) i przez tailnet (`https://...ts.net`), przełącznik PL/EN działa, `curl http://localhost:13305/api/v1/models` zwraca model.

**Prompt dla Claude Code:**
> Przeczytaj CLAUDE.md i docs/ARCHITECTURE.md. Zrealizuj Fazę 0 z docs/PLAN.md: projekt Next.js zgodnie ze stosem z sekcji 3, next-intl (pl, en), Prisma z SQLite (zasady przenośności z sekcji 6), Vitest, struktura katalogów z sekcji 9. Bez logiki biznesowej. Na koniec wypisz kroki uruchomienia, w tym firewall Windows i tailscale serve.

---

## Faza 1 - Recipe Engine + czat z lokalnym LLM (3-5 wieczorów)

**Zakres**
- `lib/recipes`: loader, walidacja zod, render (tylko zadeklarowane parametry, makra ST nietknięte, wymuszenie `nsfw=off` dla gościa).
- `lib/llm`: gateway, provider `local`, kolejka, health check, `/api/llm/status`, licznik tokenów.
- **Tryb mock** (`LOCAL_LLM_MODE=mock`, sekcja 5.2 ARCHITECTURE.md) zbudowany **przed** integracją z Lemonade: pierwsze fixture'y pisane ręcznie zgodnie z formatem recipe (scenariusze `happy` i `broken-format` dla trybu `quick`), znacznik "mock" w UI.
- Formularz startowy: tryb, koncept, język rozmowy, język karty, NSFW (nieaktywny dla gościa).
- Ekran kreatora: czat ze streamingiem, przyciski `activities` i komend, wskaźnik kolejki i statusu modelu.
- `CreatorSession` w bazie, identyfikacja przez cookie `guest_id`, wznawianie sesji po odświeżeniu.
- Testy renderera recipe.

**Gotowe, gdy:** w przeglądarce przechodzisz cały szybki kreator na Lemonade i dostajesz bloki Description i First Message; odświeżenie nie gubi rozmowy; dwie przeglądarki naraz ustawiają się w kolejce; ten sam przebieg działa z `LOCAL_LLM_MODE=mock` bez uruchomionego Lemonade.

**Zbieraj fixture'y** (surowe odpowiedzi modelu, poprawne i zepsute) do `tests/fixtures/`.

**Prompt dla Claude Code:**
> Zrealizuj Fazę 1 z docs/PLAN.md zgodnie z sekcjami 5.1 i 5.2 ARCHITECTURE.md. Zacznij od lib/recipes z testami renderera (podstawienie parametrów, wartości domyślne, nieznane {{ x }} zostają, {{char}} i {{user}} zostają, nsfw wymuszone na off dla gościa). Potem gateway z trybem mock i ręcznie napisanymi fixture'ami, potem provider local (Lemonade) i kolejka. Potem UI. Pokaż plan plików przed pisaniem kodu.

---

## Faza 2 - Parser, edytor karty, eksport do SillyTavern (3-4 wieczory)

**Zakres**
- `lib/cards/parser.ts` + testy na fixture'ach.
- Panel karty obok czatu: imię, Description, First Message, tagi, licznik tokenów, ostrzeżenia, tryb ręczny.
- Pasek faz pełnego kreatora z linii `Status:`.
- Upload obrazu przez `sharp`, obraz domyślny.
- `lib/cards/export.ts`: JSON V2 + PNG z chunkiem `chara`; pobieranie bez zapisu w galerii.

**Gotowe, gdy:** pobrany PNG przeciągnięty do SillyTavern importuje postać z imieniem, opisem, first message, tagami i obrazem. Ten test powtarzasz ręcznie po każdej zmianie eksportera.

**Kamień milowy:** od tego momentu aplikacja zastępuje Goose do robienia kart.

---

## Faza 3 - Zapis kart i galeria (2-3 wieczory)

**Zakres**
- `Card`, `Tag`, `CardTag`; zapis z kreatora (gość: tylko publiczna).
- `lib/cards/visibility.ts` od razu z regułami NSFW (gość nigdy nie widzi `nsfw = true`), nawet jeśli w tej fazie nikt jeszcze nie tworzy kart NSFW.
- Galeria: siatka, paginacja, filtr tagów, wyszukiwanie po nazwie.
- Strona karty: podgląd, pobieranie PNG / JSON.
- Edycja i usunięcie karty gościa przez 24 h z tego samego `guest_id`.
- Endpoint obrazów z kontrolą dostępu.

**Gotowe, gdy:** karta zrobiona jako gość pojawia się w galerii i da się ją pobrać z innego urządzenia; po 24 h (test z przesuniętym czasem) edycja jest zablokowana.

---

## Faza 4 - Konta, akceptacja, karty prywatne, NSFW (3-4 wieczory)

**Zakres**
- Better Auth: rejestracja, logowanie, wylogowanie; konto `PENDING` do akceptacji; pierwsze konto = `ADMIN` + `ACTIVE`.
- `/admin/users`: lista oczekujących, akceptuj / odrzuć / zablokuj, link resetu hasła.
- Ustawienia konta: język UI, opcja 18+ z potwierdzeniem pełnoletności.
- Widoczność `PUBLIC` / `PRIVATE`; "Moje karty" (edycja, usuwanie, zmiana widoczności).
- NSFW: kreator z `nsfw: on` dla zalogowanych z 18+, auto-flaga na karcie, rozmyty wariant obrazu generowany na serwerze, odsłanianie kliknięciem.
- Przepięcie kart gościa na konto po akceptacji.
- First Message Builder: wybór z "Moich kart" / galerii (fork), import PNG / JSON.

**Gotowe, gdy:** testy automatyczne potwierdzają, że gość i użytkownik bez 18+ nie dostają karty NSFW ani jej obrazu przez galerię, link bezpośredni, eksport i FM Builder; prywatna karta niedostępna dla innego konta.

---

## Faza 4.1 - Kategorie treści, filtry, import, Big/Small Card (gałąź `phase-4.1`)

Zgłoszone przez autora po testach Fazy 4 (2026-11-12). Decyzje autora: gość widzi tylko Safe;
Stop zachowuje fragment odpowiedzi; konta z obecnym 18+ dostają tylko +18 (NSFW włącza się
osobno); style grafiki: Realistic, Semi-realistic, Anime/Manga, Cartoon/Comic, 3D render,
Painterly/Illustration, Pixel art, Other.

**Kroki** (każdy z testami, commitem i HANDOFF):
1. Tekst w galerii: „Kreator kart postaci do RolePlay'u w SillyTavern prowadzony przez LLM” /
   „An LLM-guided character card creator for SillyTavern roleplay”.
2. Kreator: odstęp pod polem odpowiedzi; przełącznik „Podążaj za tekstem” na górze (ręczne
   przewinięcie w górę go wyłącza); przycisk Stop nad „Wyślij” - przerywa generowanie na
   serwerze, zwalnia kolejkę GPU, fragment odpowiedzi zostaje (oznaczony jako przerwany).
3. Model danych + `visibility.ts`: `Card.rating` SAFE | ADULT (+18) | NSFW (migracja: `nsfw=true`
   -> NSFW, reszta SAFE), `Card.artStyle` (lista wyżej, poza eksportem ST), `Card.cardSize`
   BIG | SMALL (istniejące -> BIG); użytkownik: `showAdult` i `showNsfw` (obecne 18+ -> tylko
   `showAdult`). Reguły: gość = tylko SAFE; konto bez +18 = SAFE; +18 = SAFE + ADULT;
   +18 i NSFW = wszystko (NSFW rozmyte); autor widzi własne. Testy każdej ścieżki.
4. Ustawienia konta: przełączniki „+18” (potwierdzenie pełnoletności) i „NSFW” (wymaga +18).
5. Kreator: ocena treści Safe / +18 / NSFW zamiast NSFW on/off. +18 = sekcja Intimacy
   z ograniczeniami widocznymi w formularzu (tylko dorośli i świadoma zgoda; preferencje,
   dynamika i granice ogólnie, bez opisów aktów i anatomii; bez przemocy, przymusu, krzywdy
   i samookaleczeń, substancji w kontekście intymnym, kazirodztwa, treści nielegalnych).
   NSFW = pełna sekcja, tylko model lokalny. Recipe: parametr intymności off / limited / on.
6. Odznaki: „+18” pomarańczowa, „NSFW” czerwona; rozmywane tylko karty NSFW.
7. Panel filtrów po lewej w galerii i w „Moich kartach”: ocena treści (tylko dozwolone dla
   oglądającego), styl grafiki, Big/Small, przycisk „Odsłoń grafiki” (bez zapamiętywania,
   domyślnie rozmyte); filtry w URL, miejsce na kolejne listy wyboru.
8. Import z SillyTavern i kreator ręczny: (a) PNG/JSON z ST -> wypełnione pola, (b) pusty
   formularz z obrazem; wybór oceny, stylu i rozmiaru; zapis karty bez czatu.
9. Big/Small Card: obecne recipe kreatorów z „Big Card” w nazwie (YAML i UI); nowe recipe
   „Small Card” i recipe kompresji (pliki od autora w `recipes/`); na stronie karty Big
   przycisk „Odchudź kartę” -> sesja z recipe kompresji -> kopia Small (fork).
10. Testy całości, HANDOFF `phase-complete`, lista do ręcznego sprawdzenia.

**Doprecyzowane przez autora w trakcie fazy:**
- +18 (`limited`): ograniczenia dotyczą tylko sposobu pisania karty (Intimacy bez dosłownych
  opisów aktów i anatomii, w granicach akceptowanych przez publiczne modele). Karta nie zawiera
  żadnych zakazów, ostrzeżeń ani instrukcji dla roleplayu - na żadnym poziomie.
- Kategoria ponad uprawnienia jest odrzucana z ostrzeżeniem (zaniżenie NSFW do +18 / Safe grozi
  usunięciem karty i ostrzeżeniem / banem) i linkiem do ustawień w nowej karcie, bez utraty
  danych formularza. Uprawnienia wyłączone w trakcie sesji: ostrzeżenie przy zapisie.
- First Message nigdy nie jest skracany (ani w Small Card, ani przy odchudzaniu).

**Gotowe, gdy:** gość widzi tylko karty Safe; konto z +18 widzi +18 bez rozmycia, NSFW dopiero
po włączeniu NSFW (rozmyte, „Odsłoń grafiki” działa dla strony); filtry ocena / styl / rozmiar
działają w galerii i „Moich kartach”; karta z SillyTavern importuje się do galerii; karta Big
odchudza się do kopii Small; Stop przerywa generowanie bez blokowania kolejki.

---

## Faza 5 - Własne połączenia API (2 wieczory)

**Zakres**
- Ustawienia -> Providerzy: OpenRouter, OpenAI, Anthropic; klucz + test + wybór modelu z listy.
- Szyfrowanie kluczy, maskowanie w UI.
- Wybór providera na starcie kreatora (gość widzi tylko lokalny model).
- Fallback: gdy Lemonade offline, zalogowany dostaje propozycję użycia własnego providera.

**Gotowe, gdy:** ten sam kreator działa na Lemonade i na OpenRouter, a klucz nie pojawia się w żadnej odpowiedzi API ani logu.

**Kroki** (każdy z testami w trybie mock, commitem i HANDOFF; szczegóły plików w HANDOFF):
1. Szyfrowanie kluczy: `APP_ENCRYPTION_KEY` w `env.ts` (32 bajty base64), `src/lib/crypto.ts`
   (AES-256-GCM, `encryptSecret` / `decryptSecret`, `keyHint`). Testy: round-trip, zły tag,
   zły klucz, maska.
2. Połączenia - warstwa danych: `src/lib/providers/` (typy OPENROUTER | OPENAI | ANTHROPIC,
   stałe base URL, zod, CRUD tylko właściciela, odczyt bez klucza). Testy dostępu.
3. Test klucza i lista modeli: wywołanie `/models` providera (stały URL, timeout, `fetch`
   wstrzykiwany w testach), błędy bez treści klucza. Testy na podmienionym `fetch`.
4. API i UI ustawień: `/api/me/providers` (GET lista z maską, POST dodaj + test, PATCH model /
   etykieta, DELETE), strona `/settings/providers`, link w ustawieniach. Klucz nigdy w odpowiedzi.
5. Gateway: `ProviderRef = "local" | <id połączenia>`; model z połączenia (OpenRouter i OpenAI
   przez openai-compatible, Anthropic przez `@ai-sdk/anthropic`), bez kolejki GPU, timeout
   i max tokens dla publicznych; tryb mock obejmuje wszystkich providerów. Redakcja klucza
   w błędach.
6. Sesje: wybór providera na starcie kreatora (gość: tylko lokalny), `providerRef` zapisany
   w sesji; NSFW tylko lokalnie (już w `ownerMaxRating`) - wybór publicznego przy NSFW =
   komunikat; usunięte połączenie = czytelny błąd sesji. Kontekst / limit okna per provider.
7. Fallback: gdy Lemonade offline (health), formularz i kreator proponują własne połączenie;
   przełączenie trwającej sesji na połączenie publiczne (nie dla sesji NSFW).
8. Testy całości (klucz nie wycieka: odpowiedzi API, SSE, błędy), HANDOFF `phase-complete`,
   lista do ręcznego sprawdzenia (prawdziwy klucz OpenRouter - autor).

---

## Faza 5.2 - Wersje kart i eksport V3 (propozycja autora 2026-12-09)

Zakres do potwierdzenia przez autora przed startem (plan plików jak przy każdej fazie).

- Wersjonowanie kart: historia zmian (migawka pól przy każdym zapisie, `Card.version` już
  jest), podgląd i przywrócenie starszej wersji przez właściciela.
- Forki z atrybucją dla wszystkich kart (kolumna `forkedFromId` już jest, dziś używa jej tylko
  kompresor): „Zrób własną wersję” na stronie cudzej karty, link do źródła, licznik forków.
  Fork widoczny wg `visibility.ts` (karta źródłowa niewidoczna = brak linku).
- Warianty First Message dla kart postaci: generowanie kolejnych wariantów w kreatorze /
  edytorze (zapis i eksport `alternate_greetings` już działają, warianty tworzy dziś tylko
  kreator świata).
- Eksport V3 (`chara_card_v3`, chunk PNG `ccv3` obok `chara` V2) z lorebookiem w
  `character_book` (V2 z `character_book` już jest; import V3 też). Po zmianie: ręczny test
  importu w SillyTavern.
- Serwery LLM w tailnecie jako provider (tylko admin): adres OpenAI-compatible podany przez
  admina, dozwolony tylko w tailnecie (`*.ts.net` / 100.64.0.0/10), sprawdzany przy zapisie i
  przy każdym połączeniu (ochrona przed SSRF). Do ustalenia: czy taki serwer traktujemy jak
  lokalny przy kategorii NSFW (dziś NSFW tylko `providerRef: local`).
- Kompresja kontekstu rozmowy kreatora, także lokalnie (Lemonade, `LOCAL_LLM_CONTEXT`) i dla
  providerów z mniejszym oknem: włącza się dopiero wtedy, gdy rozmowa (z rezerwą na odpowiedź)
  przekroczyłaby kontekst (dziś tylko ostrzeżenie z `contextUsage`); wtedy starsze wiadomości
  streszczane / kompaktowane jak w Modyfikatorze 2.0
  (`toModelMessages`). Bieżący szkic karty zawsze w całości. Tryb mock musi to pokrywać.
- Obrazy domyślne: dziś każda karta bez obrazu ma ten sam `public/default-avatar.png`;
  zamiast tego kilka wariantów albo monogram (inicjały imienia na kolorowym tle, kolor z nazwy).
  Dotyczy galerii, strony karty, kreatora i eksportu PNG (`download.ts`).

---

## Faza 6 - Społeczność (2-3 wieczory)

- Ulubione (przełącznik, lista, licznik, sortowanie "popularne").
- Komentarze (plain text, edycja i usuwanie własnych, rate limit); komentarze kart NSFW widoczne tylko dla osób, które widzą kartę.
- Zgłoszenia + `/admin/reports` (ukryj kartę / komentarz, wymuś flagę NSFW).

---

## Faza 7 - Utwardzenie i wygoda (1-2 wieczory)

- Uruchamianie jako usługa (pm2 lub usługa Windows), autostart po restarcie PC.
- Backup `data/` (baza + obrazy) raz dziennie na inny dysk / NAS, test odtworzenia.
- ACL w Tailscale dla udostępnionych znajomych (tylko port 443).
- Nagłówki bezpieczeństwa, CSP, logi bez danych wrażliwych.

---

## Faza 8 - Wystawienie do internetu (później)

- Migracja SQLite -> PostgreSQL (zmiana `provider`, nowe migracje, skrypt przeniesienia danych).
- Docker Compose (app, Postgres, Caddy), VPS lub Cloudflare Tunnel.
- Lemonade dostępny dla VPS tylko przez Tailscale.
- Turnstile dla gości, ostrzejsze limity, regulamin, polityka prywatności, mechanizm zgłoszeń zgodny z DSA.

---

## Faza 9 - Backlog

Zrobione poza backlogiem (dla porządku): edycja recipe z panelu admina (`RecipeOverride`,
poprawki 2026-11-21), `alternate_greetings` i `character_book` w eksporcie V2 (Faza 5.1).
Przeniesione do Fazy 5.2: wersjonowanie, forki, warianty FM, eksport V3, serwery LLM w
tailnecie, kompresja kontekstu, obrazy domyślne / monogram.

- Ręczne testy własnych połączeń API (Faza 5) z prawdziwym kluczem OpenRouter / OpenAI /
  Anthropic - lista w `docs/HANDOFF.md` („Backlog: testy własnych połączeń API”); odłożone
  2026-11-22, bo autor nie ma teraz klucza zewnętrznego modelu.
- Ręczny test na Lemonade szybkiego kreatora 1.4.0 (odłożony przez autora 2026-11-12):
  pytania o obraz w rundzie 1; karta w 3 krótkich odpowiedziach przez „Dalej” (Description,
  First Message, tagi + prompt obrazu); nic nie ucięte, a gdy jednak - „Kontynuuj” dopisuje
  od ostatniego słowa zamiast zaczynać od nowa; tagi i prompt obrazu same w karcie; karta
  ~30% krótsza niż wcześniej.

---

## Ryzyka

| Ryzyko | Co robimy |
|---|---|
| Model gubi format bloków ` ```text ` | fixture'y + testy parsera, tryb ręczny w edytorze |
| PC wyłączony / GPU zajęte grą | health check, status w UI, fallback na własny provider |
| Wyciek NSFW do gościa przez boczną ścieżkę (obraz, eksport, FM Builder) | jedna funkcja `visibility.ts` używana wszędzie + testy dla każdej ścieżki |
| Utrata pliku bazy | backup `data/` w Fazie 7, WAL |
| Rozrost zakresu | twarda kolejność faz, backlog jako parking na pomysły |

---

## Jak pracować z Claude Code

1. Jedna faza = jedna gałąź git, merge do `main` po spełnieniu "Gotowe, gdy".
2. Start sesji: "Przeczytaj CLAUDE.md, docs/HANDOFF.md, docs/ARCHITECTURE.md i fazę X z docs/PLAN.md".
3. Plan plików przed kodem przy każdym większym kroku.
4. Koniec sesji: Claude aktualizuje `docs/HANDOFF.md` (co zrobione, następny krok, blokery), commit i push. Dzięki temu każdą sesję, lokalną czy w chmurze, da się podjąć bez utraty wątku.
5. Po fazie aktualizuj sekcję "Status" w `CLAUDE.md`.
6. Zachowanie kreatora zmieniaj w YAML-ach w `recipes/`, nie w kodzie.

## Praca w chmurze i autopilot

- Ręczna sesja w chmurze: [claude.ai/code](https://claude.ai/code) -> repo ArcVisione -> gałąź fazy -> prompt jak w punkcie 2 powyżej.
- Autopilot (cykliczne zadanie w chmurze, przełącznik `autopilot.yml` na `main`, postęp w `docs/HANDOFF.md`): na razie **niewłączony**. Instrukcja: `docs/AUTOPILOT.md`.
- W chmurze nie ma Lemonade, Windowsa, Tailscale ani SillyTavern: tam zawsze `LOCAL_LLM_MODE=mock`, a kroki wymagające sprzętu trafiają do sekcji "Blokery" w `HANDOFF.md`.
