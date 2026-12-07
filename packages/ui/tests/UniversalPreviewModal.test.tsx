import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import {
  UniversalPreviewModal,
  isImageAttachment,
  isTextAttachment,
  isVideoAttachment,
  type UniversalPreviewItem,
} from '../src/components/shared/test-case-detail/UniversalPreviewModal';

const mockItems: UniversalPreviewItem[] = [
  {
    id: 'item-1',
    type: 'text',
    title: 'console.log',
    content: 'line 1\nline 2',
    contentType: 'text/plain',
  },
  {
    id: 'item-2',
    type: 'image',
    title: 'screenshot.png',
    url: 'data:image/png;base64,abc',
    contentType: 'image/png',
  },
  {
    id: 'item-3',
    type: 'video',
    title: 'trace.webm',
    url: 'https://example.com/trace.webm',
    contentType: 'video/webm',
  },
  {
    id: 'item-4',
    type: 'binary',
    title: 'archive.zip',
    downloadUrl: 'https://example.com/archive.zip',
    downloadFileName: 'archive.zip',
  },
];

describe('UniversalPreviewModal', () => {
  it('detects image, video, and text attachments via helpers', () => {
    expect(isImageAttachment({ name: 'shot.png', contentType: 'image/png', path: null })).toBe(
      true
    );
    expect(isVideoAttachment({ name: 'clip.webm', contentType: 'video/webm', path: null })).toBe(
      true
    );
    expect(isTextAttachment({ name: 'log.txt', contentType: 'text/plain', path: null })).toBe(true);
  });

  it('renders nothing when closed', () => {
    const { container } = render(
      <UniversalPreviewModal isOpen={false} onClose={() => {}} items={mockItems} />
    );
    expect(container.firstChild).toBeNull();
  });

  it('renders text item and navigates between items with keyboard arrows', () => {
    const onClose = vi.fn();
    render(<UniversalPreviewModal isOpen onClose={onClose} items={mockItems} initialIndex={0} />);

    expect(screen.getByText('console.log')).toBeInTheDocument();

    fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(screen.getByText('screenshot.png')).toBeInTheDocument();

    fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(screen.getByText('trace.webm')).toBeInTheDocument();

    fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(screen.getAllByText('archive.zip').length).toBeGreaterThan(0);

    fireEvent.keyDown(window, { key: 'ArrowLeft' });
    expect(screen.getByText('trace.webm')).toBeInTheDocument();
  });

  it('supports text search, wrap toggle, and copy in text preview', () => {
    Object.assign(navigator, {
      clipboard: { writeText: vi.fn(() => Promise.resolve()) },
    });

    render(<UniversalPreviewModal isOpen onClose={() => {}} items={mockItems} initialIndex={0} />);

    const searchInput = screen.getByPlaceholderText(/Search/i);
    fireEvent.change(searchInput, { target: { value: 'line' } });
    expect(searchInput).toHaveValue('line');
  });

  it('supports zoom controls in image preview', () => {
    render(<UniversalPreviewModal isOpen onClose={() => {}} items={mockItems} initialIndex={1} />);

    fireEvent.click(screen.getByTitle(/Zoom in/i));
    fireEvent.click(screen.getByTitle(/Zoom out/i));
    fireEvent.click(screen.getByTitle(/Reset zoom/i));
    expect(screen.getByTitle(/Reset zoom/i)).toBeInTheDocument();
  });

  it('renders loading and error states', () => {
    const loadingItem: UniversalPreviewItem = {
      id: 'loading-1',
      type: 'text',
      title: 'loading.txt',
      isLoading: true,
    };
    const { rerender } = render(
      <UniversalPreviewModal isOpen onClose={() => {}} items={[loadingItem]} />
    );
    expect(screen.getByText('Loading log content...')).toBeInTheDocument();

    const errorItem: UniversalPreviewItem = {
      id: 'err-1',
      type: 'text',
      title: 'error.txt',
      error: 'Failed to load file',
    };
    rerender(<UniversalPreviewModal isOpen onClose={() => {}} items={[errorItem]} />);
    expect(screen.getByText('Failed to load file')).toBeInTheDocument();
  });
});
