### rc2-LU-legacy (2026-09-27T11:15:10.401Z)

| Run | Gate | Persons (+not usable) | Latency p50 / p95 | Missed | Logs/person/passage | Exactly-1-log | False accepts | False rejects | Phantom logs |
|---|---|---|---|---|---|---|---|---|---|
| rc2-LU-legacy | ENTRY | 36 | 2.76 s / 4.31 s | 88.9% (32) | 0.12 | 11.1% | 0 | 1 | 0 |
| rc2-LU-legacy | EXIT | 33 | 2.65 s / 4.07 s | 60.6% (20) | 0.43 | 39.4% | 0 | 2 | 0 |
| rc2-LU-legacy | ALL | 69 | 2.76 s / 4.31 s | 75.4% (52) | 0.27 | 24.6% | 0 | 3 | 0 |

| CPU phase | mean cores | p95 cores | samples |
|---|---|---|---|
| off | 0.02 | 0.07 | 22 |
| idle | 0.55 | 1.86 | 44 |
| busy | 0.47 | 1.44 | 490 |

| Gate | looks | failed | look start-to-start p50 / p95 | frame grab p50 | scan duration p50 |
|---|---|---|---|---|---|
| ENTRY | 148 | 3 | 7.98 s / 8.71 s | 4.05 s | 4.97 s |
| EXIT | 184 | 4 | 5.98 s / 6.74 s | 2.31 s | 2.97 s |

| Phase | /api/health p50 ms | p95 ms | max ms | host load1 mean / max |
|---|---|---|---|---|
| off | 4 | 7 | 10 | 3.3 / 3.7 |
| idle | 4 | 400 | 771 | 3.6 / 4.6 |
| busy | 4 | 361 | 727 | 3.2 / 4.3 |
