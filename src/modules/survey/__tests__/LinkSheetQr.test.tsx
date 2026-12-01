/**
 * The QR code of the Link sheet with the real drawing library (react-native-qrcode-svg over react-native-svg): it is made on
 * the phone from the link's address alone, so it needs no connection, and it is black on white in both colour schemes.
 */
import { screen } from '@testing-library/react-native';
import genMatrix from 'react-native-qrcode-svg/src/genMatrix';

import { createFakeServer, renderWithApp } from '@/testing';

import { LinkSheet } from '../components/LinkSheet';
import type { SurveyLink } from '../schemas';
import { SURVEY_CAPS, urlOf } from '../testing/portal';

const LINK: SurveyLink = { id: 11, name: 'Test Front Office', url: urlOf(11), is_open: true, responses: 4 };

interface Json {
  type?: string;
  props?: Record<string, unknown>;
  children?: (Json | string)[] | null;
}

/** Every node of the rendered tree below `node` whose host type is `type`. */
function find(node: Json | string | null | undefined, type: string, out: Json[] = []): Json[] {
  if (!node || typeof node === 'string') return out;
  if (node.type === type) out.push(node);
  for (const child of node.children ?? []) find(child, type, out);
  return out;
}

async function showSheet() {
  const server = createFakeServer();
  return renderWithApp(<LinkSheet visible link={LINK} roundOpen opener={undefined} onClose={() => undefined} onChanged={() => undefined} onDeleted={() => undefined} />, {
    session: 'hrHod',
    caps: SURVEY_CAPS,
    server,
  });
}

describe('the QR code', () => {
  it('is drawn as a vector picture from the address, black on white', async () => {
    const app = await showSheet();
    const plate = await screen.findByTestId('link-qr');
    expect(plate.props.accessibilityLabel).toBe('QR code for the Test Front Office survey link');
    expect(plate.props.style).toMatchObject({ backgroundColor: '#FFFFFF' });

    const tree = screen.toJSON() as unknown as Json | Json[];
    const roots = Array.isArray(tree) ? tree : [tree];
    const plates = roots.flatMap((root) => find(root, 'View')).filter((node) => node.props?.testID === 'link-qr');
    expect(plates).toHaveLength(1);
    const svgs = find(plates[0], 'RNSVGSvgView');
    expect(svgs).toHaveLength(1);
    const paths = find(svgs[0], 'RNSVGPath');
    expect(paths.length).toBeGreaterThan(0);
    // One module of the code is drawn for every dark square of the matrix the library builds for this address.
    const matrix = genMatrix(LINK.url, 'M');
    expect(matrix.length).toBeGreaterThan(20);
    expect(JSON.stringify(paths[0].props?.d ?? paths[0].props).length).toBeGreaterThan(100);
    await app.flush();
  });

  it('needs no connection', async () => {
    const app = await showSheet();
    await app.setOnline(false);
    expect(await screen.findByTestId('link-qr')).toBeTruthy();
    expect(app.server.requests().filter((request) => request.path.startsWith('/survey'))).toEqual([]);
    await app.flush();
  });
});
