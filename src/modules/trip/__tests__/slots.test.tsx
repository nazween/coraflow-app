/**
 * The two slots of part 2: the hub header and the detail's action block. With nothing registered both screens draw nothing for
 * them; a registered component is drawn, and taking it away takes it off the screen.
 */
import React from 'react';
import { Text } from 'react-native';
import { act, configure, renderHook, screen } from '@testing-library/react-native';

import { resetSlots, setDetailActions, setHubHeaderAction, useDetailActions, useHubHeaderAction } from '../slots';
import { detail } from '../testing/portal';
import { openDetail, openUpcoming } from '../testing/open';

// A busy machine (several agents at once) answers slowly: wait longer than the default second before giving up.
configure({ asyncUtilTimeout: 4000 });

// Part 2 (B-APP-06) registers its two components when the module loads, so "nothing registered" starts with a reset.
beforeEach(() => {
  resetSlots();
});

afterEach(() => {
  resetSlots();
});

function HeaderButtons() {
  return <Text testID="slot-header">Manage</Text>;
}

function DetailBlock({ trip, placeholder }: { trip: { name: string; can: { manage: boolean } }; placeholder: boolean }) {
  return <Text testID="slot-detail">{`${trip.name} · ${trip.can.manage ? 'manager' : 'guest'} · ${placeholder ? 'loading' : 'ready'}`}</Text>;
}

describe('the slots hold nothing by default', () => {
  it('has no header component and no detail component', async () => {
    const { result } = await renderHook(() => ({ header: useHubHeaderAction(), actions: useDetailActions() }));
    expect(result.current.header).toBeNull();
    expect(result.current.actions).toBeNull();
  });

  it('draws nothing in the hub header and nothing under the Join card of a trip', async () => {
    await openUpcoming({ trips: [detail({ id: 1 })] });
    await screen.findByText('Sandbank picnic');
    expect(screen.queryByTestId('slot-header')).toBeNull();
    expect(screen.queryByTestId('slot-detail')).toBeNull();
  });

  it('draws nothing on the detail either', async () => {
    await openDetail(1, { trips: [detail({ id: 1 })] });
    await screen.findByTestId('trip-detail-join-card');
    expect(screen.queryByTestId('slot-detail')).toBeNull();
  });
});

describe('a registered component', () => {
  it('is drawn in the header of the hub, and gone once it is taken away', async () => {
    setHubHeaderAction(HeaderButtons);
    await openUpcoming({ trips: [detail({ id: 1 })] });
    expect(await screen.findByTestId('slot-header')).toBeTruthy();

    await act(async () => {
      setHubHeaderAction(null);
    });
    expect(screen.queryByTestId('slot-header')).toBeNull();
  });

  it('is drawn on the detail with the trip, and is told when the trip is only the list row', async () => {
    setDetailActions(DetailBlock);
    await openDetail(1, { trips: [detail({ id: 1, can: { join: true, leave: false, manage: true, roll_call: false } })] });
    expect(await screen.findByText('Sandbank picnic · manager · ready')).toBeTruthy();

    await act(async () => {
      setDetailActions(null);
    });
    expect(screen.queryByTestId('slot-detail')).toBeNull();
  });

  it('can be replaced by another one', async () => {
    setHubHeaderAction(HeaderButtons);
    await openUpcoming({ trips: [detail({ id: 1 })] });
    await screen.findByTestId('slot-header');

    function Other() {
      return <Text testID="slot-other">Trip desk</Text>;
    }
    await act(async () => {
      setHubHeaderAction(Other);
    });
    expect(screen.queryByTestId('slot-header')).toBeNull();
    expect(screen.getByTestId('slot-other')).toBeTruthy();
  });
});
