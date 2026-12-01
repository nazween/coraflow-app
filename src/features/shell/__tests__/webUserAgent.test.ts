import { env } from '@/env';

import { WEB_MODE_USER_AGENT, buildWebUserAgent } from '../webUserAgent';

describe('the web-mode User-Agent', () => {
  it('is CoraFlow/<version> (<os>; build <n>; web>', () => {
    expect(buildWebUserAgent({ appVersion: '3.0.0', platform: 'ios', buildNumber: '212' })).toBe('CoraFlow/3.0.0 (ios; build 212; web)');
    expect(buildWebUserAgent({ appVersion: '3.1.4', platform: 'android', buildNumber: '9' })).toBe('CoraFlow/3.1.4 (android; build 9; web)');
  });

  it('is built from this build and kept in one constant', () => {
    expect(WEB_MODE_USER_AGENT).toBe(`CoraFlow/${env.appVersion} (${env.platform}; build ${env.buildNumber}; web)`);
  });

  it('contains CoraFlow and never the sign-in marker, so the portal treats the view like the old wrapper', () => {
    expect(WEB_MODE_USER_AGENT).toContain('CoraFlow');
    expect(WEB_MODE_USER_AGENT).not.toContain('CoraFlowSignin/');
    expect(buildWebUserAgent({ appVersion: '3.0.0', platform: 'ios', buildNumber: '200' })).not.toContain('Signin');
  });
});
