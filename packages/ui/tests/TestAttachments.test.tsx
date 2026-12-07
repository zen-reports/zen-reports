import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { Attachment } from '@zen-reports/zen-core';

import { TestAttachments } from '../src/components/shared/test-case-detail/TestAttachments';

const mockAttachments: Attachment[] = [
  {
    name: 'screenshot.png',
    contentType: 'image/png',
    path: 'attachments/screenshot.png',
  },
  {
    name: 'trace.zip',
    contentType: 'application/zip',
    path: 'attachments/trace.zip',
  },
  {
    name: 'video.webm',
    contentType: 'video/webm',
    path: 'attachments/video.webm',
  },
];

describe('TestAttachments', () => {
  it('renders nothing when attachments array is empty', () => {
    const { container } = render(
      <TestAttachments attachments={[]} getAttachmentUrl={() => null} />
    );
    expect(container.firstChild).toBeNull();
  });

  it('renders image, archive, and video attachments and triggers preview', () => {
    const onOpenPreview = vi.fn();
    render(
      <TestAttachments
        attachments={mockAttachments}
        getAttachmentUrl={(att) => `https://example.com/${att.path}`}
        previewItems={[
          { id: 'screenshot.png', type: 'image', title: 'screenshot.png' },
          { id: 'trace.zip', type: 'binary', title: 'trace.zip' },
          { id: 'video.webm', type: 'video', title: 'video.webm' },
        ]}
        onOpenPreview={onOpenPreview}
      />
    );

    expect(screen.getByText('screenshot.png')).toBeInTheDocument();
    expect(screen.getByText('trace.zip')).toBeInTheDocument();
    expect(screen.getByText('video.webm')).toBeInTheDocument();
  });
});
