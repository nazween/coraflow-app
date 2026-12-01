import React from 'react';
import { Text, View } from 'react-native';
import { screen } from '@testing-library/react-native';

import { SCHEMES, flat, renderThemed } from '@/ui/primitives/testing';
import { buildTheme, systemFaces } from '@/ui/theme';

import { Card } from '../Card';
import { Row } from '../Row';

const separators = () => screen.getAllByTestId('separator', { includeHiddenElements: true });
const insets = () => separators().map((node) => flat(node.props.style).marginStart);

describe.each(SCHEMES)('Card in %s', (scheme, colors) => {
  it('is a card-coloured surface with 18 pt corners and the hairline lift', async () => {
    await renderThemed(
      <Card>
        <Row title="One" />
      </Card>,
      { scheme },
    );
    const theme = buildTheme({ scheme, faces: systemFaces('ios'), reduceMotion: false, reduceTransparency: false, os: 'ios' });
    expect(flat(screen.getByTestId('card').props.style)).toMatchObject({
      backgroundColor: colors.card,
      borderRadius: 18,
      ...theme.shadow.card,
    });
  });

  it('clips its children to the corners, so a pressed row follows them', async () => {
    await renderThemed(
      <Card>
        <Row title="One" />
      </Card>,
      { scheme },
    );
    expect(flat(screen.getByTestId('card-clip').props.style)).toMatchObject({ overflow: 'hidden', borderRadius: 18 });
  });

  it('puts a separator between rows and none before the first or after the last', async () => {
    await renderThemed(
      <Card>
        <Row icon="gear" title="One" />
        <Row icon="gear" title="Two" />
        <Row icon="gear" title="Three" />
      </Card>,
      { scheme },
    );
    expect(separators()).toHaveLength(2);
    expect(insets()).toEqual([64, 64]);
  });

  it('has no separator for a single child', async () => {
    await renderThemed(
      <Card>
        <Row title="Only" />
      </Card>,
      { scheme },
    );
    expect(screen.queryAllByTestId('separator', { includeHiddenElements: true })).toHaveLength(0);
  });

  it('skips children that are false, null or undefined', async () => {
    await renderThemed(
      <Card>
        <Row icon="gear" title="One" />
        {false}
        {null}
        {undefined}
        <Row icon="gear" title="Two" />
      </Card>,
      { scheme },
    );
    expect(separators()).toHaveLength(1);
  });

  it('lists the rows of an array too', async () => {
    await renderThemed(
      <Card>
        {['A', 'B', 'C'].map((title) => (
          <Row key={title} icon="gear" title={title} />
        ))}
      </Card>,
      { scheme },
    );
    expect(separators()).toHaveLength(2);
  });

  it('starts the line at 16 above a row with no icon, and at 64 above one with an icon or a leading part', async () => {
    await renderThemed(
      <Card>
        <Row icon="gear" title="First" />
        <Row title="Plain" />
        <Row icon="key" title="With icon" />
        <Row leading={<View />} title="With leading" />
      </Card>,
      { scheme },
    );
    expect(insets()).toEqual([16, 64, 64]);
  });

  it('lets a row name its own inset, and the card name a default', async () => {
    await renderThemed(
      <Card separatorInset={20}>
        <Row icon="gear" title="First" />
        <Row icon="gear" title="Second" separatorInset={72} />
        <Row icon="gear" title="Third" />
        <View testID="other" />
      </Card>,
      { scheme },
    );
    expect(insets()).toEqual([72, 20, 20]);
  });

  it('uses the card inset for children that are not rows', async () => {
    await renderThemed(
      <Card>
        <View />
        <View />
      </Card>,
      { scheme },
    );
    expect(insets()).toEqual([64]);
  });

  it('can be padded for text, and then has no lines', async () => {
    await renderThemed(
      <Card padded>
        <Text>Some words</Text>
        <Text>More words</Text>
      </Card>,
      { scheme },
    );
    expect(flat(screen.getByTestId('card-clip').props.style).padding).toBe(16);
    expect(screen.queryAllByTestId('separator', { includeHiddenElements: true })).toHaveLength(0);
    expect(screen.getByText('Some words')).toBeTruthy();
  });

  it('takes a style for placement and passes other view props on', async () => {
    await renderThemed(
      <Card style={{ marginHorizontal: 16 }} accessibilityLabel="Sign-in methods">
        <Row title="One" />
      </Card>,
      { scheme },
    );
    expect(flat(screen.getByTestId('card').props.style)).toMatchObject({ marginHorizontal: 16, borderRadius: 18 });
    expect(screen.getByTestId('card').props.accessibilityLabel).toBe('Sign-in methods');
  });
});
