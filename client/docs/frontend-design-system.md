# Frontend design system

The Make It Happen workspace helps people move from capture through review and action. Keep the primary action for a page visible on a phone. Calendar tools sit alongside the rest of the workspace.

## Tokens and typography

Use the Tailwind tokens from `src/index.css` and the component styles in `src/foundation.css`.

| Tailwind token | Value | Use |
| --- | --- | --- |
| `primary` | `#176B50` | Primary actions, focus indicators and active text |
| `accent` | `#16805C` | Secondary emphasis and interactive borders |
| `soft-green` | `#E5F3EC` | Selected navigation and success surfaces |
| `page` | `#F8FAF9` | App background |
| `surface` | `#FFFFFF` | Cards, forms, dialogs and navigation |
| `ink` | `#17251F` | Headings and body text |
| `muted` | `#64748B` | Supporting copy and placeholders on white or the page background |
| `error` | `#DC2626` | Error indicators and invalid control borders |
| `warning` | `#B45309` | Warning text on the warning surface |
| `info` | `#2563EB` | Information accent |
| `line` | `#DCE6E0` | Subtle separators and surface borders |
| `control-line` | `#81978A` | Visible boundaries on form controls |

Inter is preferred when installed. The fallback stack uses system sans-serif and requires no font download. Use one page-level heading via `PageHeader`, then descriptive section headings at the next appropriate level. Page titles scale from 28px to 40px. Supporting copy is typically 14–15px and form inputs use 16px. Use the existing 4px spacing scale, 12px corners for controls and 16px corners for cards. Use the light theme and the shared subtle card shadow.

Use semantic tone variants for foreground and background pairings. Feedback uses stronger red and blue foregrounds on tinted surfaces. Pair green emphasis with white or soft green as implemented by the primitives. For new pairs, check WCAG contrast of 4.5:1 for standard text and 3:1 for relevant control boundaries and focus indicators. The legacy `brand-*` and `indigo` aliases support existing screens. Use the semantic tokens in new work.

## Brand assets

- `src/assets/brand-logo.png` is the supplied source artwork. Keep it as the reference for the ascending bars, arrow, checkmark, and original greens.
- `public/favicon.svg` is the optimized production mark. Its square view box and transparent background work in the browser tab and on app surfaces. Use this same vector in the interface.
- Use `Brand` for the linked mark and visible product name in workspace and auth headers. Use `BrandMark` when the surrounding UI already includes the product name. Both render the mark in a 36×36px box, with existing transparent space and proportions. The linked brand has a minimum 44px touch target.
- Keep the mark on a light, uncluttered surface. Preserve its colours and aspect ratio. The image has an empty alt attribute because the adjacent text names the product. Any future icon-only brand link needs an explicit accessible name.

## Shared components

| Location under `src/components/ui` | Exports and purpose |
| --- | --- |
| `Primitives.jsx` | `Button`, `ButtonLink` for route links, `Card`, `Badge`, `FormControl` and `Field` for composed controls |
| `Page.jsx` | `PageContainer` and `PageHeader` with optional description and actions |
| `Feedback.jsx` | `LoadingState`, `EmptyState`, `ErrorState` for page or section recovery, and `Feedback` for inline messages |
| `Modal.jsx` | `Modal` with native dialog behaviour and `ConfirmDialog` with Cancel focused by default |
| `Brand.jsx` | `Brand` for the wordmark and home link, `BrandMark` for the icon beside existing brand text |

```jsx
<PageContainer width="narrow">
  <PageHeader title="Review capture" description="Check the draft before saving." />
  <Card as="form" className="space-y-4 p-5" onSubmit={handleSubmit}>
    <FormControl
      label="Task title"
      required
      error={errors.title?.message}
      {...register("title")}
    />
    <FormControl as="textarea" label="Description" rows={3} {...register("description")} />
    <Button type="submit" disabled={isSaving}>Save task</Button>
    <ButtonLink variant="ghost" to="/capture">Back to Capture</ButtonLink>
  </Card>
</PageContainer>
```

`Button` defaults to `type="button"`. Its variants are `primary`, `secondary`, `ghost`, and `danger`. Add `ui-icon-button` and a descriptive accessible name for icon-only actions. `FormControl` renders an input, select, or textarea with a connected label, optional hint and inline error. `Field` supplies those pieces for a composite control, such as the password field. Connect the composite input to the hint and error IDs explicitly. `Badge` is for short read-only labels and supports neutral, success, warning, error, and info tones.

```jsx
<ConfirmDialog
  open={Boolean(taskToDelete)}
  title="Delete task?"
  description="This removes the task from My Tasks."
  confirmLabel="Delete task"
  destructive
  onClose={dismissConfirmation}
  onConfirm={confirmDelete}
/>
```

Use `Modal` for focused workflows such as a short form. Native modality keeps the background inert. Use `data-initial-focus` for an intentional starting point and keep the trigger mounted for focus restoration. Escape and the close button dismiss a dialog. Use `pending` in a form dialog when the operation needs to finish before dismissal. Keep write failures inside the dialog with the user's edits.

## Routes and responsive layout

| Path | Workspace behaviour |
| --- | --- |
| `/today` | Default authenticated route with capture shortcuts, Do-Next, progress, deadlines and today’s work sessions. |
| `/tasks` | Current task list, filters, task creation, editing, completion and deletion. |
| `/tasks/:id` | Task editing, manual and AI subtasks, and linked work sessions. |
| `/capture` | Text, image, camera and PDF capture with editable drafts and selective confirmation. |
| `/calendar` | Calendar views, block editing, AI proposal review, and an active-task scheduling panel. |
| `/settings` | Account identity and sign-out, reached from the avatar or sidebar account link. |
| `/dashboard` | Protected compatibility redirect to `/calendar`. |
| `/`, `/login`, `/register`, `/forgot-password` | Public entry and auth routes. Authenticated visits to `/` go to Today. Sign-in and registration can return to an allowlisted protected URL. |

Primary navigation uses real links and derived active states. Keep My Tasks selected on its detail URLs. Add new protected routes below `ProtectedRoute` and inside the shell in `src/App.jsx`. Update `src/routes/workspacePaths.js` when a new route needs a post-auth return path.

- Below 1024px, the app has a top account link and a fixed four-item bottom navigation. The layout accounts for safe-area insets and reserves bottom space for content.
- From 640px, page header actions can sit beside the heading. The page keeps a single-column reading order on narrow screens. Use responsive grids for complementary content and let actions wrap.
- From 1024px, a 224px sidebar takes the place of mobile navigation. Set the main content width with `PageContainer`. Standard is 64rem, narrow is 44rem, and wide is 100rem, including padding.
- Keep the document free of horizontal overflow. A calendar grid can scroll within its own container. Preserve keyboard access to every responsive action.

## Feedback and accessibility

- Show `LoadingState` while data is pending. Show `EmptyState` after a successful response when there are no matching records. Give the reader a specific explanation and an action if one helps.
- Use `ErrorState` with a meaningful retry for recoverable read failures. Use inline `Feedback` for failed operations or confirmation, and field errors for specific inputs. Keep the user's draft when recovery is possible. Reconcile an uncertain create before retrying a write.
- Keep new controls at least 44×44 CSS pixels, label fields visibly, and give icon actions an accessible name. Use text or icons alongside colour to convey state. Ensure selected links, toggles and controls expose the corresponding semantic state.
- Keep visible keyboard focus, one main landmark and one page title. The shell includes a skip link and moves focus to main content after workspace route changes.
- Use polite status updates for loading and success, and alerts for errors and warnings. Avoid announcing the same event in multiple live regions. Respect reduced motion. Use keyboard checks for modal focus, Escape and returning to the trigger.

## Ownership and integration

- `src/index.css`, `src/foundation.css`, `src/components/ui`, `src/layouts/DashboardLayout.jsx`, and route registration are shared foundation. Extend these primitives when an interaction recurs across workflows. Keep workflow-specific state and design in the owning page and feature components.
- Today owns `src/pages/TodayPage.jsx`. Capture owns `src/pages/CapturePage.jsx` and future review components. The task list and detail routes own `src/components/tasks` and `src/pages/TaskDetailsPage.jsx`. Calendar owns `src/pages/PlannerPage.jsx` and the planner, workspace and AI assistant components it embeds.
- Login and registration use `src/components/Auth`. Account identity and logout are in `src/pages/AccountPage.jsx`. The AuthContext and protected route own session hydration and verification. SessionBoundary keys the account workspace by session identity.
- Read and write through the existing context and API services. Capture and check the initiating session around asynchronous work before updating UI state. Use abort signals where the service supports them. Keep transient and private data inside the keyed workspace. Render logout feedback from AuthContext and allow local sign-out to complete immediately.
- Follow the [frontend API contract](../../server_api/docs/frontend-api-integration.md) and [calendar–task contract](../../server_api/docs/calendar-task-integration.md). The backend owns IDs, account data, calendar links, and Do-Next ranking. Treat task deadlines separately from calendar block times.
