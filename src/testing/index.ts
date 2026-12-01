/**
 * The test harness for module tasks (see README.md in this folder).
 *
 *   createFakeServer()            an in-memory `/api/v1`: routes, the envelope, forced flows, 401 switches, idempotency, a log
 *   renderWithApp(ui, options)    one screen inside every provider of the app, signed in as a fixture person
 *   renderApp(options)            the whole app from the real route files of `src/app`
 *   fixtures / meFixture(role)    made-up people by role (admin, hod, hrHod, employee, security, sysadmin)
 *   fakeNotice(...)               a change notice; fakeSocket(userId) plays the relay for realtime tests
 *   signInWithScreen(role)        types into the real sign-in screen
 */
export * from './envelope';
export * from './fakeServer';
export * from './fixtures';
export * from './harness';
export * from './notices';
export * from './screens';
export * from './socket';
