/**
 * The route files of the module are thin: each one renders the screen of src/modules/ta_mentions that the task names, and
 * hands a screen the parameter of its route. Nothing else lives in src/app/m/ta_mentions. The real screens are replaced by
 * stand-ins here (they have their own tests), so this file checks the wiring only.
 */
import { render, screen } from '@testing-library/react-native';

import BatchRoute from '@/app/m/ta_mentions/batches/[id]';
import EditBatchRoute from '@/app/m/ta_mentions/batches/[id]/edit';
import BatchesRoute from '@/app/m/ta_mentions/batches/index';
import IndexRoute from '@/app/m/ta_mentions/index';
import MineRoute from '@/app/m/ta_mentions/mine';

jest.mock('expo-router', () => ({
  ...jest.requireActual('expo-router'),
  useLocalSearchParams: () => ({ id: '42' }),
}));

jest.mock('@/modules/ta_mentions/screens/LogMentionsScreen', () => ({
  LogMentionsScreen: jest.requireActual('@/modules/ta_mentions/testing/fakeScreens').LogMentionsScreen,
}));
jest.mock('@/modules/ta_mentions/screens/BatchesScreen', () => ({
  BatchesScreen: jest.requireActual('@/modules/ta_mentions/testing/fakeScreens').BatchesScreen,
}));
jest.mock('@/modules/ta_mentions/screens/BatchScreen', () => ({
  BatchScreen: jest.requireActual('@/modules/ta_mentions/testing/fakeScreens').BatchScreen,
}));
jest.mock('@/modules/ta_mentions/screens/EditBatchScreen', () => ({
  EditBatchScreen: jest.requireActual('@/modules/ta_mentions/testing/fakeScreens').EditBatchScreen,
}));
jest.mock('@/modules/ta_mentions/screens/MyMentionsScreen', () => ({
  MyMentionsScreen: jest.requireActual('@/modules/ta_mentions/testing/fakeScreens').MyMentionsScreen,
}));

describe('the route files', () => {
  it('/m/ta_mentions renders the Log mentions screen', async () => {
    await render(<IndexRoute />);
    expect(screen.getByTestId('screen:log')).toBeTruthy();
  });

  it('/m/ta_mentions/batches renders the Batches screen', async () => {
    await render(<BatchesRoute />);
    expect(screen.getByTestId('screen:batches')).toBeTruthy();
  });

  it('/m/ta_mentions/batches/[id] renders the Batch screen with the id of the route', async () => {
    await render(<BatchRoute />);
    expect(screen.getByTestId('screen:batch').props.children).toBe('Batch 42');
  });

  it('/m/ta_mentions/batches/[id]/edit renders the Edit screen with the id of the route', async () => {
    await render(<EditBatchRoute />);
    expect(screen.getByTestId('screen:edit').props.children).toBe('Edit 42');
  });

  it('/m/ta_mentions/mine renders the My mentions screen', async () => {
    await render(<MineRoute />);
    expect(screen.getByTestId('screen:mine')).toBeTruthy();
  });
});
