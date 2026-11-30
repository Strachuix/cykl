# Cykl

Cykl to polskojęzyczny, offline-first dziennik obserwacji cyklu, temperatury podstawowej (BBT), śluzu szyjkowego, testów LH i objawów. Aplikacja działa w przeglądarce i może być publikowana statycznie w GitHub Pages.

> **Ważne:** Cykl jest osobistym dziennikiem obserwacji, a nie certyfikowanym urządzeniem medycznym. Prognozy nie zastępują porady medycznej. Aplikacja nie jest samodzielną metodą antykoncepcji.

## Wymagania

- Node.js 22 lub nowszy
- npm
- Nowoczesna przeglądarka z obsługą IndexedDB

## Uruchomienie lokalne

```bash
npm ci
npm run dev
```

Otwórz adres wyświetlony przez Vite. Aby sprawdzić testy i wersję produkcyjną:

```bash
npm test
npm run build
npm run preview
```

Wynikiem kompilacji jest katalog `dist/`. Aplikacja używa ścieżek względnych, więc może działać również pod adresem GitHub Pages z podścieżką repozytorium.

## Publikacja w GitHub Pages

Workflow [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml) uruchamia się po wypchnięciu zmian do gałęzi `main` albo ręcznie przez GitHub Actions. Wykonuje `npm ci`, `npm test` i `npm run build`, a następnie publikuje `dist/`.

1. Wypchnij projekt do repozytorium GitHub na gałąź `main`.
2. W ustawieniach repozytorium otwórz **Settings → Pages** i jako źródło wdrożenia wybierz **GitHub Actions**. To jednorazowe włączenie jest wymagane, zanim workflow będzie mógł utworzyć wdrożenie.
3. Uruchom ponownie workflow **Deploy to GitHub Pages**. Adres aplikacji znajdziesz w wyniku zadania wdrożeniowego. Jeśli wdrożenie kończy się błędem 404, sprawdź ponownie źródło publikacji w **Settings → Pages**.

## Funkcje

- Dzienny wpis: krwawienie i oznaczenie Dnia 1, temperatura, zaburzenia pomiaru, obserwacje śluzu, wiele testów LH, objawy i notatka.
- Poruszanie się między datami oraz widok miesiąca z oznaczeniami obserwacji.
- Wykres temperatury i dodatkowe oznaczenia krwawienia, śluzu oraz testów LH.
- Historia cykli, orientacyjna prognoza, import i eksport danych.
- Jednostki °C i °F, ustawienia celu obserwacji oraz motyw automatyczny, jasny i ciemny.
- Ikony Font Awesome dołączane do aplikacji lokalnie, bez zewnętrznego CDN.
- Opcjonalna blokada PIN i pamięć podręczna aplikacji do pracy offline.

## Prywatność i kopie danych

Wpisy i ustawienia są przechowywane lokalnie w IndexedDB przeglądarki. Aplikacja nie synchronizuje ich z serwerem. Eksportuj regularnie kopię JSON — po wyczyszczeniu danych przeglądarki lub utracie urządzenia odzyskanie wpisów może być niemożliwe.

PIN jest przechowywany jako skrót wyprowadzony z solą, ale **nie szyfruje wpisów** ani nie zastępuje szyfrowania urządzenia. Każda osoba mająca dostęp do profilu przeglądarki może potencjalnie uzyskać dostęp do danych.

## Struktura projektu

```text
src/
  domain/       Typy, czysty silnik obliczeń cyklu i testy Vitest
  storage/      IndexedDB oraz obsługa PIN-u
  ui/           Widoki i style aplikacji
public/         Manifest, ikona i service worker
.github/
  workflows/    Wdrożenie do GitHub Pages
```
