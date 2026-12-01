# src/testing: the test harness for module authors

A fake `/api/v1` server, the whole app's providers, made-up people, and change notices. Everything a screen test or a
flow test needs, with nothing leaving the machine. Import from `@/testing`. Only tests import it; the app never does.

| Export | What it is |
|---|---|
| `createFakeServer()` | An in-memory portal: `get/post/put/patch/delete(pattern, handler or data)`, the envelope, forced flows, 401 and 426 switches, idempotency, offline, lost answers, a request log. Sign-in, `/me`, `/settings/app`, logout, devices, `/sync/pulse` and `/broadcasting/auth` exist already. |
| `renderWithApp(ui, { session, caps, manifests })` | One screen inside every provider (theme, cache, auth, capabilities, sheets, toasts, outbox, push, realtime), signed in through the fake server. |
| `renderApp({ session, url })` | The whole app from the real route files, boot gate, sign-in screens and tabs. |
| `fixtures`, `meFixture(role)` | `Me` for `admin`, `hod`, `hrHod`, `employee`, `security` and `sysadmin` (the last two are shared accounts). Made-up people: `TEST0001`..`TEST0006`. |
| `fakeNotice(module, entity, id, action)` | A change notice with the next free version. `fakeSocket(userId)` plays the relay. |
| `ok`, `created`, `page`, `paged`, `noContent`, `apiError`, `validationFailed`, `conflict`, `forbidden`, `notFound`, `busy`... | Ready-made answers in the envelope of plan section 5. |

## Test a screen in under 30 lines

```tsx
import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { createFakeServer, ok, page, renderWithApp } from '@/testing';
import { ExitPassList } from '../ExitPassList';

it('lists the passes and approves one, once', async () => {
  const server = createFakeServer();
  server.get('/exit-passes', page([{ id: 1, title: 'Test pass' }]));
  server.post('/exit-passes/:id/approve', (req) => ok({ id: Number(req.params.id) }), { idempotency: 'required' });

  const app = await renderWithApp(<ExitPassList />, {
    session: 'hod',                                   // Test Hod, signed in through the fake server
    caps: ['exit_pass.access', 'exit_pass.approve'],  // the exact capabilities this test needs
    server,                                           // routes the screen reads on mount go in BEFORE the render
  });

  expect(await screen.findByText('Test pass')).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: 'Approve' }));

  await waitFor(() => expect(server.applied('POST /exit-passes/:id/approve')).toHaveLength(1));
  const [sent] = server.requests('POST /exit-passes/:id/approve');
  expect(sent.bearer).toBe(app.token);                // the person's own token
  expect(sent.idempotencyKey).toBeTruthy();           // every write carries a key
});
```

`app` also gives you `app.server`, `app.client` (the query cache), `app.outbox()`, `app.net`, `app.appState`, `app.router`
(spies for `push`, `replace`, `navigate`, `back`), `app.signInAs(role)`, `app.setOnline(false)` and `app.flush()`.

## The fake server

```ts
server.get('/things/:id', (req) => ok({ id: Number(req.params.id) }));   // handler: req.params, req.query, req.body, req.user
server.post('/things', created({ id: 1 }), { idempotency: 'required' });  // or a ready answer; 'required' = 400 without a key
server.failNext(busy(), { match: 'GET /things/:id', times: 2 });         // the next two answers are 503
server.dropResponse({ match: 'POST /things' });   // the write is applied, the answer is lost: the app sees a network error
server.clearFailures();                           // forget the failNext / dropResponse switches not used up yet
server.revoke('password_changed');                // next request of each token: 401, then the token is gone
server.setForced('first_login', 'employee');      // every route outside the allow-list answers 409 first_login
server.setSettings({ mode: 'web' });              // GET /settings/app; min_supported makes an old version answer 426
server.setVersion('exit_pass', 41);               // what GET /sync/pulse says
server.requests('POST /things');                  // the log: method, path, query, body, bearer, staffId, key, status, replayed, applied
```

It keeps to plan section 5: unknown URL 404, wrong method 405, the same `Idempotency-Key` with the same request replays the
first answer with `Idempotent-Replay: true` and never runs the route twice, a different request under that key is 422, and only
final answers are kept (a 429 or 5xx is not).

## Flows, realtime and shared phones

- `renderApp({ session: null })` is a cold start; type into the real sign-in screen. Pass `manifests: []` when a flow must not
  depend on which modules are installed. Examples: `src/__tests__/foundation/*.flow.test.tsx`.
- Outbox: `await app.setOnline(false)`, then `app.outbox().enqueue(...)`, then `await app.setOnline(true)`; `server.applied(...)` is what
  really ran.
- Realtime: put `jest.mock('pusher-js/react-native', () => jest.requireActual('@/testing/socket').pusherModule)` at the top of the
  file, pass `settings: { realtime: { versions: true, socket: true, host: 'relay.test', key: 'k' } }` and `noJitter: true`, then
  `fakeSocket(app.me.user.id)`: `connect()`, `emit([fakeNotice('exit_pass', 'pass', 12, 'approved')])`. For the pulse use
  `server.setVersion(...)` and `app.appState.set('background')` then `'active'`.
- Shared phone: `shared: true` and `session: 'security'`.

## Good to know

- Every test starts from a clean phone: the harness resets the stores, the secure store and the storage after each test.
- Real time still passes: a retry after a lost answer waits the outbox's 2 s backoff. Use `waitFor(..., { timeout: 8000 })`.
- "Not wrapped in act" warnings are dropped (the app's stores change between two awaits); other console errors pass through.
- Fixture capability lists are samples. A test that depends on an exact set passes `caps`.
- A switch set on the session person before the render (`setForced`, `deactivate`, a PIN) is kept: the harness only replaces
  their Me.
- `@/testing` also loads the whole app shell and resets it after each test. A test that mocks `@/lib/api` itself imports from
  `@/testing/fixtures`, `@/testing/envelope` or `@/testing/fakeServer` instead.
