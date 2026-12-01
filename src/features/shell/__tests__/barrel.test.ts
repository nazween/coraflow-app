// A module screen may import the shell barrel without reaching the registry: the registry imports the module, which
// imports its screen, which would import the barrel again (the cycle @/lib/modules/installed warns about).
jest.mock('@/lib/modules/installed', () => {
  throw new Error('the shell barrel reached the module registry');
});

describe('the shell barrel', () => {
  it('does not reach the module registry', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const shell = require('../index') as Record<string, unknown>;
    expect(typeof shell.EndShiftButton).toBe('function');
    expect(typeof shell.useSettings).toBe('function');
    expect(typeof shell.WEB_MODE_USER_AGENT).toBe('string');
  });
});
