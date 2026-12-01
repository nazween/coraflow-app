# Connection helpers (`@/lib/net`)

The online guard for module screens. No import from `src/modules`, `src/features` or `src/ui` (a test pins that).

```ts
import { useIsOnline, requireOnline } from '@/lib/net';
import { toast } from '@/ui';

const online = useIsOnline();                    // re-renders when the phone goes offline or comes back
requireOnline(() => translate(post), { toast }); // runs it online; offline it toasts "Needs a connection" and returns false
```

## `useIsOnline()`

True while the phone has a connection. It is built on `createNetInfoMonitor` from `@/lib/outbox`, the adapter the outbox and the
shell use: the phone counts as online unless NetInfo says it has no connection, and it counts as online until NetInfo has
answered once. One monitor and one NetInfo listener serve the whole of `src/lib/net`. The shell has its own hook of the same name
(`@/features/shell`); both give the same answer, and a screen may use either. This one can be imported from `src/lib`.

A pushed `/m/...` screen has no global offline banner, so it draws its own `OfflineBanner` from this hook.

## `requireOnline(run, { toast, isOnline?, message? })`

Asks for the connection at the moment of the call (not at the last render), so a press right after the phone went offline is
caught. Online: starts `run` (not awaited; an async `run` keeps its own error handling) and returns `true`. Offline: does not run
it, calls `toast({message: 'Needs a connection', tone: 'info'})` and returns `false`. `toast` is a parameter because `src/lib`
does not import the UI kit; pass the `toast` of `@/ui`. `NEEDS_CONNECTION_MESSAGE` holds the sentence, for a hint on a disabled
control. A write that goes through the outbox does not need this: the outbox waits for a connection by itself.

## Tests

```ts
import { createFakeNetMonitor } from '@/lib/net/testing';   // tests only, not in the barrel
import { resetNetMonitor, setNetMonitor } from '@/lib/net';

beforeEach(() => resetNetMonitor());
const net = createFakeNetMonitor(true);
setNetMonitor(net.monitor);   // before the component renders
net.set(false);               // the phone lost its connection
```

With `renderWithApp` from `@/testing` the harness already fakes NetInfo for each test, so no monitor has to be injected: call
`resetNetMonitor()` in `beforeEach` (the monitor lives as long as the module registry, which is one test file) and use
`app.setOnline(false)`. See `__tests__/harness.test.tsx`.

`getNetMonitor()`, `setNetMonitor()` and `resetNetMonitor()` are exported for the shell and the tests. The shell can make its
`getNetMonitor` return this one to have a single monitor for the whole app.
