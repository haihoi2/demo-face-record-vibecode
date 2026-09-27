### rc1-nvr-shadow-roi (2026-09-27T05:19:27.712Z)

| Run | Gate | Persons (+not usable) | Latency p50 / p95 | Missed | Logs/person/passage | Exactly-1-log | False accepts | False rejects | Phantom logs |
|---|---|---|---|---|---|---|---|---|---|
| rc1-nvr-shadow-roi | ENTRY | 4 (+41) | n/a / n/a | 100% (4) | 0 | 0% | 0 | 0 | 0 |
| rc1-nvr-shadow-roi | EXIT | 5 (+54) | n/a / n/a | 100% (5) | 0 | 0% | 0 | 0 | 0 |
| rc1-nvr-shadow-roi | ALL | 9 (+95) | n/a / n/a | 100% (9) | 0 | 0% | 0 | 0 | 0 |

| CPU phase | mean cores | p95 cores | samples |
|---|---|---|---|
| off | 0.01 | 0.04 | 21 |
| idle | 1.78 | 2.05 | 44 |
| busy | 1.81 | 2.05 | 376 |

| Gate | looks | failed | look start-to-start p50 / p95 | frame grab p50 | scan duration p50 |
|---|---|---|---|---|---|
| ENTRY | 0 | 0 | n/a / n/a | n/a | n/a |
| EXIT | 0 | 0 | n/a / n/a | n/a | n/a |

| Pipeline gate | frames processed/s | employee/stranger/insufficient | embeddings per decision | loop time p50 / p95 | self-reported first-usable -> decision p50 / p95 | reconnects | loop errors |
|---|---|---|---|---|---|---|---|
| ENTRY | 1 | 0/0/0 | n/a (p50 n/a) | 700 / 962 ms | n/a / n/a ms | 35 | 0 |
| EXIT | 0.4 | 0/0/0 | n/a (p50 n/a) | 917 / 1124 ms | n/a / n/a ms | 25 | 0 |

Pipeline log lines (errors/warnings, redacted): 5 - 3x [Pipeline ENTRY] Không đọc được kích thước khung hình của luồng mt-entry; thử lại sau Ns.; 2x [Pipeline EXIT] Không đọc được kích thước khung hình của luồng mt-exit; thử lại sau Ns.
