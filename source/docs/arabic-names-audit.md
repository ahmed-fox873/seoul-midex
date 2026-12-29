# Arabic country names: audit, 29 December 2026

Method: the 233 country entries in `public/countries/index.json`, each `ar` compared with the
Arabic locale of CLDR (`common/main/ar.xml`, Unicode CLDR main branch, fetched 29 December 2026).
No name was changed by this audit.

- 233 of 233 carry an Arabic name. None is empty and none is Latin script.
- 195 match CLDR exactly.
- 38 differ. Every one of the 38 is a recognised Arabic form rather than a transliteration error:
  either the shorter common name (`السعودية`, `الدنمارك`, `المجر`, `مالاوي`) against CLDR's longer or
  alternative one (`المملكة العربية السعودية`, `الدانمرك`, `هنغاريا`, `ملاوي`), or a descriptive name
  where CLDR keeps a transliteration (`القارة القطبية الجنوبية` against `أنتاركتيكا`).
- Two are deliberate and stay: `فلسطين` (CLDR: `الأراضي الفلسطينية`), and there is no entry for
  `il` at all, by the owner's standing rule that the site names Palestine and only Palestine.
  Checked the same day: zero occurrences of the other name in `src/` or `public/`.

So the audit closes with no change to the data. If a name is ever reported as odd by an Arabic
reader, the comparison above is the starting point, not a rewrite.
