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
- Import historii z poprzedniej aplikacji: wybierz pliki cykli i wpisów dziennych, a następnie ustaw nasilenie i długość trzech faz krwawienia.
- Jednostki °C i °F, ustawienia celu obserwacji oraz jasny motyw domyślny z opcją ciemnego.
- Ikony Font Awesome dołączane do aplikacji lokalnie, bez zewnętrznego CDN.
- Opcjonalna blokada PIN i pamięć podręczna aplikacji do pracy offline.

## Import historii z poprzedniej aplikacji

Podczas pierwszego uruchomienia wybierz **Zaimportuj dane** zamiast wpisywać daty ręcznie. Później importer jest dostępny również w **Cykle i ustawienia → Import i eksport danych**. Wskaż bezpośrednio pliki `cyclesData_device.json` i `dayEntries_device.json` albo wybierz archiwum ZIP — aplikacja wyszuka te pliki także w jego podfolderach. Opcjonalny plik ustawień z `averagePLength` może być w tym samym archiwum. Jeśli ZIP jest zaszyfrowany, wpisz jego hasło w polu **Hasło do ZIP**. Archiwum jest odczytywane lokalnie; hasło nie jest zapisywane.

Po podglądzie dat początku krwawienia ustaw liczbę dni i nasilenie dla każdej z trzech faz: początku, środka i końca. Wartości początkowe są tylko propozycją. Eksport nie zawiera nasilenia dla poszczególnych dni, dlatego ten sam skonfigurowany profil zostanie zastosowany do każdego zaimportowanego początku. Długość profilu określa liczbę utworzonych dni krwawienia; daty końca z eksportu służą wyłącznie do oszacowania średniej długości. Import nie nadpisuje innych obserwacji zapisanych dla tych samych dat.

## Prywatność i kopie danych

Wpisy i ustawienia są przechowywane lokalnie w IndexedDB przeglądarki. Aplikacja nie synchronizuje ich z serwerem. **Eksportuj regularnie pełną kopię JSON** — można ją później zaimportować do Cyklu i zachowuje wszystkie wpisy oraz ustawienia. Osobny eksport do formatu importu okresów zawiera tylko historię miesiączek, nie pozostałe obserwacje.

Cykl zapisuje automatyczną kopię lokalną po dodaniu początku nowego cyklu i przechowuje maksymalnie 12 ostatnich kopii. Możesz pobrać najnowszą kopię na stronie **Cykle i ustawienia → Import i eksport danych**. Kopia lokalna nie zastępuje eksportu poza przeglądarkę: po wyczyszczeniu danych przeglądarki może zostać utracona razem z wpisami.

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
