/** Render checks for the native packages whose mocks or Jest setups are visual (see native-mocks.test.ts). */
/* eslint-disable @typescript-eslint/no-require-imports */
import React from 'react';
import { Text } from 'react-native';
import { render, screen } from '@testing-library/react-native';

describe('native components render under Jest', () => {
  it('safe-area-context gives zero insets', async () => {
    const { SafeAreaProvider, useSafeAreaInsets } = require('react-native-safe-area-context');
    function Probe() {
      const insets = useSafeAreaInsets();
      return <Text testID="insets">{`${insets.top}-${insets.bottom}`}</Text>;
    }
    await render(
      <SafeAreaProvider>
        <Probe />
      </SafeAreaProvider>,
    );
    expect(screen.getByTestId('insets').props.children).toBe('0-0');
  });

  it('reanimated renders animated views', async () => {
    const Animated = require('react-native-reanimated');
    function Box() {
      const opacity = Animated.useSharedValue(0);
      const style = Animated.useAnimatedStyle(() => ({ opacity: opacity.value }));
      opacity.value = Animated.withTiming(1);
      return <Animated.default.View testID="box" style={style} />;
    }
    await render(<Box />);
    expect(screen.getByTestId('box')).toBeTruthy();
  });

  it('reanimated setUpTests() is installed: toHaveAnimatedStyle and toHaveAnimatedProps work', async () => {
    const Animated = require('react-native-reanimated');
    function Box() {
      const width = Animated.useSharedValue(40);
      const style = Animated.useAnimatedStyle(() => ({ width: width.value, opacity: 0.5 }));
      return <Animated.default.View testID="animated-box" style={style} />;
    }
    await render(<Box />);
    const box = screen.getByTestId('animated-box');
    expect(box).toHaveAnimatedStyle({ width: 40, opacity: 0.5 });
    expect(box).not.toHaveAnimatedStyle({ width: 41 });
    expect(typeof expect(box).toHaveAnimatedProps).toBe('function');
  });

  it('Skia components render without CanvasKit', async () => {
    const { Canvas, Group } = require('@shopify/react-native-skia');
    await render(
      <Canvas testID="canvas" style={{ width: 10, height: 10 }}>
        <Group />
      </Canvas>,
    );
    expect(screen.getByTestId('canvas')).toBeTruthy();
  });

  it('the WebView mock renders and passes props through', async () => {
    const { WebView } = require('react-native-webview');
    const onLoadEnd = jest.fn();
    await render(<WebView source={{ uri: 'https://example.test' }} onLoadEnd={onLoadEnd} />);
    expect(screen.getByTestId('mock-webview').props.source).toEqual({ uri: 'https://example.test' });
  });

  it('FlashList renders its items', async () => {
    const { FlashList } = require('@shopify/flash-list');
    await render(
      <FlashList
        data={['one', 'two']}
        keyExtractor={(item: string) => item}
        renderItem={({ item }: { item: string }) => <Text>{item}</Text>}
      />,
    );
    expect(await screen.findByText('one')).toBeTruthy();
  });
});
