/** @jest-environment <rootDir>/scripts/jest-environment-skia.js */
import React from 'react';
import { render, screen } from '@testing-library/react-native';
import { Canvas, Group, LinearGradient, Rect, Skia, vec } from '@shopify/react-native-skia';

describe('Skia test environment (opt-in with the docblock above)', () => {
  it('offers the real Skia factories', () => {
    const path = Skia.Path.Make();
    expect(path).toBeTruthy();
    expect(Skia.Color('#F3955F')).toBeTruthy();
  });

  it('renders a canvas with shapes and a gradient', async () => {
    await render(
      <Canvas testID="canvas" style={{ width: 10, height: 10 }}>
        <Group>
          <Rect x={0} y={0} width={5} height={5} color="red">
            <LinearGradient start={vec(0, 0)} end={vec(5, 5)} colors={['#000000', '#ffffff']} />
          </Rect>
        </Group>
      </Canvas>,
    );
    expect(screen.getByTestId('canvas')).toBeTruthy();
  });
});
