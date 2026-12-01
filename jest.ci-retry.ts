/**
 * On CI only, a failing test is run again, up to two more times.
 *
 * Why: the flow tests render whole screens and wait for their async work (cursor pages, debounced searches, sheet
 * animations). On the shared GitHub macOS runners a few of them sometimes overran the 8 s wait of the harness while
 * the other workers were busy: on 2026-11-28 two runs of the same commit failed six and then three different tests,
 * all of them "Unable to find an element", and every one of them passed when run on its own.
 *
 * A test that is really broken still fails all three runs, so this hides no defect; logErrorsBeforeRetry keeps the
 * first failure in the log. Locally (no CI variable) nothing is retried. jest.setup.ts is the frozen file of the
 * native mocks, so this lives in its own setup file.
 */
if (process.env.CI) {
  jest.retryTimes(2, { logErrorsBeforeRetry: true });
}
