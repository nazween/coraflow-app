import React from 'react';
import { Text } from 'react-native';
import { act, render, renderHook, screen } from '@testing-library/react-native';

import { resetSlots, setDetailActions, setHubHeaderAction, useDetailActions, useHubHeaderAction } from '../slots';

afterEach(() => {
  resetSlots();
});

function Probe() {
  const Hub = useHubHeaderAction();
  const Detail = useDetailActions();
  return React.createElement(
    React.Fragment,
    null,
    React.createElement(Text, { testID: 'hub' }, Hub ? 'hub registered' : 'hub empty'),
    React.createElement(Text, { testID: 'detail' }, Detail ? 'detail registered' : 'detail empty'),
  );
}

describe('the slots of part 2', () => {
  it('are empty by default', async () => {
    await render(React.createElement(Probe));
    expect(screen.getByTestId('hub').props.children).toBe('hub empty');
    expect(screen.getByTestId('detail').props.children).toBe('detail empty');
  });

  it('hold what part 2 registers, and let it go again', async () => {
    const Manage = () => React.createElement(Text, null, 'Manage');
    const Actions = () => React.createElement(Text, null, 'Edit');
    await render(React.createElement(Probe));

    await act(async () => {
      setHubHeaderAction(Manage);
      setDetailActions(Actions);
    });
    expect(screen.getByTestId('hub').props.children).toBe('hub registered');
    expect(screen.getByTestId('detail').props.children).toBe('detail registered');

    await act(async () => {
      setHubHeaderAction(null);
      setDetailActions(null);
    });
    expect(screen.getByTestId('hub').props.children).toBe('hub empty');
    expect(screen.getByTestId('detail').props.children).toBe('detail empty');
  });

  it('give back the very component that was registered', async () => {
    const Manage = () => React.createElement(Text, null, 'Manage');
    const Actions = () => React.createElement(Text, null, 'Edit');
    const { result } = await renderHook(() => ({ hub: useHubHeaderAction(), detail: useDetailActions() }));
    expect(result.current).toEqual({ hub: null, detail: null });
    await act(async () => {
      setHubHeaderAction(Manage);
      setDetailActions(Actions);
    });
    expect(result.current.hub).toBe(Manage);
    expect(result.current.detail).toBe(Actions);
  });

  it('are cleared together by resetSlots', async () => {
    setHubHeaderAction(() => null);
    setDetailActions(() => null);
    await render(React.createElement(Probe));
    expect(screen.getByTestId('hub').props.children).toBe('hub registered');
    await act(async () => {
      resetSlots();
    });
    expect(screen.getByTestId('hub').props.children).toBe('hub empty');
    expect(screen.getByTestId('detail').props.children).toBe('detail empty');
  });
});
