// Metro config. The Expo default is enough: expo-router, Reanimated 4 and the other native packages need
// no extra resolver or transformer settings.
const { getDefaultConfig } = require('expo/metro-config');

module.exports = getDefaultConfig(__dirname);
