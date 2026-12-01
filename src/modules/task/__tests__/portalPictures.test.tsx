/**
 * The photos of an audit task come from the inspection and from the action: files on the portal, which serves files to signed-in people
 * only (owner report after build 207). A photo on the portal loads with the person's bearer in the pager and in the full-screen view;
 * one on another host (an ibb.co upload) is loaded as it is, with no header.
 */
import { fireEvent, render, screen } from '@testing-library/react-native';

import { configureTestToken, forgetTestToken, portalSource } from '@/lib/api/testing/portalToken';
import { ThemeProvider } from '@/ui';

import { PhotoPager } from '../components/PhotoPager';
import type { TaskPhoto } from '../types';

const HIDDEN = { includeHiddenElements: true } as const;
const photos: TaskPhoto[] = [
  { url: 'audit/photos/inspections/test-1.jpg', source: 'inspection' },
  { url: 'https://i.ibb.co/abc123/test-2.jpg', source: 'action' },
];

beforeEach(() => configureTestToken());
afterEach(() => forgetTestToken());

const show = () =>
  render(
    <ThemeProvider scheme="light">
      <PhotoPager photos={photos} />
    </ThemeProvider>,
  );

describe('the pager of a task', () => {
  it('loads a photo that is a path on the portal with the bearer, and one on another host with no header', async () => {
    await show();
    const first = await screen.findByTestId('task-photos-photo-0', HIDDEN);
    expect((await screen.findAllByTestId('mock-image', HIDDEN))[0]?.props.source).toEqual(portalSource('audit/photos/inspections/test-1.jpg'));
    expect(first).toBeTruthy();
    const images = screen.getAllByTestId('mock-image', HIDDEN);
    expect(images[1]?.props.source).toEqual({ uri: 'https://i.ibb.co/abc123/test-2.jpg' });
    expect(images[1]?.props.source).not.toHaveProperty('headers');
  });

  it('opens the full-screen view with the same address and the bearer', async () => {
    await show();
    await fireEvent.press(await screen.findByTestId('task-photos-photo-0'));
    await screen.findByTestId('task-photo-viewer');
    const viewer = await screen.findByTestId('task-photo-viewer-page-0', HIDDEN);
    const image = await screen.findByTestId('task-photo-viewer-image-0', HIDDEN);
    expect(viewer).toBeTruthy();
    expect(image.props.contentFit).toBe('contain');
    expect(image.props.source).toEqual(portalSource('audit/photos/inspections/test-1.jpg'));
  });

  it('loads the next photo of the full-screen view as it is, with no header, when it is on another host', async () => {
    await show();
    await fireEvent.press(await screen.findByTestId('task-photos-photo-0'));
    const next = await screen.findByTestId('task-photo-viewer-image-1', HIDDEN);
    expect(next.props.source).toEqual({ uri: 'https://i.ibb.co/abc123/test-2.jpg' });
    expect(next.props.source).not.toHaveProperty('headers');
  });
});
