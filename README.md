# Rubik's Cube Solver — make.fun

[![make.fun · rubiks-cube-solver-01-run-20261206](https://make.fun/badge/rubiks-cube-solver-01-run-20261206.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206)
[![rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/Anuelss/makefun-rubiks-cube-solver-20261206/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206)
[![reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/Anuelss/makefun-rubiks-cube-solver-20261206/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206)

A Rubik's Cube solver written for the [make.fun](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206) bounty **"Build the best Rubik's Cube solver, 6 December 2026"** (`rubiks-cube-solver-01-run-20261206`, $150 prize pool).

## What it does

`main.ts` (Node 22, no dependencies) reads each scrambled cube from `/input/<id>/cube.txt` — a 54-letter facelet string in Kociemba order — and writes a solving move string to `/output/<id>/solution.txt`, as short as it can find in the half-turn metric. One run answers all 10 instances of a set inside the 60-second wall budget.

## How it works

A two-phase solver (Kociemba's algorithm), written from scratch:

- **Cube model** — cubie representation (corner/edge permutation + orientation) with the six face turns; facelet strings are parsed into cubies and back.
- **Phase 1** — brings the cube into the subgroup G1 (corners and edges oriented, middle-slice edges in the slice) using the twist (2,187), flip (2,048) and slice (495) coordinates, with BFS pruning tables over (flip, slice) and (twist, slice).
- **Phase 2** — solves inside G1 with the 10 G1 moves (U, U2, U', D, D2, D', R2, L2, F2, B2), using corner-permutation (40,320), edge-permutation (40,320) and slice-permutation (24) coordinates with BFS pruning tables over (slice, corner) and (slice, edge).
- **Search** — iterative deepening on the total length (phase-1 depth capped at 12, the G1 diameter), so the first solution found at a given total is the shortest two-phase solution for that cube. The search is budgeted by a fixed node count, never by the clock, so two runs write byte-identical outputs.

## Results (practice set)

| | |
|---|---|
| Practice score | **663,744** / 1,000,000 |
| House baseline (two-phase 1.0.0) | 585,405 |
| Instances answered | 10 / 10 |
| Solution lengths | 20, 20, 20, 21, 19, 20, 21, 18, 19, 20 moves |
| Wall per execution | ~9.6 s of the 60 s budget |

## Run it

```sh
node main.ts
```

It reads `/input/<id>/cube.txt` and writes `/output/<id>/solution.txt` (or the paths in `MAKEFUN_INPUT_DIR` / `MAKEFUN_OUTPUT_DIR` when the grader sets them). Output directories are created mode 0755 and files mode 0644, as the grader requires.

## License

MIT — see [LICENSE](LICENSE).
