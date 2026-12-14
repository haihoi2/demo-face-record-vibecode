# Handoff: operator guide for face enrolment (14/12/2026)

## Task and acceptance
Add a step-by-step guide for enrolling a face from a gate camera with 3 to 5 samples per camera, and link it from the registration page.
Accepted when the page ships under `/huong-dan/`, loads nothing from outside, carries no secret, names real UI controls, and is linked from the camera enrolment panel.

## Branch, base, commits
- Branch `docs/enrol-guide`, worktree `/home/dev-admin/build-xcam/wt`, base `77bcbcc`.

## Files changed
- `public/huong-dan/dang-ky-khuon-mat.html` (new, styles copied from `them-cong.html`)
- `src/utils/gates.ts`: `ENROL_GUIDE_PATH`
- `src/components/EmployeeRegistration.tsx`: link `#link-enrol-guide` under the panel heading
- `tests/enrolGuidePage.test.ts` (new, 8 tests)

No API, schema or environment change. `server.ts touched: no`.

## Tests (Docker, image built with `docker build --target tester`)
- `npm test`: exit 0, 1663 tests, 1653 pass, 0 fail, 10 skipped
- `npm run lint`: exit 0
- `npm run build`: exit 0
- Not done: no browser screenshot of the page; the page is static HTML with the same stylesheet as the existing guide.

## Risks, rollback, compatibility
- Static page plus one link. Rollback: revert the commit and rebuild.
- The guide quotes UI labels; the test fails if a label is renamed without updating the guide.
- The guide says a capture can take up to half a minute. Measured on a 2.5-CPU dev gateway: 14 to 27 s for 5 frames. Not measured on live.

## Open questions and requested action
- Merge and deploy need the owner's explicit yes.
- The panel text on the registration page still quotes September cross-camera scores; not changed here.
