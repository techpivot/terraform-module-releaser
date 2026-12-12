# End-to-end tests

These tests run the action for real, in throwaway repositories on GitHub. Setup, credentials, and the guide to
structuring scenarios are in [docs/testing.md](../../docs/testing.md#end-to-end-tests).

| Path                  | What belongs there                                                                                  |
| --------------------- | --------------------------------------------------------------------------------------------------- |
| `*.e2e.ts`            | The tests: one file per behavior, such as `first-release.e2e.ts`                                    |
| `<topic>/*.e2e.ts`    | The same, once a topic has enough files to deserve a folder. Subfolders are picked up automatically |
| `harness/`            | The machinery: sandbox repositories, App login, bundle, comments, outputs. No scenarios here        |
| `harness/*.test.ts`   | Unit tests of the harness itself. They run with `npm run test` and never touch GitHub               |

## Adding a test

Test a feature with unit tests first. Add an end-to-end test only for a core flow, or for something that depends on how
GitHub, Git, or terraform-docs really behaves: see
[What belongs in an end-to-end test](../../docs/testing.md#what-belongs-in-an-end-to-end-test).

1. Look for a scenario whose end state the new check can build on, and add the check there as the next step. Otherwise
   add a `scenario()` to the file that covers the behavior, or a new file
2. Run it: `npm run test:e2e`, or one file with `npm run test:e2e -- first-release`
3. Open the pull request. The **E2E** check runs that pull request's version of everything in this folder, so the new
   test has to pass there before it is merged

That includes `harness/` and the workflow (`.github/workflows/e2e.yml`): a change to either takes effect in the pull
request that makes it, not after the merge. A harness change affects every scenario, so check the whole suite.

On an outside contributor's pull request, the check waits until a maintainer has read the code and approved the run. Its
workflow, `.github/workflows/e2e-contributors.yml`, always comes from `main`.
