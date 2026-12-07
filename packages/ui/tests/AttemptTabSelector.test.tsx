import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { AttemptTabSelector } from '../src/components/shared/test-case-detail/AttemptTabSelector';
import type { AttemptView } from '../src/components/shared/test-case-detail/AttemptView';

const mockAttempts = [
  {
    retryIndex: 0,
    status: 'failed',
    duration: 1200,
    steps: [],
    errors: [],
    attachments: [],
    annotations: [],
    stdout: [],
    stderr: [],
  },
  {
    retryIndex: 1,
    status: 'passed',
    duration: 900,
    steps: [],
    errors: [],
    attachments: [],
    annotations: [],
    stdout: [],
    stderr: [],
  },
] as unknown as AttemptView[];

describe('AttemptTabSelector', () => {
  it('renders attempt tabs and calls onSelectAttempt when clicked', () => {
    const onSelectAttempt = vi.fn();
    render(
      <AttemptTabSelector
        attempts={mockAttempts}
        activeAttemptIdx={0}
        onSelectAttempt={onSelectAttempt}
      />
    );

    const buttons = screen.getAllByRole('button');
    expect(buttons).toHaveLength(2);

    fireEvent.click(buttons[1]);
    expect(onSelectAttempt).toHaveBeenCalledWith(1);
  });
});
