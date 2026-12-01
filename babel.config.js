// Babel config for Metro and Jest. babel-preset-expo adds the Reanimated 4 / worklets plugin on its own when
// react-native-worklets is installed, so no plugin is listed here.
module.exports = function (api) {
  api.cache(true);
  return {
    presets: ['babel-preset-expo'],
  };
};
