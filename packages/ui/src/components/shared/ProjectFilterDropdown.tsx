import { useEffect, useMemo, useRef, useState } from 'react';
import type { RemoteProjectSummary } from '@zen-reports/zen-core/browser';

export interface ProjectFilterDropdownProps {
  projects: RemoteProjectSummary[];
  selectedProjectId: string;
  onSelectProject?: (projectId: string) => void;
  fallbackLabel?: string;
  ariaLabel?: string;
  align?: 'left' | 'right';
  variant?: 'breadcrumb' | 'toolbar';
}

/**
 * Searchable project selector dropdown used in the header breadcrumb and RunSwitcherModal.
 *
 * @param props - Component properties.
 * @param props.projects - List of projects available to filter or switch between.
 * @param props.selectedProjectId - Currently selected project id, or empty string for all projects.
 * @param props.onSelectProject - Callback invoked when the user selects a project.
 * @param props.fallbackLabel - Label shown when no project is selected in breadcrumb mode.
 * @param props.ariaLabel - Accessible label for the trigger button.
 * @param props.align - Horizontal alignment of the dropdown popover ('left' or 'right').
 * @param props.variant - Visual style variant ('breadcrumb' or 'toolbar').
 * @returns The rendered dropdown element.
 */
export default function ProjectFilterDropdown({
  projects,
  selectedProjectId,
  onSelectProject,
  fallbackLabel = 'All projects',
  ariaLabel = 'Filter runs by project',
  align = 'right',
  variant = 'toolbar',
}: ProjectFilterDropdownProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const menuRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    searchInputRef.current?.focus();

    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [isOpen]);

  const selectedProject = useMemo(
    () => (selectedProjectId ? projects.find((p) => p.projectId === selectedProjectId) : undefined),
    [projects, selectedProjectId]
  );

  const filteredProjects = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return projects;
    return projects.filter(
      (p) => p.projectName.toLowerCase().includes(q) || p.projectId.toLowerCase().includes(q)
    );
  }, [projects, searchTerm]);

  const triggerLabel = selectedProject ? selectedProject.projectName : fallbackLabel;
  const triggerTitle = selectedProject
    ? `${selectedProject.projectName} (${selectedProject.projectId})`
    : fallbackLabel;

  const triggerClassName =
    variant === 'breadcrumb'
      ? 'inline-flex max-w-full cursor-pointer items-center gap-1.5 rounded-md border border-border-default bg-surface-100/80 px-2.5 py-0.5 font-extrabold text-text-ink transition-colors hover:bg-surface-200 dark:bg-surface-200/60 dark:text-text-on-primary dark:hover:bg-surface-200'
      : `inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg border px-3 text-xs font-medium transition-colors ${
          selectedProjectId
            ? 'border-accent-blue/50 bg-accent-blue/10 text-accent-blue'
            : 'border-border-default bg-surface-100 text-text-body-mid hover:bg-surface-200 dark:bg-surface-200 dark:text-text-on-primary'
        }`;

  return (
    <div ref={menuRef} className="relative min-w-0 shrink-0">
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-label={ariaLabel}
        title={triggerTitle}
        onClick={() => {
          setIsOpen((prev) => !prev);
          setSearchTerm('');
        }}
        className={triggerClassName}
      >
        <span className={variant === 'breadcrumb' ? 'truncate' : 'max-w-40 truncate sm:max-w-50'}>
          {triggerLabel}
        </span>
        {variant === 'breadcrumb' ? (
          <svg
            className="size-3.5 shrink-0 text-text-muted"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth={2}
          >
            <path strokeLinecap="round" strokeLinejoin="round" d="M8 9l4-4 4 4m0 6l-4 4-4-4" />
          </svg>
        ) : (
          <svg
            className={`size-3.5 shrink-0 opacity-70 transition-transform ${
              isOpen ? 'rotate-180' : ''
            }`}
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth={2}
          >
            <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
          </svg>
        )}
      </button>

      {isOpen && (
        <div
          className={`absolute top-full ${
            align === 'left' ? 'left-0' : 'right-0'
          } z-40 mt-1.5 w-80 overflow-hidden rounded-lg border border-border-default bg-surface-100 shadow-lg dark:bg-surface-200`}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.stopPropagation();
              setIsOpen(false);
            }
          }}
        >
          <div className="border-b border-border-default p-2">
            <input
              ref={searchInputRef}
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Filter projects by name or ID..."
              aria-label="Filter projects"
              className="w-full rounded-md border border-border-default bg-canvas px-2.5 py-1.5 text-xs font-normal text-text-ink placeholder:text-text-muted focus:border-accent-blue focus:outline-none dark:text-text-on-primary"
            />
          </div>

          <div role="listbox" aria-label="Projects" className="max-h-60 overflow-y-auto p-1">
            {!searchTerm.trim() && (
              <button
                type="button"
                role="option"
                aria-selected={selectedProjectId === ''}
                onClick={() => {
                  onSelectProject?.('');
                  setIsOpen(false);
                }}
                className={`flex w-full items-center justify-between rounded-md px-2.5 py-2 text-left text-xs transition-colors ${
                  selectedProjectId === ''
                    ? 'bg-accent-blue/10 font-semibold text-accent-blue'
                    : 'font-normal text-text-ink hover:bg-surface-200 dark:text-text-on-primary dark:hover:bg-surface-200/50'
                }`}
              >
                <span>All projects</span>
                <span className="text-[11px] text-text-muted">
                  {projects.reduce((sum, p) => sum + p.runCount, 0)}
                </span>
              </button>
            )}

            {filteredProjects.length === 0 ? (
              <div className="px-2.5 py-3 text-center text-xs font-normal text-text-muted">
                No matching projects
              </div>
            ) : (
              filteredProjects.map((project) => {
                const isActive = project.projectId === selectedProjectId;
                return (
                  <button
                    key={project.projectId}
                    type="button"
                    role="option"
                    aria-selected={isActive}
                    onClick={() => {
                      onSelectProject?.(project.projectId);
                      setIsOpen(false);
                    }}
                    className={`flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-left transition-colors ${
                      isActive
                        ? 'bg-accent-blue/10 text-accent-blue'
                        : 'text-text-ink hover:bg-surface-200 dark:text-text-on-primary dark:hover:bg-surface-200/50'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-xs font-medium">{project.projectName}</div>
                      <div className="truncate font-mono text-[11px] font-normal text-text-muted">
                        {project.projectId}
                      </div>
                    </div>
                    <span className="shrink-0 text-[11px] font-normal text-text-muted">
                      {project.runCount}
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
