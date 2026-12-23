# Project Filter Dropdown

A searchable project selector dropdown used in server mode when history contains more than one project. It allows switching the active project scope across the entire dashboard or filtering runs inside the [Run Switcher](./RunSwitcher.md) modal.

---

## Where It Appears

| Surface                                | Variant      | Behavior                                                                                                    |
| :------------------------------------- | :----------- | :---------------------------------------------------------------------------------------------------------- |
| [Header](./Header.md) breadcrumb       | `breadcrumb` | Replaces the static project title when multiple projects exist. Switching projects reloads dashboard data.  |
| [Run Switcher Modal](./RunSwitcher.md) | `toolbar`    | Filters the runs list by project. Selecting a project keeps the modal open and resets pagination to page 1. |

When only one project exists (or in offline standalone reports), the dropdown is hidden.

---

## Search & Selection

- Opening the dropdown automatically focuses the **Filter projects by name or ID…** input.
- Matches projects case-insensitively by both display name (`projectName`) and identifier (`projectId`).
- Each option displays the project name, monospaced project ID, and total run count.
- Selecting a project updates the `?projectId=` query parameter and resets the active run selection (`?runId=`). During the transition, the shared dimmed loading overlay (`Switching project…`) appears after a 200ms anti-flicker delay.

---

## Keyboard Behavior

- Pressing <kbd>Esc</kbd> while the dropdown is open closes the dropdown first and returns focus to the trigger button — without blurring the modal's search input or closing the parent modal.
- Clicking outside the dropdown closes it.

---

## Error Handling

If switching projects or loading remote history fails (for example, a `403` error when the requested project does not match the API key's scope), a dismissible **Remote history unavailable** alert banner is surfaced at the top of the dashboard and inside the Run Switcher modal. When local report data is available, the banner notes that the latest local run is still being displayed.

---

## Related

- Breadcrumb integration: [Header](./Header.md).
- Filtering runs by project: [Run Switcher](./RunSwitcher.md).
