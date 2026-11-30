import { useMemo, useState } from 'react';
import SearchInput from './SearchInput';
import BaseModal from './BaseModal';

export interface TagCloudOption {
  tag: string;
  count: number;
}

interface TagCloudModalProps {
  isOpen: boolean;
  onClose: () => void;
  tagsWithCounts: TagCloudOption[];
  selectedTags: string[];
  onApply: (tags: string[]) => void;
  title?: string;
}

export default function TagCloudModal({
  isOpen,
  onClose,
  tagsWithCounts,
  selectedTags,
  onApply,
  title = 'Filter by Tags',
}: TagCloudModalProps) {
  const [prevIsOpen, setPrevIsOpen] = useState(isOpen);
  const [tempSelection, setTempSelection] = useState<string[]>(selectedTags);
  const [searchTerm, setSearchTerm] = useState('');

  if (isOpen !== prevIsOpen) {
    setPrevIsOpen(isOpen);
    if (isOpen) {
      setTempSelection([...selectedTags]);
      setSearchTerm('');
    }
  }

  const sortedTags = useMemo(() => {
    return [...tagsWithCounts].sort((a, b) => {
      if (b.count !== a.count) return b.count - a.count;
      return a.tag.localeCompare(b.tag);
    });
  }, [tagsWithCounts]);

  const filteredTags = useMemo(() => {
    if (!searchTerm.trim()) return sortedTags;
    const query = searchTerm.trim().toLowerCase();
    return sortedTags.filter((t) => t.tag.toLowerCase().includes(query));
  }, [sortedTags, searchTerm]);

  const toggleTag = (tag: string) => {
    setTempSelection((prev) =>
      prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]
    );
  };

  const handleSelectAll = () => {
    setTempSelection(filteredTags.map((t) => t.tag));
  };

  const handleClear = () => {
    setTempSelection([]);
  };

  const handleApply = () => {
    onApply(tempSelection);
    onClose();
  };

  return (
    <BaseModal
      isOpen={isOpen}
      onClose={onClose}
      title={<h3 className="text-lg font-bold text-text-ink dark:text-text-on-primary">{title}</h3>}
      subtitle={`Select one or more tags to filter test execution results (${tagsWithCounts.length} available tags)`}
      maxWidthClass="max-w-xl"
      maxHeightClass="max-h-[85vh]"
      footerActions={
        <div className="flex w-full items-center justify-between">
          <span className="text-xs font-medium text-text-muted">
            {tempSelection.length} tag(s) selected
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="cursor-pointer rounded-md border border-border-default bg-surface-100 px-4 py-1.5 text-xs font-semibold text-text-body-mid transition-colors hover:bg-surface-200 hover:text-text-ink dark:hover:bg-surface-200/50 dark:hover:text-text-on-primary"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleApply}
              className="cursor-pointer rounded-full bg-accent-blue px-4 py-1.5 text-xs font-bold text-text-on-primary shadow-xs transition-colors hover:bg-accent-blue/90 dark:text-surface-950"
            >
              Apply Filter
            </button>
          </div>
        </div>
      }
    >
      <div className="space-y-4">
        {/* Toolbar & Search */}
        <div className="flex flex-col items-stretch justify-between gap-3 sm:flex-row sm:items-center">
          <SearchInput
            value={searchTerm}
            onChange={setSearchTerm}
            placeholder="Search tags by tag name..."
            className="w-full sm:w-64"
          />
          <div className="flex items-center gap-2 text-xs">
            <button
              type="button"
              onClick={handleSelectAll}
              className="cursor-pointer rounded-md border border-border-default bg-surface-100 px-2.5 py-1 text-xs font-semibold text-text-body-mid transition-colors hover:border-accent-blue hover:text-accent-blue dark:hover:bg-surface-200/50"
            >
              Select All ({filteredTags.length})
            </button>
            <button
              type="button"
              onClick={handleClear}
              className="cursor-pointer rounded-md border border-border-default bg-surface-100 px-2.5 py-1 text-xs font-semibold text-text-body-mid transition-colors hover:border-danger hover:text-danger dark:hover:bg-surface-200/50"
            >
              Clear
            </button>
          </div>
        </div>

        {/* Tag Cloud List */}
        <div className="max-h-80 min-h-48 overflow-y-auto rounded-md border border-border-default bg-surface-50/50 p-2">
          {filteredTags.length === 0 ? (
            <div className="flex h-40 items-center justify-center text-xs text-text-muted">
              No matching tags found
            </div>
          ) : (
            <div className="flex flex-wrap gap-2">
              {filteredTags.map(({ tag, count }) => {
                const isSelected = tempSelection.includes(tag);
                const cleanTag = tag.replace(/^@/, '');
                return (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => toggleTag(tag)}
                    className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full px-3 py-1.5 text-xs transition-all ${
                      isSelected
                        ? 'bg-accent-blue font-bold text-text-on-primary shadow-xs ring-2 ring-accent-blue/30 dark:text-surface-950'
                        : 'border border-border-default bg-surface-100 text-text-body-mid hover:border-accent-blue/60 hover:text-text-ink dark:bg-surface-100 dark:hover:bg-surface-200/40'
                    }`}
                  >
                    <span>@{cleanTag}</span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold transition-colors ${
                        isSelected
                          ? 'border border-black/10 bg-black/20 text-text-on-primary dark:border-surface-950/20 dark:bg-surface-950/30 dark:text-surface-950'
                          : 'border border-border-default bg-canvas text-text-ink shadow-2xs dark:bg-surface-200 dark:text-text-on-primary'
                      }`}
                    >
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </BaseModal>
  );
}
