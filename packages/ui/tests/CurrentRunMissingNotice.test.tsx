import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import CurrentRunMissingNotice from '../src/components/shared/CurrentRunMissingNotice';

describe('CurrentRunMissingNotice', () => {
  it('renders the missing run notice', () => {
    render(<CurrentRunMissingNotice className="mt-2" />);

    expect(
      screen.getByText('Current run is not in history (history disabled or not yet saved).')
    ).toBeInTheDocument();
  });
});
