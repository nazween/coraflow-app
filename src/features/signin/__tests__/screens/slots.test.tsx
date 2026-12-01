import React from 'react';
import { Text } from 'react-native';
import { act, render, screen } from '@testing-library/react-native';

import { getSigninMethodsComponent, setSigninMethodsComponent, useSigninMethodsComponent } from '../../slots';

function Probe() {
  const Component = useSigninMethodsComponent();
  // eslint-disable-next-line react-hooks/static-components -- a registered slot component, as the sign-in screen renders it
  return Component ? <Component /> : <Text>nothing</Text>;
}

const First = () => <Text>first methods</Text>;
const Second = () => <Text>second methods</Text>;

afterEach(() => setSigninMethodsComponent(null));

describe('the sign-in methods slot', () => {
  it('is empty until the shell registers a component', async () => {
    expect(getSigninMethodsComponent()).toBeNull();
    await render(<Probe />);
    expect(screen.getByText('nothing')).toBeTruthy();
  });

  it('renders what is registered, and follows a later registration or removal', async () => {
    await render(<Probe />);
    await act(async () => setSigninMethodsComponent(First));
    expect(screen.getByText('first methods')).toBeTruthy();
    expect(getSigninMethodsComponent()).toBe(First);

    await act(async () => setSigninMethodsComponent(Second));
    expect(screen.getByText('second methods')).toBeTruthy();

    await act(async () => setSigninMethodsComponent(null));
    expect(screen.getByText('nothing')).toBeTruthy();
  });

  it('shows a component registered before the screen mounted', async () => {
    setSigninMethodsComponent(First);
    await render(<Probe />);
    expect(screen.getByText('first methods')).toBeTruthy();
  });
});
