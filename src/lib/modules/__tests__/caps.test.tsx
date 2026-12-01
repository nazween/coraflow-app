import { renderHook } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { CapsContext, CapsProvider, NO_CAPS, createCaps, toCaps, useCan, useCanAny, useCaps } from '../caps';

describe('createCaps', () => {
  const caps = createCaps(['exit_pass.access', 'exit_pass.create', 'wifi.menu']);

  it('can(cap) is true only for a granted key', () => {
    expect(caps.can('exit_pass.create')).toBe(true);
    expect(caps.can('wifi.menu')).toBe(true);
    expect(caps.can('exit_pass.approve')).toBe(false);
    expect(caps.can('exit_pass')).toBe(false);
    expect(caps.can('EXIT_PASS.CREATE')).toBe(false);
  });

  it('canAny(caps) is true when at least one key is granted, and false for an empty list', () => {
    expect(caps.canAny(['exit_pass.approve', 'wifi.menu'])).toBe(true);
    expect(caps.canAny(['exit_pass.approve', 'task.access'])).toBe(false);
    expect(caps.canAny([])).toBe(false);
  });

  it('answers false (never throws) for a missing or non-text key', () => {
    expect(caps.can(undefined)).toBe(false);
    expect(caps.can(null)).toBe(false);
    expect(caps.can('')).toBe(false);
    expect(caps.canAny([undefined as unknown as string, 'wifi.menu'])).toBe(true);
  });

  it('works when its methods are taken out of the object', () => {
    const { can, canAny } = caps;
    expect(can('wifi.menu')).toBe(true);
    expect(canAny(['wifi.menu'])).toBe(true);
  });

  it('keeps a sorted list without duplicates and ignores entries that are not keys', () => {
    const odd = createCaps(['b.x', 'a.y', 'b.x', '', 3 as unknown as string, null as unknown as string]);
    expect(odd.list).toEqual(['a.y', 'b.x']);
    expect(odd.can('a.y')).toBe(true);
  });

  it('createCaps of nothing grants nothing', () => {
    for (const nothing of [[], undefined, null]) {
      const none = createCaps(nothing as string[] | undefined);
      expect(none.list).toEqual([]);
      expect(none.can('a.b')).toBe(false);
      expect(none.canAny(['a.b'])).toBe(false);
    }
  });

  it('is not changed by later changes to the array it was built from', () => {
    const source = ['a.b'];
    const built = createCaps(source);
    source.push('c.d');
    expect(built.can('c.d')).toBe(false);
  });
});

describe('toCaps', () => {
  it('passes a Caps object through and builds one from a list or a Set', () => {
    const caps = createCaps(['a.b']);
    expect(toCaps(caps)).toBe(caps);
    expect(toCaps(['a.b']).can('a.b')).toBe(true);
    expect(toCaps(new Set(['a.b'])).can('a.b')).toBe(true);
    expect(toCaps(null)).toBe(NO_CAPS);
    expect(toCaps(undefined)).toBe(NO_CAPS);
    expect(NO_CAPS.can('a.b')).toBe(false);
  });
});

describe('CapsProvider, useCaps, useCan, useCanAny', () => {
  const wrapperFor = (capabilities: readonly string[] | null | undefined) => {
    function Wrapper({ children }: { children: ReactNode }) {
      return <CapsProvider capabilities={capabilities}>{children}</CapsProvider>;
    }
    return Wrapper;
  };

  it('grants nothing when no provider is mounted', async () => {
    const { result } = await renderHook(() => ({ can: useCan('a.b'), any: useCanAny(['a.b']), caps: useCaps() }));
    expect(result.current.can).toBe(false);
    expect(result.current.any).toBe(false);
    expect(result.current.caps.list).toEqual([]);
  });

  it('useCan reads the keys the shell provides', async () => {
    const { result } = await renderHook(() => [useCan('exit_pass.create'), useCan('exit_pass.approve')], {
      wrapper: wrapperFor(['exit_pass.create']),
    });
    expect(result.current).toEqual([true, false]);
  });

  it('useCanAny and useCaps read the same keys', async () => {
    const { result } = await renderHook(() => ({ any: useCanAny(['x.y', 'a.b']), caps: useCaps() }), {
      wrapper: wrapperFor(['a.b', 'c.d']),
    });
    expect(result.current.any).toBe(true);
    expect(result.current.caps.list).toEqual(['a.b', 'c.d']);
  });

  it('grants nothing while the keys are not known yet (null)', async () => {
    const { result } = await renderHook(() => useCan('a.b'), { wrapper: wrapperFor(null) });
    expect(result.current).toBe(false);
  });

  it('follows a change of the provided keys', async () => {
    let keys: readonly string[] = ['a.b'];
    const { result, rerender } = await renderHook(() => useCan('a.b'), {
      wrapper: ({ children }: { children: ReactNode }) => <CapsProvider capabilities={keys}>{children}</CapsProvider>,
    });
    expect(result.current).toBe(true);
    keys = [];
    await rerender({});
    expect(result.current).toBe(false);
  });

  it('keeps the same object while the keys stay the same, even when the shell passes a new array', async () => {
    let keys: readonly string[] = ['b.x', 'a.y'];
    const seen: unknown[] = [];
    const { rerender } = await renderHook(
      () => {
        const caps = useCaps();
        seen.push(caps);
        return caps;
      },
      {
        wrapper: ({ children }: { children: ReactNode }) => <CapsProvider capabilities={keys}>{children}</CapsProvider>,
      },
    );
    keys = ['a.y', 'b.x'];
    await rerender({});
    keys = ['a.y', 'b.x', 'c.z'];
    await rerender({});
    expect(seen[0]).toBe(seen[1]);
    expect(seen[2]).not.toBe(seen[0]);
  });

  it('the context can also be provided directly with a Caps object', async () => {
    const caps = createCaps(['a.b']);
    const { result } = await renderHook(() => useCan('a.b'), {
      wrapper: ({ children }: { children: ReactNode }) => <CapsContext.Provider value={caps}>{children}</CapsContext.Provider>,
    });
    expect(result.current).toBe(true);
  });
});
