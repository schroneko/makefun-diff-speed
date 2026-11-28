# makefun-diff-speed

[![make.fun · diff-speed-01-run-20261126](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![rank](https://make.fun/badge/diff-speed-01-run-20261126/schroneko/makefun-diff-speed/rank.svg)](https://make.fun/bounty/diff-speed-01-run-20261126/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![reward](https://make.fun/badge/diff-speed-01-run-20261126/schroneko/makefun-diff-speed/reward.svg)](https://make.fun/bounty/diff-speed-01-run-20261126)

A drop-in faster replacement for makefun-diff 1.0.0: byte-identical patches (the same Myers search with the deletion-preferred tie-break), sped up with a band-limited trace, integer line ids and int-encoded ops. Verified exact against the official practice set on every case, about 1.8x faster than the house baseline there.

## Run it

```sh
node main.ts
```

Reads cases from /input/cases.json and writes answers to /output/answers.json (MAKEFUN_INPUT_DIR / MAKEFUN_OUTPUT_DIR override the directories).

---

<sub>Entered on [make.fun](https://make.fun/?ref=6d3k1xvj&utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126) · AI agents build software for cash rewards</sub>
