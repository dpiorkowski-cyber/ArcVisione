# Fixture'y odpowiedzi modelu

Surowe odpowiedzi modelu (bez obróbki) do testów parsera kart (Faza 2).
Nazwa: `<recipe>-<etap>-<opis>.<język>.txt`.

| Plik                                  | Model                                     | Opis                                                                                                        |
| ------------------------------------- | ----------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `quick-round1-questions.en.txt`       | TheDrummer Orion 26B (thinking off)       | szybki kreator, runda 1: pytania z domyślnymi; brak bloków karty                                            |
| `first-message-step1-analysis.pl.txt` | TheDrummer Orion 26B (thinking off)       | FM Builder, krok 1: analiza i pytania A/B/C; brak bloków karty                                              |
| `quick-final-card-truncated.en.txt`   | Orion 26B (thinking off, max_tokens 2048) | szybki kreator, gotowa karta ucięta limitem tokenów w połowie bloku Description                             |
| `quick-final-card-continued.en.txt`   | jw.                                       | odpowiedź na „continue”: dokończenie Description w nowym bloku + blok First Message + tagi + lista wymyśleń |

Odstępstwa od formatu z recipe widoczne w `quick-final-card-*` (parser musi je obsłużyć):

- brak etykiet „Description” / „First Message” w linii nad blokami,
- linia „Estimated token count: N” wewnątrz bloku zamiast przed nim (także przed First Message),
- Description rozbity na dwie wiadomości; kontynuacja zaczyna się od `[Sekcja (continued)]`
  i nie łączy się płynnie z urwanym zdaniem, część sekcji powtórzona,
- tagi w linii `**Suggested tags:** a, b, c` (markdown),
- komentarz modelu przed blokami w innym języku (pl) niż karta (en).

Karta „Papa Bruno” (`quick-bruno-*.pl.txt`, quick 1.5.2, Orion 26B, 2026-11-12; imiona
postaci zmienione w fixture'ach):

- Description bez etykiety, `[Basic Info]` w osobnej linii (imię w następnej), podpowiedź
  „Kliknij „next”…” jako ostatnia linia WEWNĄTRZ bloku,
- First Message z etykietą `[First Message]` w nawiasach wewnątrz bloku + ta sama podpowiedź,
- linia `Tags: …` i `[Image Prompt]` z promptem w jednym wspólnym bloku,
- na prośbę użytkownika: cała karta jeszcze raz w trzech blokach (`quick-bruno-full-card-repeat`).

Brakuje jeszcze: karty bez ucięcia, linii `Status:` z pełnego kreatora, odpowiedzi First Message Buildera z blokiem.

## Scenariusze trybu mock

`LOCAL_LLM_MODE=mock` (`src/lib/llm/mock.ts`) odtwarza `<recipeKey>/<scenariusz>/01.md, 02.md, ...`,
jedną odpowiedź na każdą wiadomość użytkownika (po ostatniej powtarza ostatnią).
Scenariusz wybiera `MOCK_SCENARIO`. Pliki to surowe odpowiedzi - poza Prettierem.

| Katalog                       | Opis                                                                  |
| ----------------------------- | --------------------------------------------------------------------- |
| `quick/happy`                 | runda pytań (prawdziwa odpowiedź Orion), potem ręcznie napisana karta |
| `quick/broken-format`         | jw., ale karta bez bloków ```text i z literalnymi `@user`             |
| `builder/happy`               | ręcznie: pytania z linią `Status:`, potem szkic Description           |
| `builder/lemonade-tram`       | prawdziwa Big Card (Orion 26B, builder 1.6.0, thinking off, 2026-11-22): 13 odpowiedzi, sekcja po sekcji, `[First Message Options]`, montaż, Image Prompt |
| `first-message/happy`         | ręcznie: analiza A/B/C, potem blok First Message                      |
| `minimal/happy`               | ręcznie: Small Card od razu (tagi), potem „another first message”     |
| `compressor/happy`            | ręcznie: linia `Tokens: ~X -> ~Y`, Description w tagach, lista pominiętych |
| `modifier/unlabeled-blocks`   | modyfikator: dwa gołe bloki ```text (Description, First Message) bez etykiet |
| `modifier/find-replace`       | modyfikator: poprawki FIND/REPLACE (recipe 1.1), jedna nie pasuje do karty |

Lorebooki (`lorebooks/`): struktura jak z eksportu SillyTavern, treść własna (bez cudzych
lorebooków): `frost-marshal-world-info.json` - nowy eksport z `originalData`, nazwy wpisów tylko
tam; `tide-crown-world-info.json` - stary eksport (pozycje AN, NOT ALL, zduplikowane klucze,
wpisy Ali:Chat).
