# Security – steinrunde (2026-12-08)

## Bedrohungen und Maßnahmen
| Bedrohung | Maßnahme |
|---|---|
| Fremde Bank/Beutel ausspähen | `viewFor` filtert pro Socket; Ereignisse anderer geschwärzt; Test prüft Frames |
| Züge fälschen, Steine erfinden | Server validiert vollständig (Besitz, Duplikate, Gültigkeit, Tisch→Bank verboten) |
| Doppelte/veraltete Züge | Zugnummer `n` |
| Platz übernehmen | 192-bit Zufallstoken, im DO nur SHA-256; falscher Token → Close 4001 |
| Vorhersagbares Mischen | `crypto.getRandomValues`; Test-Seed nur mit `TEST_HOOKS=1` (live geprüft: ignoriert) |
| XSS über Namen/Notizen | React-Escaping, Steuerzeichen entfernt, Längenlimits, CSP `script-src 'self'` |
| Clickjacking | `frame-ancestors 'none'`, `X-Frame-Options: DENY` |
| Geheimnisse | Keine im Frontend; Deploy-Token nur als Umgebungsvariable |
| Spam/Missbrauch | Drossel für Entwürfe; Räume verfallen; offen: Rate-Limit fürs Anlegen |

Review: `reviews/2026-12-08-security-review.md`.
