# Kill Chain — v0.8.50: properties, invariants, speed

Target: no regression, every fixed bug becomes a test, the slowest paths get faster with a
measured number, and any invariant that cannot be proven is reported with a counterexample.

## 1. Safety (before anything else)
- Snapshot the live DB into `tasks/backups/`, verify `PRAGMA integrity_check`.
- Tag the last known-good tree (`v0.8.49`), keep working tree clean.
- Every experiment runs on a **copy** of the DB on a different port; production is untouched.

## 2. Measure (no optimisation without a baseline)
- `bin/bench.mjs`: boot→listening, and TTFB+size for `/api/tracks`, `/api/playlists`,
  `/api/greeting`, `/api/discover`, `/api/search?q=`, `/api/playlists/:id`,
  `/api/recommend`, first byte of `/api/stream/:id`.
- Browser: Library click → first row painted; Search → first result; Playlists → first card.
- Write the numbers into the task before touching code.

## 3. Properties (every scar becomes a test)
- `bin/props.mjs`: hermetic core (temp copy, own port), invariants:
  1. `track_stats` equals a full recomputation after random mutations (triggers are the only writer).
  2. `dup_key` unique and never NULL; `uid` unique; `upsertTrack` idempotent.
  3. A playlist id is never coerced to a number (`Number(name) is NaN`).
  4. Kids playlists never appear in an adult listing; kids listens never touch `listens`.
  5. Filters fail closed: a query returns only rows containing the needle.
  6. `recommend` never returns a children's track unless asked; never returns the seed window.
  7. `/api/discover` unplaylisted rows have `npl = 0`; `recent` ⊆ rows with a play.
  8. Greeting counts are internally consistent (played ≤ total, unheard = total − played).
  9. Deleting a track removes its stats row and its playlist entries.
 10. Every API path answers (never hangs) for empty/garbage params.
- `bin/props-dom.mjs`: the UI invariants from the sweeps (row geometry, switch at the right
  edge, filter first, no clipped nowrap, kids targets ≥ 44, no adult controls in kids).

## 4. Faster (pick from the measurements)
- Whatever the baseline says is worst; target 10x on that path, then re-measure and keep the
  number in the changelog.
- Candidate: `/api/tracks` + client filtering (the library fetches every row on every visit).

## 5. Prove
- `npm test` (unit + props + dom), `design-check`, `i18n-check`, smoke, bench budgets.
- Ship only if all gates pass; otherwise restore the backup and report.
