### rc1-scripted-shadow-roi (2026-09-27T05:39:48.735Z)

| Run | Gate | Persons (+not usable) | Latency p50 / p95 | Missed | Logs/person/passage | Exactly-1-log | False accepts | False rejects | Phantom logs |
|---|---|---|---|---|---|---|---|---|---|
| rc1-scripted-shadow-roi | ENTRY | 36 | n/a / n/a | 100% (36) | 0 | 0% | 0 | 0 | 0 |
| rc1-scripted-shadow-roi | EXIT | 36 | n/a / n/a | 100% (36) | 0 | 0% | 0 | 0 | 0 |
| rc1-scripted-shadow-roi | ALL | 72 | n/a / n/a | 100% (72) | 0 | 0% | 0 | 0 | 0 |

| CPU phase | mean cores | p95 cores | samples |
|---|---|---|---|
| off | 0.02 | 0.12 | 21 |
| idle | 1.06 | 2.06 | 44 |
| busy | 0.28 | 2.03 | 496 |

| Gate | looks | failed | look start-to-start p50 / p95 | frame grab p50 | scan duration p50 |
|---|---|---|---|---|---|
| ENTRY | 0 | 0 | n/a / n/a | n/a | n/a |
| EXIT | 0 | 0 | n/a / n/a | n/a | n/a |

| Pipeline gate | frames processed/s | employee/stranger/insufficient | embeddings per decision | loop time p50 / p95 | self-reported first-usable -> decision p50 / p95 | reconnects | loop errors |
|---|---|---|---|---|---|---|---|
| ENTRY | 0 | 0/0/0 | n/a (p50 n/a) | 1187 / 1308 ms | n/a / n/a ms | 35 | 0 |
| EXIT | 0.1 | 0/0/0 | n/a (p50 n/a) | 1221 / 1695 ms | n/a / n/a ms | 35 | 0 |

Pipeline log lines (errors/warnings, redacted): 5 - 3x [Pipeline ENTRY] Không đọc được kích thước khung hình của luồng mt-entry; thử lại sau Ns.; 2x [Pipeline EXIT] Không đọc được kích thước khung hình của luồng mt-exit; thử lại sau Ns.
