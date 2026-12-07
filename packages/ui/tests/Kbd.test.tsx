import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { Kbd } from '../src/components/shared/Kbd';

describe('Kbd', () => {
  it('renders the key label inside a kbd element with the sm size classes', () => {
    render(<Kbd>Esc</Kbd>);

    const kbd = screen.getByText('Esc');
    expect(kbd.tagName).toBe('KBD');
    expect(kbd.className).toContain('h-4.5');
  });

  it('renders an SVG arrow icon for directional key glyphs', () => {
    const { container } = render(<Kbd>←</Kbd>);

    expect(screen.queryByText('←')).not.toBeInTheDocument();
    expect(container.querySelector('kbd svg')).not.toBeNull();
  });

  it('renders the same arrow icon for word-based key aliases', () => {
    const { container } = render(<Kbd>Left</Kbd>);

    expect(screen.queryByText('Left')).not.toBeInTheDocument();
    expect(container.querySelector('kbd svg')?.getAttribute('class')).toContain('h-2.5');
  });

  it('uses the md size classes when size is md', () => {
    render(<Kbd size="md">Esc</Kbd>);

    expect(screen.getByText('Esc').className).toContain('h-5');
  });

  it('adds the pressed-key styling to the keycap variant', () => {
    render(<Kbd variant="keycap">Esc</Kbd>);

    expect(screen.getByText('Esc').className).toContain('border-b-[2px]');
  });

  it('omits the pressed-key border for the flat keycap variant', () => {
    render(
      <Kbd variant="keycap" flat>
        Esc
      </Kbd>
    );

    expect(screen.getByText('Esc').className).not.toContain('border-b-[2px]');
  });

  it('prefixes the label with a keyboard icon when requested', () => {
    const { container } = render(<Kbd showKeyboardIcon>Esc</Kbd>);

    expect(container.querySelector('kbd')?.querySelectorAll('svg')).toHaveLength(1);
  });

  it('passes through the title attribute and an extra className', () => {
    render(
      <Kbd title="Toggle dark mode" className="mx-2">
        Esc
      </Kbd>
    );

    const kbd = screen.getByTitle('Toggle dark mode');
    expect(kbd.className).toContain('mx-2');
  });
});
