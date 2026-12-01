// Jest config: jest-expo preset, the one shared native-mock setup file (jest.setup.ts) and the "@/" alias.
module.exports = {
  preset: 'jest-expo',
  setupFilesAfterEnv: ['<rootDir>/jest.setup.ts', '<rootDir>/jest.ci-retry.ts'],
  globalSetup: '<rootDir>/scripts/jest-global-setup.cjs',
  moduleNameMapper: {
    '^@/(.*)$': '<rootDir>/src/$1',
  },
  // jest-expo's own list, plus the packages that ship untranspiled code and are not covered by its prefixes.
  transformIgnorePatterns: [
    '/node_modules/(?!(.pnpm|react-native|@react-native|@react-native-community|expo|@expo|@expo-google-fonts|react-navigation|@react-navigation|@sentry/react-native|native-base|standard-navigation|@shopify/react-native-skia|@shopify/flash-list|test-renderer))',
    '/node_modules/react-native-reanimated/plugin/',
    '/node_modules/@react-native/babel-preset/',
  ],
  testPathIgnorePatterns: ['/node_modules/', '<rootDir>/design/', '<rootDir>/ios/', '<rootDir>/android/', '<rootDir>/docs/'],
  clearMocks: true,
  // A cold CI run transforms the native packages (Skia, Reanimated, FlashList) the first time a test needs them.
  testTimeout: 30000,
};
