# Sign-off: real-time pipeline rc1 (2026-09-27)

- **Tree under test:** `HEAD` @ `fb73ac72742fe7bda5027575c7d2f516a855c9a7` (uncommitted files: 0); MT suites from `feat/rt-mt` @ `137a259`
- **Runner:** `tests/master/run-signoff.sh rc1`, image `smartface-tests:rt-mt-p2`, raw logs in `/data/test-clips/results/20260927T054033Z-signoff-rc1` (0700, not committed)
- **Waived findings (MT_WAIVE):** none

## Gates

| Step | Result |
|---|---|
| build-image | exit 0 |
| typecheck | exit 0 |
| unit | exit 0, pass/fail/skipped/todo 614/0/4/0 |
| mt-unit | exit 0, pass/fail/skipped/todo 18/0/0/0 |
| build | exit 0 |
| integration-sqlite | exit 0, pass/fail/skipped/todo 198/0/9/0 |
| integration-pg | exit 0, pass/fail/skipped/todo 198/0/9/0 |
| mt-security | exit 0, pass/fail/skipped/todo 14/0/4/0 |
| mt-contract | exit 0, pass/fail/skipped/todo 9/0/0/0 |
| mt-shadow | exit 1, pass/fail/skipped/todo 1/1/0/0 |
| log-scan | credential leaks in gateway logs: 0; recording-view audit lines: 0 |

## Metrics (section 1)

(not run: pass --replay)



## Failing / todo cases

```text
      1 not ok 1 - MT security: shadow mode never acts (gateway started with PIPELINE_MODE_*=shadow)
```

## Decision

- [ ] MT signs off `fb73ac72742fe7bda5027575c7d2f516a855c9a7` for tagging (every gate green, no unwaived security failure, acceptance met)
- Open risks:
- Reviewer:
