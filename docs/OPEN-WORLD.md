# Open World RPG - decyzje i plan

Moduł do tworzenia kart świata (narrator / Game Master) z lorebookiem dla SillyTavern.
Status: **zbieranie decyzji** (autor przechodzi je po kolei). Kod dopiero po zamknięciu wszystkich.
Realizacja: w bieżącej fazie (gałąź `phase-5`), jako Faza 5.1 - Open World RPG.

## Założenia (z analizy szkicu, 2026-12-07)
- To nie jest „symulacja świata”: model nie ma stanu między turami. Pamięć świata = lorebook
  (wpisy na słowa kluczowe) + rozszerzenia ST (podsumowania, wektory, trackery). UI mówi to uczciwie.
- Karta = rdzeń (świat prozą + rola narratora), lorebook = frakcje, miejsca, NPC, wiedza na żądanie.
- Instrukcje twierdzące zamiast list zakazów; wprost obsłużone: model nie gra za `{{user}}`,
  czytelne wypowiedzi wielu NPC (kto mówi), tempo (limit nowych wątków na scenę),
  sytuacja startowa z napięciem (First Message), nazwa karty jako `{{char}}` nie jest osobą.
- Bez „World Recipe YAML” - formatem pośrednim jest szkic karty + wpisy lorebooka.
- Bez automatycznej konwersji dzieł (książka -> karta). Wejście: pomysł / notatki użytkownika.
- Poza zakresem: statystyki, trackery, system relacji, questy jako mechanika.
- Generatory (NPC, miejsca, wydarzenia, plotki, zaczepki fabularne) = generatory **wpisów lorebooka**.

## Decyzje zamknięte
- **D1 zakładka** „Open World RPG” w menu (`/open-world`): krótki opis, rozwijany „Help”
  (jak to działa, import do ST, ustawienia World Info, polecane rozszerzenia, czego się nie
  spodziewać), wejścia: Nowy świat (kreator), Lorebooki (lista + edytor + generatory),
  Persona do świata (istniejący kreator persony).
- **D1a osobne galerie**: `Card.kind` = `CHARACTER` | `WORLD` (String + zod). Galeria główna tylko
  `CHARACTER`; galeria Open World tylko `WORLD` z podpiętym lorebookiem (min. 1 włączony wpis,
  widoczny dla oglądającego) - warunek w `galleryCardsWhere` (`visibility.ts`). Moje karty: oba typy
  z oznaczeniem. Import ST: użytkownik wybiera typ (podpowiedź „świat?”, gdy jest `character_book`).
- **D1b lorebook = osobny byt** (`Lorebook` + `LorebookEntry`), powiązany z kartą jako lorebook
  główny (`Card.lorebookId`, onDelete SetNull); własny eksport jako plik World Info ST;
  można go podpiąć też do zwykłej karty postaci.
- **D1c Help** statyczny, w słownikach pl/en.
- **D2a model**: `Lorebook` (właściciel, nazwa, opis, `rating`, prywatny/publiczny, `scanDepth`,
  `tokenBudget`, `recursiveScanning`); `LorebookEntry` w osobnej tabeli (nazwa, `keys`,
  `secondaryKeys` jako JSON String, `selective`, `content`, `constant`, `enabled`, `position`,
  `insertionOrder`, `priority`, `caseSensitive`, `editedByUser`). Wpis edytowany ręcznie nie jest
  nadpisywany przez model (wersja modelu -> `pending`).
- **D2b**: jeden lorebook może być główny dla wielu kart; podpinanie także cudzych **publicznych**
  lorebooków od razu (sposób - patrz otwarte).
- **D2b sposób**: podpięcie cudzego publicznego lorebooka = **kopia z atrybucją**
  (`sourceLorebookId`, wpisy z `sourceEntryId`), od razu z przyciskiem „Pobierz zmiany ze źródła”:
  nowe wpisy źródła dochodzą, zmienione nadpisują wpisy nieedytowane lokalnie, a przy edytowanych
  (`editedByUser`) wersja źródła trafia do `pending`; wpis usunięty w źródle - oznaczony, nie
  kasowany. Źródło z kategorią ponad kategorię kart = 403 `rating_not_allowed` (bez cichego
  obniżenia); źródło prywatne / usunięte = przycisk nieaktywny z informacją.
- **D2g pola ST spoza specu**: przechowywane w `LorebookEntry.stExtra` (JSON String, bez edycji w
  UI) i oddawane przy eksporcie (plik World Info ST i `extensions` wpisu w `character_book`).
- **D3 instrukcje narratora (wariant A)**: Description = świat prozą, bez reguł.
  `system_prompt` = `{{original}}` + 5-8 zdań roli narratora (twierdząco: konsekwencje, cele NPC,
  najwyżej jeden nowy wątek na scenę, wypowiedź NPC zaczyna się od imienia).
  `post_history_instructions` = `{{original}}` + 1-2 zdania (działania / słowa / myśli `{{user}}`
  tylko od `{{user}}`; odpowiedź kończy się, gdy `{{user}}` może zareagować). Nazwa karty = nazwa
  świata; `{{char}}` nigdy jako osoba. Wyjątek od reguły „karta bez instrukcji” tylko dla `kind =
  WORLD`. Help: ustawienia „Prefer Char. Prompt / Instructions” w ST.
- **D4 role startowe**: kreator świata generuje First Message + 2-4 `alternate_greetings` (inna rola
  gracza i sytuacja, scena z napięciem, koniec gdy `{{user}}` może reagować; znacznik sceny w każdym;
  warianty nigdy nie skracane). Przy wariancie „Utwórz personę do tego startu” (kreator persony z kartą
  i rolą). **a)** pole w szkicu, edytor i eksport `alternate_greetings` dla WSZYSTKICH kart (z backlogu
  Fazy 9), generowanie tylko w kreatorze świata. **b)** import ST zachowuje `alternate_greetings`.
- **D5 szkic kreatora**: wpisy w `draft.lorebook.entries` (edycja ręczna / `pending` jak pola karty).
  **c)** „Zapisz kartę” = jedna transakcja: karta `WORLD` + nowy `Lorebook` (kategoria = karty) +
  powiązanie; ponowny zapis z tej sesji aktualizuje ten sam lorebook. **d)** od razu: start kreatora
  od istniejącego lorebooka (własnego albo kopii publicznego wg D2b), wpisy wczytane do szkicu.
- **D8 budżety i jakość** (po artykule Arcanum RPGs o lorebookach ST, 2026-10):
  **a)** progi miękkie (ostrzeżenie): Description <= 1200 tok., `system_prompt` 150-250, PHI <= 60,
  First Message / wariant 150-400, wpisy na start 8-25, treść wpisu 50-150 (ostrzeżenie > 250),
  klucze 2-6, `constant` <= 2; twarde (zod): `system_prompt` 1000 tok., PHI 300, 300 wpisów,
  treść 8000 znaków, 20 kluczy po 100 znaków. Liczenie przez `countTokens`.
  **b)** ostrzeżenia i „przegląd lorebooka” (też dla importowanych): klucze krótkie / pospolite /
  nazwa karty jako klucz / bez wariantów / zaczynające się od „The / A”, zduplikowane klucze,
  pozycje Author's Note, wpisy ponad budżet, wpisy-dialogi `{{user}}:` / `{{char}}:` w lorebooku karty
  świata - lista z „popraw”, bez automatycznych napraw; **test kluczy**: wklejona wiadomość ->
  które wpisy by się odpaliły (pomysł z CharacterVault, bez ich kodu - GPL-3).
  **c)** pasek „koszt stały” (Description + `system_prompt` + PHI + wpisy `constant`) i budżet
  lorebooka ST (domyślnie 25% kontekstu) względem `LOCAL_LLM_CONTEXT`.
  **d1)** treść nie po angielsku: klucze z formami odmiany + `match_whole_words: false` we wpisie.
  **e)** wpisy NPC i miejsc domyślnie `sticky: 3`.
  **f)** wpis NPC = fakty prozą + 1-2 charakterystyczne kwestie w cudzysłowie (bez Ali:Chat).
  Zasady treści wpisu: jeden temat, samodzielny, zaczyna się od nazwy, pełne zdania w czasie
  teraźniejszym; lorebook = fakty stałe, nie bieżąca fabuła (ta -> Summarize w ST).
  Help na górze: lorebook z pobranej karty działa dopiero po More... -> Import Card Lore;
  obok „Pobierz PNG” od razu „Pobierz lorebook (World Info)”.
- **D9 kreator świata (pełny)**: 0 formularz (tryb, pomysł / notatki, lorebook startowy, język,
  nsfw, znacznik sceny) -> 1 pytania A/B/C (skala, technologia / magia, ton, brutalność, typowa rola
  gracza) -> 2 Description -> 3 narrator (`system_prompt` + PHI: szkielet z recipe + 1-2 zdania pod
  świat) -> 4a frakcje 3-6 -> 4b miejsca 4-8 -> 4c NPC 4-8 -> 4d zasady 1-3 (tu max 2 `constant`)
  -> 4e plotki / zaczepki 3-6 -> 5 First Message + 2-4 warianty -> 6 tagi + prompt obrazu + persona.
  Rundy 4: „Więcej” / „Dalej” / edycja ręczna. Blok wpisu: `### Lorebook entry: <nazwa>`, `Type:`
  (faction / location / npc / rule / rumor / other -> `LorebookEntry.category`), `Keys:`, treść;
  parser po fixture'ach. Kontekst: od 4b model dostaje indeks lorebooka (nazwa, typ, jedno zdanie),
  pełne wpisy tylko na żądanie (jak `toModelMessages` z Modyfikatora 2.0). Tryb Fanowski: kanoniczne
  nazwy z IP, niepewny kanon oznaczany przez model -> znacznik „do sprawdzenia” w panelu (tylko
  ArcVisione, nie w eksporcie).
- **D9d kreator świata szybki - od razu** (osobne recipe, wzór: szybki kreator kart): runda 1
  pytania (z obrazem) -> „Dalej”: A Description + narrator, B lorebook 8-12 wpisów różnych typów,
  C First Message + 2 warianty, D tagi + prompt obrazu, E persona. Ten sam format bloków i parser.
- **D10 generatory wpisów**: jeden mechanizm w zakładce Lorebooki („Generuj wpisy”) i w kreatorze
  („Więcej”). **a)** typy: frakcja, miejsce, NPC, zasada, plotka / zaczepka, własne (polecenie
  tekstem); 1-8 wpisów na uruchomienie. **b)** model dostaje: opis świata (Description podpiętej karty
  `WORLD`, a dla samodzielnego lorebooka - jego opis), indeks lorebooka, pełne wpisy zaznaczone jako
  kontekst. **c)** wyniki = propozycje (dodaj / odrzuć / popraw ręcznie) z przeglądem lorebooka.
  **d)** recipe `lorebook-entry-generator.yaml`, gateway + kolejka GPU, fixture'y mock, „Kontynuuj”.
  **e)** tylko we własnym lorebooku (cudzy -> kopia); nsfw obcinane do kategorii lorebooka i
  uprawnień; działa też dla lorebooków kart postaci. **f)** bez „bieżących wydarzeń” (fabuła ->
  Summarize). **g)** poprawianie ZAZNACZONYCH wpisów („dopisz warianty kluczy”, „skróć”, „przepisz
  po polsku”, „popraw z AI” z przeglądu) - wynik do `pending` przy wpisie.
- **D2c widoczność**: lorebook ma własną prywatność i `rating`, wszystko przez `visibility.ts`
  (`visibleLorebooksWhere`, `canEditLorebook` + testy). Niezmiennik: kategoria karty >= kategoria
  lorebooka (inaczej 403 `rating_not_allowed`, bez cichego obniżania). Eksport / strona karty
  wbudowują lorebook tylko, gdy oglądający go widzi.
- **D2d eksport**: karta -> `data.character_book` (pola standardowe V2); wpisy wyłączone jako
  `enabled: false`. Lorebook osobno -> format World Info ST (fixture:
  `tests/fixtures/Frost Marshal The General  of Ice and Affection's Lorebook.json`).
- **D2e import**: `character_book` z karty ST -> `Lorebook` podpięty do karty; plik World Info ST ->
  samodzielny `Lorebook`.
- **D2f kolejność**: najpierw wszystkie decyzje, potem cały projekt w bieżącej fazie.
- **D6 dwa tryby kreatora**: „Inspirowany” (domyślny: konwencje gatunku / IP, własne nazwy, postaci
  i miejsca) i „Fanowski” (świat z cudzego IP na odpowiedzialność użytkownika, oznaczenie fan work
  w tagach i `creator_notes`; dopuszczenie do publicznej galerii - decyzja w Fazie 8).
- **D7 generatory** wpisów lorebooka jako osobny moduł w zakładce Lorebooki.
- **Persona**: „Persona do świata” przez istniejący kreator persony z kontekstem karty świata.

## Ustalenia z fixture'a World Info ST (2026-12-07)
- Plik ST: `entries` = obiekt z kluczami `uid` (string); pola `key`, `keysecondary`, `comment`,
  `content`, `constant`, `selective`, `selectiveLogic`, `order`, `position` (liczba), `disable`,
  `depth`, `probability`, `useProbability`, `group*`, `sticky`/`cooldown`/`delay`, `uid`,
  `displayIndex`, `extensions`; część pól bywa pominięta (`characterFilter`).
- `originalData` = `character_book` V2, z którego ST zrobił plik (z `name` wpisów). W `entries` ST
  `comment` jest pusty - **ST przy imporcie z karty gubi `name`** -> eksport V2 ustawia tytuł wpisu
  także w `comment`.
- Słabe klucze w przykładzie („General”, „Power”, „Order”) odpalają się ciągle - kreator i
  generatory mają dawać klucze konkretne (nazwy własne, rzadkie słowa).

## Mapowanie ST <-> `character_book` (kod SillyTavern, gałąź release, 2026-12-07)
- Eksport ST (`convertWorldInfoToCharacterBook`, `src/endpoints/characters.js`): `id`=uid, `keys`,
  `secondary_keys`, `comment`, `content`, `constant`, `selective`, `insertion_order`=order,
  `enabled`=!disable, `position` = 0 ? `before_char` : `after_char`, `use_regex: true`; reszta w
  `extensions` (snake_case): `position` (numer 0-7), `exclude_recursion`, `display_index`,
  `probability`, `useProbability`, `depth`, `selectiveLogic`, `outlet_name`, `group`,
  `group_override`, `group_weight`, `prevent_recursion`, `delay_until_recursion`, `scan_depth`,
  `match_whole_words`, `use_group_scoring`, `case_sensitive`, `automation_id`, `role`, `vectorized`,
  `sticky`, `cooldown`, `delay`, `match_*`, `triggers`, `ignore_budget`. Książka: tylko `name`.
- Import ST (`convertCharacterBook`, `public/scripts/world-info.js`; przeczytany ze streszczenia,
  do potwierdzenia testem importu): te same klucze z `extensions`; `extensions.position` wygrywa nad
  `position`; tytuł z `comment` (`name` ignorowane); brak `enabled` = wpis wyłączony; `priority`,
  `case_sensitive` z poziomu wpisu i ustawienia książki (`scan_depth`, `token_budget`,
  `recursive_scanning`) ignorowane.
- Wnioski: tytuł w `name` i `comment`; zawsze `enabled`; `stExtra` -> `extensions` (snake_case) w
  karcie i camelCase w pliku World Info; numer pozycji też w `extensions.position`; bez nadpisywania
  `scan_depth` we wpisach (Help: globalnie 4+); `priority` niewidoczne w UI.

## Decyzje otwarte
- D11: dostęp (gość, NSFW, provider) i Help.
- Treść Help (polecane rozszerzenia - zweryfikować nazwy przy pisaniu).
