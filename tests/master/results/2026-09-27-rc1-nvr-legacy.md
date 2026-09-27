### rc1-nvr-legacy (2026-09-27T04:47:12.711Z)

| Run | Gate | Persons (+not usable) | Latency p50 / p95 | Missed | Logs/person/passage | Exactly-1-log | False accepts | False rejects | Phantom logs |
|---|---|---|---|---|---|---|---|---|---|
| rc1-nvr-legacy | ENTRY | 5 (+40) | 3.06 s / 3.06 s | 60% (3) | 0.08 | 40% | 0 | 1 | 0 |
| rc1-nvr-legacy | EXIT | 5 (+54) | n/a / n/a | 100% (5) | 0 | 0% | 0 | 0 | 1 |
| rc1-nvr-legacy | ALL | 10 (+94) | 3.06 s / 3.06 s | 80% (8) | 0.04 | 20% | 0 | 1 | 1 |

| CPU phase | mean cores | p95 cores | samples |
|---|---|---|---|
| off | 0 | 0 | 22 |
| idle | 0.6 | 1.63 | 44 |
| busy | 0.48 | 1.42 | 377 |

| Gate | looks | failed | look start-to-start p50 / p95 | frame grab p50 | scan duration p50 |
|---|---|---|---|---|---|
| ENTRY | 103 | 6 | 7.39 s / 9.12 s | 3.11 s | 4.13 s |
| EXIT | 177 | 3 | 4.50 s / 6.21 s | 0.74 s | 1.46 s |
