import { PAGE_SIZE_OPTIONS } from './usePagination';

export interface PageSizeControlProps {
  id: string;
  pageSize: number;
  onPageSizeChange: (size: number) => void;
  options?: number[];
  totalItems?: number;
}

/**
 * Dropdown control for selecting the number of rows displayed per page.
 *
 * @param props - Component properties for the page size control.
 * @param props.id - HTML id attribute for the select element and its label.
 * @param props.pageSize - Currently active page size.
 * @param props.onPageSizeChange - Callback invoked when a new page size is selected.
 * @param props.options - Optional array of page size choices (defaults to standard options).
 * @param props.totalItems - Optional total items count to filter out redundant large sizes.
 * @returns Rendered page size selector label and dropdown.
 */
export function PageSizeControl({
  id,
  pageSize,
  onPageSizeChange,
  options = PAGE_SIZE_OPTIONS,
  totalItems,
}: PageSizeControlProps) {
  const visibleOptions =
    typeof totalItems === 'number' && totalItems > 0
      ? options.filter((size, idx) => {
          if (size <= totalItems) return true;
          // Include the first size threshold that exceeds totalItems so the user can show "all",
          // but omit larger redundant tiers (e.g. don't show 100 if 50 already covers all items)
          return idx === 0 || options[idx - 1] < totalItems;
        })
      : options;
  return (
    <label
      className="flex items-center gap-2 text-xs font-medium text-text-ink dark:text-text-on-primary"
      htmlFor={id}
    >
      <span>Rows per page</span>
      <div className="relative inline-flex items-center">
        <select
          id={id}
          value={pageSize}
          onChange={(e) => onPageSizeChange(Number(e.target.value))}
          className="cursor-pointer appearance-none rounded-md border border-border-default bg-surface-100 py-1 pr-8 pl-3 text-xs font-semibold text-text-ink focus:ring-2 focus:ring-success-500 focus:outline-none dark:bg-surface-200 dark:text-text-on-primary"
        >
          {visibleOptions.map((size) => (
            <option key={size} value={size}>
              {size}
            </option>
          ))}
        </select>
        <svg
          className="pointer-events-none absolute right-2.5 size-3.5 shrink-0 text-text-body-mid dark:text-text-muted"
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth={2}
        >
          <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 8.25l-7.5 7.5-7.5-7.5" />
        </svg>
      </div>
    </label>
  );
}
