# TWRCTRL-PL — Przeglądarkowy Symulator Kontroli Lotniska (Offline PWA) z Radiem Głosowym VHF

Przeglądarkowy symulator pracy kontrolera wieży (**Tower**) i kołowania (**Ground**) inspirowany [twrctrl.com](https://twrctrl.com/), stworzony dla polskich portów lotniczych, działający **w 100% offline (PWA)** po pierwszym załadowaniu oraz wyposażony w **głosowy odczyt i nadawanie korespondencji radiowej VHF**.

## Główne funkcje

- **Polskie lotniska z realistycznymi układami i procedurami:**
  - **EPWA (Warszawa-Okęcie, `118.305 MHz`)** — krzyżujące się drogi startowe `15/33` (3690 m) i `11/29` (2800 m), równoległe drogi `A`, `E`, szybkie zjazdy `S1–S3` i `N1–N2`, ochrona skrzyżowania pasów i wymóg zgody `CROSS` przy przecinaniu pasa.
  - **EPKK (Kraków-Balice, `123.255 MHz`)** — pas `07/25` (2550 m), droga równoległa `A`, szybkie zjazdy `B2` / `D`, bramki terminala oraz stanowiska wojskowe/oddalone (`START`).
  - **EPGD (Gdańsk-Rębiechowo, `118.100 MHz`)** — pas `11/29` (2800 m), szybkie zjazdy `D`, `A1`, `E`, `G`, bramki `1–5` z wypychaniem (`PSHBK`) i stanowiska `31–33` z własnym rozruchem (`START`).
- **Dwuwarstwowe radio głosowe VHF działające offline (Web Audio DSP + TTS):**
  - Każdy meldunek pilota i zgoda wieży są odczytywane głosem w realistycznej frazeologii **ICAO (EN)** lub **polskiej (PL)**.
  - Tor audio Web Audio API generuje kliknięcie blokady szumów (*squelch*), szum nośnej VHF, lekki pomruk kabiny pilotów oraz ostrzeżenie heterodyny przy wejściu w nadawanie pilota.
  - Tryb **System SpeechSynthesis + VHF Overlay** oraz wbudowany, 100% offline'owy syntezator **Formant PCM DSP** przepuszczany przez filtr pasmowy **320–2950 Hz** z kompresją AM.
- **Opcjonalne sterowanie głosowe Push-To-Talk (PTT):**
  - Przytrzymaj przycisk **PTT** lub klawisz **Prawy Ctrl**, aby wydać instrukcję głosem (z obsługą lokalnego rozpoznawania `processLocally` oraz parserem alfabetu fonetycznego NATO i polskich/angielskich liczebników).
- **Pełna mechanika TWRCTRL & TWRSCORE:**
  - Podgląd trasy kołowania na żywo (migająca gdy niepełna, ciągła gdy kompletna, czerwona gdy zbyt krótki rozbieg ze skrzyżowania), wstrzymania `-TWY`/`--TWY`, ustąpienie pierwszeństwa `.TWY`, warunkowe `LINE UP BHND`, `EXPT LATE`, `VCTE`, `ABORT`, `GO AROUND`, widok `LOTNISKO` i `RADAR`, 4 motywy kolorystyczne (`Night Tower`, `AIP Jasny`, `CRT`, `Color-Blind Safe`).

---

## Uruchomienie lokalne i tryb Offline (PWA)

```bash
npm install
npm run dev
```

Wersja produkcyjna (z generacją Service Workera `sw.js`, manifestu PWA oraz lokalnych czcionek WOFF2 bez żadnych zewnętrznych połączeń):

```bash
npm run build
npm run preview
```

Po otwarciu aplikacji w przeglądarce i jednorazowym załadowaniu cała aplikacja jest buforowana lokalnie (PWA) i działa w trybie **Offline** bez dostępu do internetu.

## Testy automatyczne

```bash
npm run test -- --run
```

## Self-hosting Docker (np. Ugreen DXP 4800 Plus NAS)

```bash
docker compose up -d --build
```

Aplikacja uruchomi się na porcie `8080` w lekkim, nieuprzywilejowanym kontenerze `nginx-unprivileged:alpine` z pełnym wsparciem nagłówków PWA i `read_only: true`.

---

## Skrócona składnia komend

| Komenda | Działanie |
| --- | --- |
| `LOT285 PSHBK SE` | Wypychanie dziobem na wskazany kierunek (`N/NE/E/SE/S/SW/W/NW`) i uruchomienie |
| `RYR401 START` | Zgoda na uruchomienie na stanowisku bez wypychania |
| `LOT285 29 M1 O E E1` | Kołowanie do punktu oczekiwania pasa `29` przez wskazane drogi |
| `LOT285 33 M1 O A CROSS 29 A8` | Kołowanie z jawną zgodą na przecięcie pasa `11/29` |
| `LOT285 29 LINE UP BHND` | Zajęcie pasa za poprzedzającym ruchem |
| `LOT285 29 CLRD TAKEOFF [EXPD]` | Zezwolenie na start (opcjonalnie przyspieszony) |
| `WZZ412 CONTINUE` / `33 CLRD LAND` | Kontynuacja podejścia lub zezwolenie na lądowanie |
| `WZZ412 VCTE S2 EXPD` | Wskazanie zjazdu z pasa po lądowaniu |
| `WZZ412 GATE 3 O M1` | Kołowanie na bramkę po zwolnieniu pasa |
| `HOLD` / `RESUME` / `ABORT` / `GO AROUND` | Zatrzymanie, wznowienie, przerwanie startu lub odejście na drugi krąg |
