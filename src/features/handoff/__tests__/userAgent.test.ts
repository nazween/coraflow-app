import { configureApi } from '@/lib/api';
import { resetApiConfig } from '@/lib/api/config';

import { handoffUserAgent } from '../userAgent';

afterEach(() => resetApiConfig());

describe('handoffUserAgent', () => {
  it('is the API client user agent when the client is configured', () => {
    configureApi({ baseUrl: 'https://portal.example.test/api/v1', appVersion: '3.0.0', buildNumber: '201', platform: 'ios' });
    expect(handoffUserAgent()).toBe('CoraFlow/3.0.0 (ios; build 201) CoraFlowSignin/3');
  });

  it('is built from the build facts before the client is configured, and still names CoraFlowSignin/3', () => {
    resetApiConfig();
    expect(handoffUserAgent()).toMatch(/^CoraFlow\/\S+ \((ios|android); build \S+\) CoraFlowSignin\/3$/);
  });
});
