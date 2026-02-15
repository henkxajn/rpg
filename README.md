# Hex RPG (Phaser 3) — minimalne techniczne fundamenty

Minimalny, działający prototyp **2D top-down RPG na heksach** w przeglądarce (bez bundlera): generowanie mapy, render heksów, wybór heksa myszą, ruch na 6 sąsiadów, minimalny panel UI i log.

**To jest tylko fundament technologiczny**: bez fabuły, questów, walki.

## Uruchomienie lokalnie

Najprościej: postaw statyczny serwer w katalogu projektu (żeby przeglądarka nie blokowała importów i zasobów).

### Opcja A: Python
```bash
python -m http.server 8000
```
Wejdź na: `http://localhost:8000`

### Opcja B: Node
```bash
npx serve .
```

## Pliki

- `index.html` — UI + wczytanie Phaser 3 z CDN
- `main.js` — cała logika: heksy, render, ruch, RNG, log i error trap

## Funkcje / architektura

- `world.hexes` — `Map` z kluczem `"q,r"` → `cell`
- `generateWorld(seed, radius)` — generuje świat (deterministycznie dla seeda)
- `neighbors(q,r)` — 6 sąsiadów
- `tryMove(q,r)` — próba ruchu (tylko dystans 1; `WATER` blokuje)
- `enterHex(q,r)` — wejście na heks + log + UI
- konwersje:
  - `axialToPixel(q,r,size)`
  - `pixelToAxial(x,y,size)`
  - `axialRound(q,r)` — rounding do poprawnego pickingu z myszy

W konsoli przeglądarki masz też mały debug API: `window.__hex`.

## Seed / deterministyczna mapa

Seed możesz podać w URL:

`?seed=moja-mapa-01`

Przykład: `https://<user>.github.io/<repo>/?seed=test-123`

## GitHub Pages — publikacja

1. Utwórz repo na GitHub (np. `hex-rpg`).
2. Wgraj pliki `index.html`, `main.js`, `README.md` do **roota repo** (lub do folderu `/docs` — wtedy trzeba to ustawić w Pages).
3. Wejdź w repo → **Settings → Pages**.
4. **Build and deployment**:
   - Source: **Deploy from a branch**
   - Branch: `main` / folder: `/ (root)`
5. Zapisz. Strona dostanie adres w stylu:
   `https://<user>.github.io/<repo>/`

## Jak to rozbudować do RPG bez ruszania fundamentów mapy

Fundamentem jest: **world model + heksy + picking + ruch**. Na tym możesz budować warstwy „systemów”:

### 1) Encje (NPC, potwory, obiekty)
Dodaj `world.entities: Map<id, entity>` lub tablicę:
```js
{ id, q, r, kind: 'NPC', name, state, ... }
```
Render encji zrób w osobnej warstwie Graphics / Container (nie w warstwie terenu).

### 2) Interakcje
Do `cell` dodaj:
- `poi` (point of interest)
- `tags` (np. `['village','shop']`)
- `scriptId` (ID zdarzenia / dialogu)

W `enterHex(q,r)` odpal:
- `onEnter` (trigger)
- `onNearby` (np. gdy w promieniu 1–2)

### 3) Questy
Trzymaj `world.quests` jako strukturę danych:
- aktywne questy + stan kroków
- warunki ukończenia (np. `visitedHex`, `talkedToNpcId`, `hasItem`)

Podłącz je wyłącznie do eventów w stylu `enterHex`, `talkToNpc`, `pickupItem`.

### 4) Walka (tury / inicjatywa)
Dodaj *oddzielny* „tryb” gry (np. `world.mode = 'explore' | 'combat'`).
W trybie walki:
- zamrażasz wejścia ruchu po mapie
- przełączasz UI i logikę na system turowy
- **po wyjściu z walki** wracasz do `explore` bez zmiany struktury mapy

### 5) Pathfinding / zasięgi
Na bazie `neighbors()` łatwo dodać:
- BFS / Dijkstra do znajdowania drogi po kosztach terenu
- overlay zasięgu ruchu (np. 3 heksy)

### 6) Save/Load
Ponieważ mapa jest deterministyczna:
- zapisujesz `seed`, pozycję gracza, stan questów/encji/inwentarza
- po wczytaniu: `generateWorld(seed)` + odtwarzasz stan

---

Powodzenia! Ten projekt celowo trzyma prostą, „rozszerzalną” bazę: heksy, stan świata i wejścia są rozdzielone od przyszłych systemów RPG.
