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

Brakuje jeszcze: karty bez ucięcia, linii `Status:` z pełnego kreatora, odpowiedzi First Message Buildera z blokiem.
