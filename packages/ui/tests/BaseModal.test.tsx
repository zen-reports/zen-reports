import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import BaseModal from '../src/components/shared/BaseModal';

describe('BaseModal', () => {
  it('renders nothing when closed', () => {
    const { container } = render(
      <BaseModal isOpen={false} onClose={() => {}} title="Guide">
        Body
      </BaseModal>
    );

    expect(container.firstChild).toBeNull();
  });

  it('renders the title, subtitle, body, and footer actions', () => {
    render(
      <BaseModal
        isOpen
        onClose={() => {}}
        title="Shortcuts"
        subtitle="Keyboard cheatsheet"
        footerActions={<button type="button">Apply</button>}
      >
        Modal body
      </BaseModal>
    );

    expect(screen.getByText('Shortcuts')).toBeInTheDocument();
    expect(screen.getByText('Keyboard cheatsheet')).toBeInTheDocument();
    expect(screen.getByText('Modal body')).toBeInTheDocument();
    expect(screen.getByText('Apply')).toBeInTheDocument();
  });

  it('calls onClose from the header close button and from a backdrop click', () => {
    const onClose = vi.fn();
    const { container } = render(
      <BaseModal isOpen onClose={onClose} title="Shortcuts">
        Body
      </BaseModal>
    );

    fireEvent.click(screen.getByTitle('Close modal'));
    expect(onClose).toHaveBeenCalledTimes(1);

    const backdrop = container.firstElementChild as HTMLElement;
    fireEvent.click(backdrop);
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('ignores clicks inside the modal panel', () => {
    const onClose = vi.fn();
    render(
      <BaseModal isOpen onClose={onClose} title="Shortcuts">
        Body
      </BaseModal>
    );

    fireEvent.click(screen.getByText('Body'));
    expect(onClose).not.toHaveBeenCalled();
  });

  it('closes on Escape, but first blurs a focused text input instead', () => {
    const onClose = vi.fn();
    render(
      <BaseModal isOpen onClose={onClose} title="Shortcuts">
        <input placeholder="Search" />
      </BaseModal>
    );

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(onClose).toHaveBeenCalledTimes(1);

    const input = screen.getByPlaceholderText('Search');
    input.focus();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(document.activeElement).not.toBe(input);
  });

  it('renders a shortcuts bar with proper-cased labels, preserving explicit casing', () => {
    render(
      <BaseModal
        isOpen
        onClose={() => {}}
        title="Shortcuts"
        shortcuts={[
          { keyDesc: 'g', label: 'go to run' },
          { keyDesc: 'Ctrl+K', label: 'ctrl+K command', preserveCase: true },
        ]}
      >
        Body
      </BaseModal>
    );

    expect(screen.getByText('Go To Run')).toBeInTheDocument();
    expect(screen.getByText('ctrl+K command')).toBeInTheDocument();
  });
});
