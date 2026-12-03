export const RULES_MARKDOWN = `# Skat nach der Kern-Skatordnung (ISkO)

Drei Spieler, 32 Karten (7–A in vier Farben). Ziel: als Alleinspieler mindestens
61 der 120 Augen (A = 11, 10 = 10, K = 4, D = 3, B = 2) einzufahren – oder die
anderen beiden daran zu hindern.

## Ablauf
1. **Geben**: Jeder erhält 10 Karten, zwei gehen in den Skat.
2. **Reizen**: Mittelhand bietet Vorhand an, danach reizt Hinterhand gegen die
   verbliebene Person. Wer zuletzt bietet oder hält, wird Alleinspieler.
   Reizwerte sind alle erreichbaren Spielwerte (18–264).
3. **Skat**: Der Alleinspieler nimmt den Skat auf und drückt zwei Karten – oder
   spielt **Hand** (der Skat bleibt liegen, +1 Gewinnstufe).
4. **Ansage**: Spielart und ggf. Schneider/Schwarz angesagt oder Ouvert.
5. **Spiel**: 10 Stiche zu je drei Karten. Bedienpflicht inklusive **Trumpfzwang**:
   Kann man die geführte Farbe nicht bedienen und hält Trümpfe, muss man stechen.
6. **Wertung**: Grundwert × (Spitzen + Stufen).

## Spielarten
| Spiel | Grundwert | Trümpfe |
|---|---|---|
| Karo | 9 | ♣B ♠B ♥B ♦B + ♦A ♦10 ♦K ♦D ♦9 ♦8 ♦7 |
| Herz | 10 | ♣B ♠B ♥B ♦B + ♥A ♥10 ♥K ♥D ♥9 ♥8 ♥7 |
| Pik | 11 | ♣B ♠B ♥B ♦B + ♠A ♠10 ♠K ♠D ♠9 ♠8 ♠7 |
| Kreuz | 12 | ♣B ♠B ♥B ♦B + ♣A ♣10 ♣K ♣D ♣9 ♣8 ♣7 |
| Grand | 24 | nur die vier Buben (♣B > ♠B > ♥B > ♦B) |
| Null | 23/35/46/59 | keine Trümpfe, Rangfolge A > K > D > B > 10 > 9 > 8 > 7; der Alleinspieler darf keinen Stich machen |
| Ramsch | – | nur Buben; jede/r spielt für sich, meisten Augen verliert (−20, je +10) |

## Spitzen (Matadore)
Die lückenlose Folge der höchsten Trümpfe ab ♣B zählt für den Alleinspieler
(inkl. Skat): „mit N" bei N gehaltenen Spitzen, sonst „ohne N" (fehlende zählen
ebenfalls). Faktor = Spitzen + 1 (Spiel) + Stufen.

## Gewinnstufen
+1 Spiel · +1 Hand · +1 Schneider (Gegenseite ≤ 30 Augen) · +1 Schwarz
(Gegenseite ohne Stich) · +1 Schneider angesagt · +1 Schwarz angesagt · +1 Ouvert
(angesagt, beide Ansagen inklusive; nur bei Hand). Angesagte und verfehlte
Stufen bedeuten Verlust (ISkO 2.5.7).

## Wertung
- Gewonnen: +Spielwert. **Verloren zählt doppelt negativ** (ISkO 5.3).
- **Überreizt**: Der Spielwert muss den Reizwert erreichen – sonst zählt das
  nächste Grundwert-Vielfaches, das ihn erreicht (ISkO 5.4.1).
- **Kontra** verdoppelt, **Re** verdoppelt erneut (nur vor dem ersten Stich).
- In die Liste kommt der Wert des Alleinspielers; beim Ramsch alle drei.

## Sonderfälle
- Alle passen ohne Gebot: **Ramsch** (Vereinsregel) statt eingepasst/Neuteilung.
- Beide anderen passten vor jedem Gebot: **Vorhand darf übernehmen**
  (ISkO 3.3.6) oder einpassen.
`;
