import { useEffect, useLayoutEffect, useRef, useState } from 'react';

/** Vertical gap in pixels between the trigger button and popover menu (matches Tailwind spacing 1.5). */
const MENU_OFFSET_PX = 6;

/** Vertical placement options for the DropdownSelect popover menu. */
export type DropdownSelectPlacement = 'bottom' | 'top' | 'auto';

/**
 * Determines whether an open popover menu should render above or below its trigger
 * based on available vertical space inside clipping scroll ancestors and the viewport.
 *
 * @param container - Wrapper element containing the trigger and menu.
 * @param trigger - Trigger button element the menu is anchored to.
 * @param menu - Rendered popover menu element used to measure height.
 * @returns `'top'` when the menu would be clipped below and has more room above, otherwise `'bottom'`.
 */
function resolveVerticalPlacement(
  container: HTMLElement,
  trigger: HTMLElement,
  menu: HTMLElement
): 'top' | 'bottom' {
  const menuHeight = menu.offsetHeight;
  if (menuHeight <= 0) return 'bottom';

  const { marginTop, marginBottom } = window.getComputedStyle(menu);
  const menuOffset =
    Math.max(parseFloat(marginTop) || 0, parseFloat(marginBottom) || 0) || MENU_OFFSET_PX;

  let clipTop = 0;
  let clipBottom = window.innerHeight;

  let parent = container.parentElement;
  while (parent && parent !== document.body && parent !== document.documentElement) {
    const { overflowY, position } = window.getComputedStyle(parent);
    if (
      overflowY === 'auto' ||
      overflowY === 'scroll' ||
      overflowY === 'hidden' ||
      overflowY === 'clip'
    ) {
      const rect = parent.getBoundingClientRect();
      const innerTop = rect.top + parent.clientTop;
      const innerBottom = innerTop + parent.clientHeight;
      clipTop = Math.max(clipTop, innerTop);
      clipBottom = Math.min(clipBottom, innerBottom);
    }
    // Fixed elements create a viewport-relative containing block, so outer scroll ancestors do not clip descendants.
    if (position === 'fixed') break;
    parent = parent.parentElement;
  }

  const triggerRect = trigger.getBoundingClientRect();
  const requiredHeight = menuHeight + menuOffset;
  const spaceBelow = clipBottom - triggerRect.bottom;
  const spaceAbove = triggerRect.top - clipTop;

  return spaceBelow < requiredHeight && spaceAbove > spaceBelow ? 'top' : 'bottom';
}

/** A single selectable entry rendered inside a DropdownSelect menu. */
export interface DropdownSelectOption<T extends string = string> {
  value: T;
  label: string;
}

/** Props for the themed DropdownSelect control. */
export interface DropdownSelectProps<T extends string = string> {
  value: T;
  options: readonly DropdownSelectOption<T>[];
  onChange: (value: T) => void;
  /** When true, renders the accent border and ring used to flag modified fields. */
  isChanged?: boolean;
  /** Horizontal placement of the popover menu relative to the trigger ('left' or 'right'). */
  align?: 'left' | 'right';
  /** Vertical placement of the popover menu relative to the trigger ('bottom', 'top', or 'auto'). */
  placement?: DropdownSelectPlacement;
  /** Identifier forwarded to the trigger button. */
  id?: string;
  /** Accessible label announced for the trigger button and (by default) its popover menu. */
  ariaLabel: string;
  /** Optional accessible label override for the popover menu; defaults to ariaLabel. */
  menuAriaLabel?: string;
  /** Extra classes appended to the positioning wrapper (e.g. 'inline-flex shrink-0 items-center min-w-37.5'). */
  className?: string;
  /** Extra classes appended to the popover menu (e.g. 'w-48' or 'min-w-full w-max'). */
  menuClassName?: string;
}

/**
 * Themed dropdown select control: a bordered trigger button with a chevron plus an
 * animated popover menu that marks the selected option with a check. Closes on
 * outside click or Escape, supports arrow/Home/End keyboard navigation, and
 * returns focus to the trigger on close.
 *
 * @param props - Component properties.
 * @param props.value - Currently selected option value.
 * @param props.options - Selectable entries rendered in the popover menu.
 * @param props.onChange - Callback invoked with the newly selected option value.
 * @param props.isChanged - When true, renders the accent border and ring used to flag modified fields.
 * @param props.align - Horizontal alignment of the popover menu relative to the trigger.
 * @param props.placement - Vertical placement of the popover menu ('bottom', 'top', or 'auto' to flip above when clipped below).
 * @param props.id - Identifier forwarded to the trigger button.
 * @param props.ariaLabel - Accessible label announced for the trigger button and (by default) its popover menu.
 * @param props.menuAriaLabel - Optional accessible label override for the popover menu.
 * @param props.className - Extra classes appended to the positioning wrapper.
 * @param props.menuClassName - Extra classes appended to the popover menu.
 * @returns The rendered dropdown control.
 */
export default function DropdownSelect<T extends string = string>({
  value,
  options,
  onChange,
  isChanged = false,
  align = 'left',
  placement = 'bottom',
  id,
  ariaLabel,
  menuAriaLabel,
  className = '',
  menuClassName = '',
}: DropdownSelectProps<T>) {
  const [isOpen, setIsOpen] = useState(false);
  const [resolvedPlacement, setResolvedPlacement] = useState<'top' | 'bottom'>('bottom');
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (!isOpen || placement !== 'auto') return;
    if (!containerRef.current || !triggerRef.current || !menuRef.current) return;

    const nextPlacement = resolveVerticalPlacement(
      containerRef.current,
      triggerRef.current,
      menuRef.current
    );
    // Keep auto-placement synchronized before paint so the menu never flickers or clips on open.
    setResolvedPlacement(nextPlacement);
  }, [isOpen, placement, options.length]);

  useEffect(() => {
    if (!isOpen) return;

    /** Closes the popover when a mouse press lands outside the dropdown. */
    function handleClickOutside(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    }

    /** Handles Escape (closing and restoring focus) and Arrow/Home/End navigation inside the menu. */
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.stopImmediatePropagation();
        setIsOpen(false);
        triggerRef.current?.focus();
        return;
      }

      if (!menuRef.current) return;
      const items = Array.from(
        menuRef.current.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')
      );
      if (items.length === 0) return;

      const currentIndex = items.indexOf(document.activeElement as HTMLButtonElement);
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        const nextIndex = currentIndex < 0 ? 0 : (currentIndex + 1) % items.length;
        items[nextIndex].focus();
      } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        const prevIndex =
          currentIndex < 0 ? items.length - 1 : (currentIndex - 1 + items.length) % items.length;
        items[prevIndex].focus();
      } else if (event.key === 'Home') {
        event.preventDefault();
        items[0].focus();
      } else if (event.key === 'End') {
        event.preventDefault();
        items[items.length - 1].focus();
      }
    }

    document.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('keydown', handleKeyDown, true);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [isOpen]);

  const selectedLabel = options.find((opt) => opt.value === value)?.label ?? value;
  const effectivePlacement = placement === 'auto' ? resolvedPlacement : placement;
  const verticalClassName =
    effectivePlacement === 'top'
      ? 'bottom-full mb-1.5 origin-bottom'
      : 'top-full mt-1.5 origin-top';

  const triggerStateClassName = isOpen
    ? 'border-accent-blue bg-accent-blue/15 text-accent-blue'
    : isChanged
      ? 'border-accent-blue ring-1 ring-accent-blue/30 bg-surface-100 text-text-ink dark:bg-surface-200 dark:text-text-on-primary'
      : 'border-border-default bg-surface-100 text-text-ink hover:bg-surface-200/80 dark:bg-surface-200 dark:text-text-on-primary';

  return (
    <div ref={containerRef} className={`relative ${className}`.trimEnd()}>
      <button
        ref={triggerRef}
        type="button"
        id={id}
        aria-haspopup="true"
        aria-expanded={isOpen}
        aria-label={ariaLabel}
        onClick={() => setIsOpen((prev) => !prev)}
        className={`group inline-flex h-7.5 w-full cursor-pointer items-center justify-between gap-2 rounded-lg border px-2.5 text-xs leading-none font-medium shadow-2xs transition-all select-none focus-visible:ring-2 focus-visible:ring-accent-blue focus-visible:outline-none ${triggerStateClassName}`}
      >
        <span className="min-w-0 truncate">{selectedLabel}</span>
        <svg
          className={`size-3 shrink-0 text-text-body-mid transition-transform duration-150 dark:text-text-muted ${
            isOpen ? 'rotate-180 text-accent-blue' : ''
          }`}
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth={2}
        >
          <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
        </svg>
      </button>

      {isOpen && (
        <div
          ref={menuRef}
          role="menu"
          aria-label={menuAriaLabel ?? ariaLabel}
          className={`absolute ${verticalClassName} z-50 ${
            align === 'left' ? 'left-0' : 'right-0'
          } animate-in rounded-lg border border-border-default bg-surface-50 py-1 text-xs shadow-xl duration-100 fade-in zoom-in-95 dark:bg-surface-100 ${menuClassName}`.trimEnd()}
        >
          {options.map((opt) => {
            const isSelected = value === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                role="menuitem"
                onClick={() => {
                  onChange(opt.value);
                  setIsOpen(false);
                  triggerRef.current?.focus();
                }}
                className={`flex w-full cursor-pointer items-center justify-between gap-2 px-3 py-2 text-left transition-colors ${
                  isSelected
                    ? 'bg-accent-blue/10 font-semibold text-accent-blue'
                    : 'font-medium text-text-ink hover:bg-surface-100 dark:text-text-on-primary dark:hover:bg-surface-200'
                }`}
              >
                <span>{opt.label}</span>
                {isSelected && (
                  <svg
                    className="size-3.5 shrink-0 text-accent-blue"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                    strokeWidth={2.5}
                  >
                    <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" />
                  </svg>
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
