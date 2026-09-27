### rc1-scripted-legacy (2026-09-27T03:45:36.900Z)

| Run | Gate | Persons (+not usable) | Latency p50 / p95 | Missed | Logs/person/passage | Exactly-1-log | False accepts | False rejects | Phantom logs |
|---|---|---|---|---|---|---|---|---|---|
| rc1-scripted-legacy | ENTRY | 36 | 4.09 s / 6.46 s | 86.1% (31) | 0.13 | 13.9% | 0 | 0 | 0 |
| rc1-scripted-legacy | EXIT | 36 | 3.45 s / 5.93 s | 69.4% (25) | 0.35 | 30.6% | 0 | 2 | 0 |
| rc1-scripted-legacy | ALL | 72 | 3.45 s / 6.46 s | 77.8% (56) | 0.24 | 22.2% | 0 | 2 | 0 |

| CPU phase | mean cores | p95 cores | samples |
|---|---|---|---|
| off | 0.02 | 0.09 | 22 |
| idle | 0.73 | 1.5 | 43 |
| busy | 0.55 | 1.6 | 493 |

| Gate | looks | failed | look start-to-start p50 / p95 | frame grab p50 | scan duration p50 |
|---|---|---|---|---|---|
| ENTRY | 144 | 3 | 8.00 s / 9.44 s | 3.92 s | 4.93 s |
| EXIT | 182 | 4 | 5.97 s / 6.98 s | 2.17 s | 2.96 s |
