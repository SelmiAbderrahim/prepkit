# PrepKit design system and role shells

The visual foundation, the shared primitives, the three role shells and the
rules for email sign-in pages. [STYLES.md](../STYLES.md) is the short version.

## Voice

PrepKit copy is calm, specific, and useful to a developer preparing for an
interview.

- Say what happens next in short sentences. "Email me a sign-in link", not
  "Get started".
- State the evidence level. Unknown stays "unknown"; an unavailable page says
  it is not open yet and offers a working next step.
- No hype, urgency, fake counts, testimonials, or outcome promises. No em or
  en dashes in product copy (Humanizer Embedded mode).
- Keep internal terms (ingestion, source commit) out of member
  copy unless a plain explanation sits next to them.
- Brand name `PrepKit` is never translated and renders `dir="ltr"`.
- German uses the formal "Sie" register, matching the existing catalog.

## Tokens

All PrepKit tokens live in `src/styles/globals.css` under the `--pk-*`
namespace and are exposed as the `pk` Tailwind palette
(`bg-pk-surface`, `text-pk-ink-muted`, `border-pk-line`, ...). Components never
hard-code a color.

| Token | Role |
| --- | --- |
| `canvas`, `surface`, `sunken`, `raised` | Page background, cards and bars, recessed areas, overlays |
| `ink`, `ink-muted` | Body text and secondary text (AA on every surface in both themes) |
| `line`, `line-strong` | Dividers; control borders (3:1 against surfaces) |
| `accent`, `accent-hover`, `accent-ink`, `accent-soft`, `accent-text` | One restrained teal accent: primary actions, selected states, accent text |
| `focus` | Focus outline (2px, offset 2px); aliases `accent` |
| `success`, `warning`, `danger`, `info` (+ `-soft`) | Status text and soft backgrounds |
| `glow` | Accent-family glow color for the landing hero, spotlight and closing band |
| `overlay` | Dialog and drawer scrim |

Radii: `rounded-pk-sm` (6px), `rounded-pk` (10px, buttons and inputs),
`rounded-pk-lg` (12px, cards), `rounded-pk-xl` (20px, dialogs and large
panels), `rounded-full` (pills). Elevation stays minimal: `shadow-pk-sm`
(`0 1px 2px`) for cards, `shadow-pk-md` (`0 4px 12px -2px`) for popovers,
menus, toasts, and dialogs. Borders carry structure. Dialog scrims use
`bg-pk-overlay/50`.

Type: Inter (`--font-ui`) with system fallbacks per script. Body 16px at
1.5, secondary 14px, page titles 24px/600, section titles 16 to 18px/600.
Motion: 150 to 200ms ease-out color and transform transitions, all disabled
under `prefers-reduced-motion`.

Dark mode flips the same token names under `.dark` (next-themes class
strategy, choice persisted by next-themes): a deep navy canvas
(`hsl(223 39% 8%)`), slightly lighter surfaces, muted navy hairlines, and a
brighter teal accent (`hsl(172 66% 52%)`) with dark accent ink. Every
ink/accent-text pair meets AA (body) and `line-strong` reaches 3:1 for
control edges on canvas, surface, and sunken.

### Landing utilities (2026-10 redesign)

Defined in `globals.css` `@layer components`, used only on the home page:

| Class | Use |
| --- | --- |
| `pk-display` | Display headings: weight 600, -0.035em tracking, 1.05 line height (relaxed for ar/zh/ja) |
| `pk-glow`, `pk-grid-bg` | Radial accent glow and a faded grid behind the hero and closing band |
| `pk-frame` | Product frames: hairline border, large soft shadow |
| `pk-spotlight` | Card glow that follows the pointer (fed by `SpotlightGroup`; none on touch) |
| `pk-reveal` | Fade-and-rise on scroll where `animation-timeline: view()` exists; visible by default |
| `pk-demo` | The hero sample loop; pauses on hover/focus and renders the finished frame under reduced motion |

Buttons add `outline` (hairline ghost, the landing secondary action) and
`xl` (48px) to the existing variants. Mono labels (`font-pk-mono`) fall back
to the locale sans stack in ar, zh and ja.

## Typography and script fallbacks

`.pk-root` sets `font-family: var(--pk-font-sans)` and a per-script line
height. Inter (loaded once by the root layout through `next/font`) covers
Latin; other scripts fall through to platform fonts, so nothing renders as
tofu. Arabic is the exception: `--font-ui` ends in Inter's
metric fallback (local Arial) and `system-ui`, which caught Arabic letters
before the platform Arabic fonts and drew them small. `/ar` therefore leads
with Noto Sans Arabic from `next/font` (`--font-arabic`, `arabic` subset
only, not preloaded, no fallback face), which a browser downloads only when
an Arabic-language element draws Arabic letters; Latin text in Arabic pages
still uses Inter.

| Locale | Stack after Inter | Line height |
| --- | --- | --- |
| en, es, fr, de | system-ui, Segoe UI, Roboto, Noto Sans | 1.6 |
| ru | Segoe UI, Roboto, Noto Sans (Cyrillic) | 1.6 |
| ar | Noto Sans Arabic webfont first, then Inter, Noto Naskh Arabic, Segoe UI, Tahoma, Geeza Pro | 1.8 |
| zh | PingFang SC, Hiragino Sans GB, Microsoft YaHei, Noto Sans SC | 1.75 |
| ja | Hiragino Sans, Yu Gothic UI, Meiryo, Noto Sans JP | 1.75 |

Code and keys use `--pk-font-mono`. `.pk-root` also sets
`overflow-wrap: anywhere` so long German and Russian words and long URLs wrap
instead of forcing horizontal scroll.

## Layout grid

- App pages: `max-w-pk-page` (55rem, about 880px) for forms, account, and
  task pages; `max-w-pk-data` (68.75rem, about 1100px) for lists and
  tables. The member shell caps `main` at `pk-data`.
- Public content width `max-w-pk-content` (72rem) with `px-4 sm:px-6` gutters. The
  landing uses `max-w-pk-wide` (76rem) on a 12-column grid with 80px/128px
  section rhythm.
  Readable text blocks cap at `max-w-pk-prose` (40rem).
- Mobile first. Breakpoints: `sm` 640, `md` 768, `lg` 1024.
- Search results: one column, two card columns from `md`, a 16rem filter rail
  plus results from `lg`.
- Member shell: bottom tab bar below `lg`; from `lg` a 72px icon rail
  (44px items, tooltips, active item on `accent-soft`, avatar initial at the
  bottom) that expands to 16rem with labels. The rail is the default; the
  `pk-sidebar-collapsed` cookie (`0`) remembers an expanded choice. The
  64px sticky header holds the wide search (an icon that opens the search
  dialog below `md`), the language menu, and the theme toggle.

## Primitives (`src/components/prepkit/`)

| Primitive | File | Notes |
| --- | --- | --- |
| Button | `button.tsx` | `primary`, `secondary`, `outline`, `ghost`, `danger`, `link`; every size keeps `min-h-11` (44px); hover, active, disabled, and `loading` (spinner plus `aria-busy`) states |
| Page header | `shell/page-header.tsx` | `ShellPageHeader`: 24px title, one-line subtitle, optional `actions` (status pill or primary action), `link` (secondary accent link, `pkTextLinkClass`), `eyebrow` (back link) |
| Status pill | `tag.tsx` (`pkStatusPillClass`) | Sunken, hairline border, full radius, small icon and text |
| Card and section header | `card.tsx` | `PkCard` / `pkCardClass` (surface, line border, 12px radius, 20 to 24px padding); `PkSectionHeader` (18px title, help line, action) |
| Callout | `callout.tsx` | `PkCallout` tones `neutral`, `accent`, `info`, `success`, `warning`, `danger`; title, body with underlined links, quote with accent bar, actions, `dismiss` slot |
| Form field | `field.tsx` | `pkControlClass` / `pkTextareaClass` (44px, 10px radius, `line-strong` border, accent border on focus, danger border on `aria-invalid`); `PkField` puts the label above and hint and error below |
| Stepper | `interview/practice-setup.tsx` | Accent progress bar, equal step tiles (circled number, check when done, accent tile when current), stacked below `sm` |
| Option cards | `interview/choice-group.tsx` | Native radios, one tab stop, arrow keys (RTL aware); selected card gets a 2px accent edge and a filled check badge |
| Theme toggle | `shell/theme-toggle.tsx` | `PkThemeToggle`: sun/moon icon button, `aria-pressed`, remembered by next-themes |
| Tag and badge | `tag.tsx` | Tones plus visible text; `PkTagWithIcon` repeats meaning with an icon |
| Search bar | `search-bar.tsx` | Plain GET form (works before hydration); `keep` preserves filters; distinct `label` when a page has two |
| Listing card | `listing-card.tsx` | Type, difficulty, price, sponsored label and disclosure, topics, compact attribution; optional `detailHref` adds an internal "more about this resource" link while the title keeps opening the original |
| Facet filter rail | `facet-filter-rail.tsx` | Link-based filters (`rel="nofollow"`), `aria-current`, counts with sr-only labels, remove and clear-all |
| Mobile filter sheet | `filter-sheet.tsx` | Client leaf; wraps the server rail, closes on navigation |
| Attribution footer | `attribution-footer.tsx` | License name (official form, linked), source repository link, author, version, last checked, changes, visit original |
| License notice | `notices.tsx` (`LicenseNotice`) | `standard`, `share-alike` (CC BY-SA section notice), `link-only` |
| AI-policy notice | `notices.tsx` (`AiPolicyNotice`) | Status, verification, source date, last checked, stale flag, recruiter reminder, source link |
| Progress checklist | `progress-checklist.tsx` | Native `<progress>`, icon plus text per state, optional `control` slot for a client toggle |
| State panel | `state-panel.tsx` | `empty`, `error`, `recovery`, `denied`, `notFound`, `unavailable`, `expired`, `offline` |
| Skeletons | `skeleton.tsx` | `Skeleton` (aria-hidden) and `LoadingRegion` (one polite status) |
| Hydration gate | `hydration.tsx` | `useHydrated()`; `ClientButton` for JS-only buttons (theme, sidebar, menu and sheet triggers, try-it submit) renders disabled with `aria-busy` until its tree hydrates, then behaves as a plain button; `busy` keeps it pending after hydration |
| Route progress | `route-progress.tsx` | Fixed `pk-accent` top bar mounted in the public and member shells; starts on a same-origin link click (capture phase) or GET submit, ends on a URL change, 20 s safety stop; still and full width under reduced motion; `PendingRegion` dims and marks a result list `aria-busy` meanwhile |
| Confirmation dialog | `confirm-dialog.tsx` | `alertdialog`; focus starts on Cancel; in-flight and inline failure states |

Every primitive is keyboard complete, keeps a visible focus outline, uses
logical properties (`ms-*`, `ps-*`, `start-*`, `text-start`), honors
`prefers-reduced-motion` (global rule on `.pk-root` and `[data-pk-portal]`),
and never uses color as the only signal.

## Shared foundations

Built once and adopted by later pages. Each has component tests with an RTL
case.

### Form validation (SF.5)

Pure rules live in `src/lib/prepkit/form-validation.ts`: `checkLength`
(trimmed `required` / `min` / `max`), `isHttpsUrl`, `isEmailAddress`,
`firstInvalidField`, `hasErrors`, `fieldIds(base, name)` (control, hint,
error, counter ids), `describedBy(...ids)`, and `counterStage`. The client
pieces live in `src/components/prepkit/form-validation.tsx`:

- `useFieldErrors(order, controlId)` holds per-field errors; `report(found)`
  stores them and, after they render, focuses the first invalid control in
  visual `order`. `clear(name)` removes one error as the member edits.
- `FieldError` always renders its 20px line (`min-h-5`), so an error never
  pushes the controls below it. Controls set `aria-invalid` and point
  `aria-describedby` at the hint and, only while it is set, the error.
- `ErrorSummary` sits above the fields: a `role="alert"` box with the form
  message and one link per invalid field (by label) that moves focus to the
  control. Send failures (offline, rate limited) use the same region
  without links. Empty, it stays as a visually hidden placeholder.
- `CharacterCounter` shows `count/max` (hidden from assistive technology)
  and speaks through a polite live region only when the count crosses a
  threshold: below the minimum, minimum reached, the last 10% before the
  maximum (at least 10 characters), and over the maximum. Copy:
  `prepkit.ui.form.counter*`.

- `RequiredMark` (P1-32) is the decorative `*` after a required field's
  label (`aria-hidden`); the control sets `aria-required` and the form
  explains the mark once, above the fields.

Submit-a-resource (`growth/submit-form.tsx`) is the reference adopter; the
member support form and the practice wizard follow the same pattern.

### Empty state (SF.7)

`EmptyState` (`src/components/prepkit/empty-state.tsx`) replaces bare
"nothing here" text on every list. Props: `icon` (`bookmark`, `roadmap`,
`chat`, `ticket`, `search`, `inbox`, `progress`, `chart`; decorative and
`aria-hidden`), `title`, `description`, `action`, `secondaryAction`,
`headingLevel` (2 to 4), and `compact` (no card frame, for use inside an
existing card such as a dashboard section). It is hook-free, so client
lists can render it, and it never announces itself. `StatePanel` keeps the
error, denied, not-found, expired, and offline states.

Adopted on the member Overview (continue, saved, progress, practice), Saved,
Progress, Practice history, member Support, the
search no-results and roadmap no-results states, and saved submissions on
the status page.

### Breadcrumb (SF.8)

`Breadcrumb` (`src/components/prepkit/breadcrumb.tsx`) is the only
breadcrumb trail. Props: `label` (landmark name, `prepkit.ui.breadcrumb.label`
or an existing page key), `items` (`{ name, url, lang? }`, locale-prefixed
paths, the last item is the current page), `jsonLd`, `className`. Each step
is a 44px target with 6px side padding; a decorative chevron separates
steps and rotates in RTL; the current page is `aria-current="page"` text,
not a link, clamped to two lines. Imported titles pass `lang: "en"` and get
`dir="auto"`. With `jsonLd` it also emits `breadcrumbJsonLd(items)`, so the
visible trail and the BreadcrumbList share one source; pages that already
emit their own breadcrumb JSON-LD keep it unchanged and leave `jsonLd` off.

Adopted on legal pages, listing and question detail pages
(`DetailBreadcrumbs`), programmatic directory pages, roadmap detail,
and Practice history (Overview > Practice > Practice history, P2-5).

### Focus ring (SF.1)

One rule in `globals.css` draws every focus ring inside `.pk-root` and
`[data-pk-portal]`: a 2px `hsl(var(--pk-focus))` outline, offset 2px (1px on
text controls), no box shadow. `--pk-focus` aliases `--pk-accent` in both
themes, so links, buttons, inputs, selects, summaries and `[tabindex]`
elements show the teal accent (5.90:1 light, 10.29:1 dark against the
canvas), never the browser's blue outline. The rule keeps low specificity:
components do not add `focus-visible:outline-none` with a box-shadow ring
(a test scans `src/components/prepkit` for that pair).

### Disabled buttons (SF.2)

`pkDisabledClass` (`button.tsx`) is the one disabled look, shared by
`PkButton` and `ClientButton`: `ink-muted` text on `sunken`, a hairline
`line` border, no shadow, full opacity and a not-allowed cursor. Contrast
is 6.87:1 (light) and 9.04:1 (dark). The previous `opacity: 0.6` dropped a
primary label to 2.71:1 in light mode (4.11:1 dark). Busy controls
(`aria-busy`: loading spinner, hydration gate) are in-flight, not refused:
they keep their colours at 60% opacity with a progress cursor.

`disabledReason` on either button renders visible helper text under the
control (`PkDisabledReason`) and links it through `aria-describedby`, only
while the control is disabled and not loading.

### Choices, disclosure and select (SF.4)

Global rules: every `.pk-root summary` loses the browser triangle; a summary
without the `list-none` class (those draw their own icon) gets a token
chevron at the inline start that points to the inline end (mirrored in RTL)
and turns down when open. Single-value selects drop the native arrow for a
two-gradient `ink-muted` chevron at the inline end, mirrored in RTL.

`choice.tsx` (server-safe) keeps the controls native and paints them:
`PkCheckbox` / `PkRadio({ label, hint, ...input })` render a 44px label row
with a 20px token box (`line-strong` border, accent fill and check or dot
when checked, `sunken` when disabled, danger border on `aria-invalid`); the
hint is the input's description, not part of its name. `PkSelect` and
`pkSelectClass` reuse the field control look. `PkDisclosure({ summary,
defaultOpen })` is a bordered native `<details>` using the global chevron.
Class exports: `pkCheckboxClass`, `pkRadioClass`, `pkSelectClass`.

### Tooltip and popover (SF.3)

`tooltip.tsx` is a small client leaf (Radix Tooltip closes on click and
ignores touch). `PkTooltip({ content, side, children })` wraps one
focusable element: it opens on mouse hover, keyboard focus and a tap
(touch toggles), and closes on mouse leave, blur, Escape and a press
elsewhere. Its text stays in the DOM, hidden while closed, as the
trigger's `aria-describedby`. `PkPopover({ trigger, triggerLabel, title,
side, children })` is for interactive help: a button with `aria-expanded`
and `aria-controls` opens a non-modal `dialog` named by `title`, with a
close button (`prepkit.ui.popover.close`). Escape and the close button
return focus to the trigger; a press outside or focus leaving closes it. It
does not open on hover. `side` is `top`, `bottom`, `start` or `end`, set
with logical insets so `start` and `end` follow the reading direction.

`PkTooltip` options (P2-10): `portal` renders the tip `fixed` in
`document.body` beside the trigger (positions from `portalPosition`, which
mirrors `start`/`end` by the trigger's computed direction) so a clipped or
scrolling container cannot cut it off; it closes on scroll. `label` marks
the tip as the visible form of the trigger's own `aria-label` (not a
second description, `aria-hidden`, rendered only while open). `disabled`
turns it off without changing the tree. The collapsed member
sidebar (`SidebarTip`) uses all three with `side="end"` and adds
`aria-label` to each icon-only link while collapsed.

### Toast placement (SF.6)

`ToastProvider` (`components/ui/toast.tsx`) renders its live region with
`.pk-toast-region` from `globals.css`, the only toast placement: fixed to
the inline-end bottom corner (bottom right in LTR, bottom left in Arabic),
so the inline-start sidebar is never covered. Shell bars publish their size
as variables: below `lg`, `[data-pk-bottom-bar]` (member tab bar) sets
`--pk-sticky-bottom` and toasts sit above it; from `lg`,
`[data-pk-sidebar]` sets `--pk-sidebar-width` (16rem open, 72px rail),
which caps the toast width. `--pk-toast-gap` (1rem) is the edge offset.
The sticky header is at the top and out of the way.

### Inline save status (SF.11)

`PkStatusSlot({ state, errorMessage, savedMessage })` (`status-slot.tsx`,
server-safe) shows `idle`, `saving` ("Saving…" with a spinner), `saved`
(check) or `error` ("Couldn't save") next to an autosaving control. All
labels share one grid cell, the unused ones invisible, so the slot is
always as wide as its longest label and one 24px line tall: nothing around
it moves when the text changes. Saving and saved go to a polite
`role="status"`; an error goes to `role="alert"`. Both regions are in the
server HTML. Copy: `prepkit.ui.status.*`.

### Notice area (SF.12)

`PkNoticeArea({ notices, storage, visibleCount })` (`notice-area.tsx`,
client leaf) merges page notices (`{ id, tone, title, body, actions,
dismissible }`) into one region labelled "Notices". The first
`visibleCount` (default 1) show as `PkCallout`s; the rest wait in a
collapsed list behind one toggle ("Show 2 more notices", `aria-expanded`,
`aria-controls`). A dismissible notice has a close button named after its
title; dismissal is remembered under `prepkit.notice.dismissed.<id>` in
`localStorage` (or `sessionStorage`, or nowhere with `storage="none"`),
inside try/catch, and stores nothing but the id. Focus stays in the region.
The server renders every notice visible and a remembered dismissal hides
it after hydration, so no notice starts hidden. Required notices (licence,
AI policy) pass `dismissible: false`. Copy: `prepkit.ui.notices.*`.

## Notice vocabulary

| Notice | Catalog keys | Rule |
| --- | --- | --- |
| Attribution | `prepkit.attribution.*` | Always public, never behind a sign-in |
| License, standard | `prepkit.ui.licenseNotice.standard` | Official license name, linked |
| License, share-alike | `prepkit.attribution.shareAlikeNotice`, `prepkit.ui.licenseNotice.shareAlikeTitle` | Separate public section |
| License, link-only | `prepkit.attribution.linkOnlyNotice` | Title and URL only |
| Original listing | `prepkit.ui.listing.originalDescription` | Listings with no licensed source |
| AI policy | `prepkit.companies.allowsAI.*`, `prepkit.companies.verificationStatus.*`, `prepkit.ui.aiPolicy.*`, `prepkit.companies.policy.confirmWithRecruiter`, `prepkit.companies.policy.stale` | Dated, sourced, recruiter reminder on every surface |
| Sponsored | `prepkit.ui.listing.sponsored`, `prepkit.ui.listing.disclosure` | `rel="sponsored"` on the outbound link |

## Shells and routes

| Shell | Routes | Guard |
| --- | --- | --- |
| Public | `/[locale]/search`, `/sign-in`, `/sign-in/sent`, `/sign-in/verify`, `/sign-in/complete` (route handler), `/sign-out`, `/session-expired` | None; account pages read the session to pick the right state |
| Member | `/[locale]/member`, `/member/{saved,progress,interviews,settings,privacy,support}` | Edge 307 to sign-in without a session cookie; layout validates the session on every request; cookie without a valid session goes to `/session-expired` |

`/search` is the shell's search destination so the header search and category
links never dead-end. Every member section has a working journey; see
[Member area](#member-area). Every role
sees the same navigation.

## Account access (email magic link)

1. **Request** (`/sign-in?next=`). Email only. Client-side shape check with an
   inline, `aria-describedby` error. The submit stays disabled until hydration
   and the form posts, so an address can never land in a URL.
2. **Sent** (`/sign-in/sent`). Shown for every request, so it never reveals
   whether an account exists. The address comes from this tab's
   sessionStorage. Resend waits 60 seconds; the server limiter stays
   authoritative.
3. **Rate limited.** A 429 from the PrepKit limiter or better-auth's own
   magic-link limiter shows the wait (from `Retry-After`, default 60 seconds),
   announced once, with a visual countdown.
4. **Verify** (`/sign-in/verify?token=`). The emailed link points here, not at
   the consuming endpoint, so mail scanners that only fetch links cannot burn
   the token. The page reads token state without consuming it or revealing the
   email, and sets `referrer: no-referrer`. Signed out, it continues by itself
   once the tab is visible, with "Continue" as the fallback. Already signed
   in, it waits for "Continue", which replaces the session. States: consume,
   expired, invalid, already used (signed in here, or opened before in this
   browser), and unavailable (database error, retry).
5. **Complete** (`/sign-in/complete`). A route handler resolves the role and
   answers with a 307 to the requested page when the role may open it,
   otherwise to the member home, without naming the denied path. The redirect
   uses the canonical site origin, never `request.url`.
6. **Sign out** (`/sign-out`). Explicit confirmation; clears every
   `prepkit.` sessionStorage key (including a practice key) and keeps drafts.
7. **Session expired** (`/session-expired?next=`). Lists work kept on this
   device and signs back in to the same page. Private pages also watch the
   session on focus and every five minutes.

Only the PrepKit flow is rewritten: `prepkitMagicLinkEmailUrl` changes an
emailed link only when its callback is `/[locale]/sign-in/complete`.

### Safe-return rules

- `safeReturnPath` accepts only a same-origin, locale-prefixed page path with
  its query, at most 512 characters. It rejects absolute and
  protocol-relative URLs, backslashes, control characters, `/api`, `/_next`,
  and the account-access paths themselves (no loops).
- Inside better-auth callbacks the path travels as a base64url `r` token,
  because better-auth decodes `callbackURL` a second time and trusts only a
  single `?` in relative callbacks.
- Without a safe path the member lands on `/member`.
- The middleware forwards the current path as `x-prepkit-path` (always
  overwritten) so layouts can build the return path.

### Anonymous state

`src/lib/prepkit/anonymous-state.ts` keeps key-free drafts
(`searchFilters`, `favoritesDraft`, `interviewDraft`) in localStorage for seven
days, because the magic link usually opens a new tab. It refuses values that
look like provider credentials. A provider key lives in page memory by
default; the only storage it may use is the member's opt-in
`prepkit.byok.tab` entry and the pending OAuth `prepkit.byok.pkce` record in
sessionStorage (see "Practice interviewer"), both under the
`prepkit.` prefix that sign-out clears. `clearInterviewTabKey` removes just
those two when the session ends in another tab.

## Detail pages

Files live in `src/components/prepkit/detail/`. Listing and question detail
routes use the section template below. Company and role programmatic pages
reuse `DirectoryPage` with `withMemberActions`, which adds the action bar,
key facts, question detail links, and the interactive roadmap checklist.

| Order | Section | Listing | Question | Company / roadmap |
| --- | --- | --- | --- | --- |
| 1 | Breadcrumbs | Browse, type, title | Browse, topic search, title | Browse, page title |
| 2 | Header and summary answer (`data-directory-answer`) | Type, party, price; link-only wording when needed; "Open the original" | Difficulty, pattern, topic; reference note; "Practice on the original site" | Editorial answer |
| 3 | Member actions | Save, upvote, report | Save, report | Save, report |
| 4 | Content | Description, or share-alike section, or link-only notice | None (no problem statement) | AI-policy notice, rounds, roadmap checklist |
| 5 | Key facts (`<dl>`) | Type, difficulty, price, topics, roles, languages, publisher, website, license | Topic, pattern, difficulty, lists, website, license | Policy status, last checked, rounds, questions; steps, origin, license |
| 6 | Steps | Three usage steps | Read, attempt, review | Process rounds / roadmap steps |
| 7 | Parents and related | Directory pages, categories, type; related listings | Directory pages, topic; related questions | Related pages |
| 8 | FAQ (matches `FAQPage` JSON-LD) | Price, publisher | Where to practice, pattern | Editorial FAQ |
| 9 | Source and license | Attribution footer | Attribution footer | Attribution per item |

**Attribution rendering.** The footer always shows the official license name
(linked), the source repository link, the author, the source commit, and the
last-synced date. It is server-rendered and never behind a sign-in. CC BY-SA
content sits inside a section labeled "Share-alike section" with the
share-alike notice. Link-only entries show only an outbound title/URL card and
the link-only notice.

**Member action leaves.** `MemberActionsBoundary` (server) supplies
`prepkit.detail` messages and one tRPC query client around the page; the page
itself stays a Server Component. Client leaves:

| Leaf | Behavior |
| --- | --- |
| `FavoriteToggle` | `aria-pressed` button, visible Save/Saved plus the item title for screen readers. Guests save on the device; members save optimistically and roll back on error |
| `UpvoteButton` | Public count. A guest press explains sign-in and links to it with a return path. Members vote optimistically |
| `ReportEntry` | In-page disclosure form: reason radios, details textarea with hint and inline error, item named in the form. Guests keep the draft and sign in at the moment of sending; the form reopens on return |
| `GuestSyncOffer` | One offer after sign-in to add device-saved work; "Not now" hides it for the tab |
| `RoadmapProgressProvider`, `MarkDoneButton`, `ProgressSummary` | A step is marked with a labelled "Mark as done" / "Mark as not done" button (44px target) inside the step card; the summary shows "X of N steps" with a labelled `<progress>`, the save-location note and recovery messages. See "Guided roadmap timeline" below |

Every action has loading (`aria-busy`, disabled while pending), success, error
with a safe next step (retry, sign in again, wait), offline, rate-limited,
gone, and conflict states. Messages use one polite `role="status"` line.

## Guided roadmap timeline

Every `/roadmaps/<slug>` page (role `DirectoryPage` and `RoadmapFallback`)
renders the same layout. Server parts: `roadmap-guided.tsx` (hero, About,
FAQ, related, source section, legal row) and `detail/roadmap-checklist.tsx`
(grid, path, groups, step bodies). Client leaves: `detail/roadmap-progress.tsx`
and the lazy `detail/roadmap-step-sheet.tsx`. Pure rules live in
`src/lib/prepkit/roadmap-timeline.ts`.

**Layout.** At `lg` (1024px) and wider: a two-column grid, main column
`minmax(35rem,1fr)`, sidebar `17.5rem`, 48px column gap. The hero sits in the
first row of the main column; the sidebar (`aside`, `data-roadmap-sidebar`)
spans both rows, is sticky at `top-20` and is capped at the viewport height,
with its step list scrolling inside it. Below `lg` the page is one column:
hero, progress card, then a sticky progress bar under the global header and
the path. Sections are 56px apart.

**Hero** (`data-roadmap-hero`). Breadcrumb, one H1 (`displayTitle` or the
full title), an 18px summary (`max-w-[44rem]`), computed chips (steps; total
hours only when every step has a reviewed estimate; "Free, openly licensed
sources" only when every visible resource is free and openly licensed; review
date via `Intl`), the
primary action and Save. Chips are fully rounded, `border-pk-line`, 13–14px.

| Primary action (`data-hero-action`) | When |
| --- | --- |
| `start`: "Start: <first step>" | No step done (also the server state) |
| `continue`: "Continue: <step>" | Some done; names the first step not done |
| `review`: "Review the path" | Every step done |

The action scrolls to the step, opens it and focuses its header.

**Step row** (`TimelineStep`, `li[data-timeline-step][data-status]`). A
40px circle (32px below `sm`) joined to the next row by a 2px connector
(`bg-pk-accent` once done, `bg-pk-line` otherwise; logical `start-*`, so it
mirrors in RTL). The card is `rounded-pk-lg`, 1px `border-pk-line`
(`border-pk-accent` when current), `bg-pk-surface`. Its header is a real
`button` (min 60px, `aria-expanded`, `aria-controls`, id
`roadmap-node-<uuid>`) inside the step heading, with the title, "about N hours
· N resources" and the status pill.

| Status | Circle | Pill (`data-step-status`) |
| --- | --- | --- |
| `todo` | Number, `border-pk-line-strong`, muted text | Outline, circle icon, "To do" |
| `current` | Number, `border-pk-accent`, accent text | `bg-pk-accent text-pk-accent-ink`, dot icon, "Current" |
| `done` | Check icon on `bg-pk-accent` | `bg-pk-accent-soft text-pk-accent-text`, check icon, "Done" |

Status is never colour alone: each state has its own text and icon shape.
The body (`#step-body-<uuid>`, `data-step-body`) holds "You can:" plus the
learning outcome, the description unless it repeats the outcome, resource
rows (full-width links, min 48px, with a "Details" disclosure), "Check
yourself", the step practice link and the mark button. Bodies are
server-rendered; a closed body is `hidden` in the HTML and
`hidden="until-found"` after hydration (find-in-page opens it), and a
`<noscript>` rule shows every body without scripts. Padding sits on an inner
div because a closed `until-found` element keeps its box.

**Open state.** One card at a time; Expand all suspends that rule until
Collapse all. With no progress known, step 1 is open (server and guest first
visit). When progress arrives, the current step opens, except that step 1
stays open when its body is already in the viewport (no layout shift).
Marking a step done closes it, opens the next step that is not done and moves
focus to that header. Deep links `#step-<n>-<slug>`, `#step-<n>` (a stale slug still
resolves by number) and the older `#roadmap-node-<uuid>` open and scroll to
the step. Groups (a node with children) are
unnumbered headings with "N steps"; numbering is continuous in page order.

**"Before you start"** (`data-before-you-start`): the roadmap root, dashed
`border-pk-line`, `bg-pk-sunken`, no number and no mark button. It is not
counted as a step.

**Sidebar progress card** (`data-progress-card`): "Your progress", a large
"X of N steps" (`data-progress-count`), an 8px bar (`bg-pk-line` track,
`bg-pk-accent` fill, 150ms width transition under `motion-safe`) with an
sr-only `<progress>` named "X of N steps done", the save-location note
and recovery notices below the bar.

**"On this page"** (`nav[data-step-nav]`, `StepNav`): one button per step
(`data-step-link`, min 44px) with a status icon, "n. title", a visually
hidden status word, grouped by top-level section. Scroll-spy marks the step
under the sticky header with `aria-current="location"` (root margin
`-140px 0px -50% 0px`).

**Mobile progress bar** (`data-mobile-progress`, below `lg`): sticky under the
global header, "X of N steps", the bar, and a "Steps" button
(`data-steps-button`, min 44px).

**Step sheet** (`RoadmapStepSheet`, `data-step-sheet`): the shared Radix
`Sheet` from the bottom, titled "Steps in this roadmap" with "X of N steps"
as its description. Loaded with `next/dynamic` on first open and kept
mounted after it, so focus is trapped while open, Escape closes it, and focus
returns to the Steps button, or moves to the chosen step's header when a step
is picked.

**Announcements.** One polite live region (`data-progress-announcer`) says
"<step> marked as done. X of N steps done." (or "not done"). Errors
use the existing notice vocabulary; a refused tick leaves
the step, the count and the sidebar unchanged.

**Motion.** Expand, collapse, check and bar transitions are 150ms or less and
use `motion-safe` / `motion-reduce:transition-none`; scrolling is instant
under `prefers-reduced-motion`.

**After the path.** "About this roadmap" (merged editorial sections, see
`docs/prepkit-domain.md`), "More reading for this role" cards (2 columns from
`md`, why-listed text inside the card, summaries clamped with Show more /
Show less), "Common questions" (accordion, first open, answers in the HTML),
related roadmaps (cards in a labelled `nav`, 2 columns from `sm`), the licenses accordion, and a
quiet last row with "Copyright and correction requests", "Report a problem
or suggest an edit" and, on derived or CC BY-SA pages, "Source and license"
(`#source-and-license`). The share-alike notice sits in its own section,
outside every collapsed region, once per page.

## RSC and client boundaries

Layouts, pages, headers, footers, cards, rails, notices, and state panels are
Server Components. Client leaves are limited to: filter sheet, mobile menu,
locale menu, sign-in link, nav link, session watcher, confirm dialog, the
account forms (sign-in, sent, verify leaves, sign-out, local-work summary,
remember-search), the detail leaves listed above, and error
boundaries. `pnpm guard:client-boundary`
(`scripts/guard-client-boundary.mjs`, part of `pnpm build`) fails when any
`"use client"` module graph reaches `src/server/**`,
`src/lib/trpc/server-caller.ts`, `server-only`, or `next/headers`.

## Route metadata policy

`prepkitMetadata` (`src/lib/prepkit/metadata.ts`) builds every PrepKit title as
`<page> · PrepKit`, a description, and a relative canonical resolved against
`metadataBase` (`siteConfig.url`, from `NEXT_PUBLIC_APP_URL`).

| Visibility | Used by | Robots | Alternates |
| --- | --- | --- | --- |
| `public` | Indexable pages | index, follow | canonical and all eight hreflang plus `x-default` |
| `utility` | `/search`, `/sign-in`, `/sign-in/sent` | noindex, follow | canonical and hreflang |
| `private` | Member, verify, sign-out, session-expired | noindex, nofollow | canonical only |

An unknown member section gets `concealedMetadata`: a generic "page not found"
title that names nothing about the hidden page.

Known limitation: the root `[locale]/loading.tsx` makes every locale
route stream, so layout redirects and `notFound()` arrive with a 200 status and
a client redirect or `noindex`. The edge pre-check and the completion route
handler return real 307s for the common cases.

## Accessibility, RTL, and motion requirements

- One `<h1>` per page, skip link first in tab order, `main#main-content`.
- 44px minimum touch targets; the mobile tab bar sits at the bottom edge with
  safe-area padding.
- Drawers and dialogs trap focus, close on Escape, and return focus to the
  trigger (Radix Dialog).
- Directional icons flip with `rtl:rotate-180`; drawers open from the logical
  start edge. Source-language descriptions keep `lang="en" dir="auto"`.
- Reduced motion removes animation and transitions inside `.pk-root` and
  portals.
- Error boundaries never render the raw error message; they report only the
  shell name and digest (`src/lib/prepkit/shell-telemetry.ts`).

### Accessibility checklist

Every PrepKit surface (public and member) is held to WCAG 2.1 AA plus
the project's 44 px target rule. Before a UI change merges, confirm:

1. **Landmarks and headings.** One `<h1>`, `main#main-content`, the skip link
   is the first tab stop on every shell, headings do not skip levels.
2. **Keyboard.** Every control is reachable in reading order, has the
   `--pk-focus` outline, and no region traps focus. Dialogs and drawers move
   focus in, close on Escape and restore focus to the trigger.
3. **Targets.** Controls are at least 44 by 44 CSS px. Use, in order of
   preference: real sizing (`min-h-11 min-w-11` on `inline-flex` links and
   buttons; `min-h-11` does nothing on an inline `<a>`); a 44 px associated
   label for a native checkbox (`-my-3 block py-3` keeps the row height while
   the label box reaches 44 px); or `.pk-hit` (`src/styles/globals.css`), a
   transparent centered `::after`, for compact table-cell links whose visible
   box must stay small. Never let an expanded area cover another control.
   Inline links inside running prose are exempt, as in WCAG 2.5.8.
4. **Color.** Text 4.5:1, large text and meaningful non-text 3:1, in both
   themes. State is never color-only: pair it with text or an icon label.
5. **Forms.** Every field has a programmatic label; errors use
   `aria-invalid` plus `aria-describedby` and a `role=alert` or polite status.
6. **Names.** Icon-only buttons carry a translated `aria-label`.
7. **Motion.** Nothing animates beyond the reduced-motion-aware spinner.
8. **Reflow.** No horizontal page scroll at 320 CSS px (400% of 1280, or 200%
   of 640). Tables and code blocks scroll inside their own container
   (`ResponsiveTable`, `overflow-x-auto`), never the page. Long German and
   Russian labels wrap; Arabic mirrors through logical properties.

### Live regions

- Status text (`role=status`, polite) names the current step: loading,
  creating, thinking (request sent, no text yet), responding, saving,
  preparing feedback, ready and finished.
- Errors use `role=alert` once and offer the next safe action.
- Streamed interviewer text is never written token by token into a live
  region. `createBatchedAnnouncer` (`src/lib/prepkit/live-announcer.ts`)
  releases a batch when the pending text ends a sentence or line (Latin, CJK
  and Arabic punctuation) and has at least 24 characters, when it passes 280
  characters, or 1.5 seconds after the first pending character. The rest is
  released when the stream ends or fails. The region is `aria-atomic` and is
  cleared once the turn is saved, so browse-mode readers meet the reply once.
- The composer is a labeled `<textarea>` with `aria-keyshortcuts`. Enter adds
  a line; Ctrl+Enter or Command+Enter sends, except during IME composition.
  These chords do not collide with screen-reader modifier keys (Insert, Caps
  Lock, Control+Option) or browser shortcuts.
- The practice report starts with a captioned summary table (column headers
  for criterion and result, a row header per criterion), followed by one
  section per criterion whose heading repeats the result for heading
  navigation, then its evidence and tips.

## Screenshot and fixture workflow

Browser evidence uses a disposable database and synthetic fixtures only:

1. `make test-infra`, then create a scratch database (for example
   `prepkit29_ui`), `pnpm db:migrate`, and `pnpm db:seed:prepkit`.
2. Load synthetic users and a handful of approved listings with the listing
   writer, with `example.invalid` URLs and emails.
3. `pnpm build`, then start `scripts/start-playwright-server.mjs <port>` with
   the placeholder environment from `playwright.config.ts`.
4. Drive sign-in by reading the fresh token from `verifications.identifier`
   in the disposable database (email delivery is not needed). Give each
   browser context its own `x-real-ip` and `x-forwarded-for` so the PrepKit
   and better-auth limiters do not share buckets.
5. Capture narrow mobile (Pixel 7, iPhone 15) and desktop, English LTR and
   Arabic RTL, light and dark, with axe (WCAG 2.1 AA) on each state.

The `@prepkit-shells` suites follow this workflow.

## Practice interviewer

`/[locale]/member/interviews` uses the member shell and private metadata. The
route renders its heading and practice-only positioning on the server, reads
approved company choices there, and supplies a scoped translation/query
boundary. The interactive practice leaf loads dynamically. Company and
roadmap action links prefill `company` or `role`; the account flow preserves
that return path. A session URL contains only an owned session identifier.

The password input is outside every form, has no submission name, disables
autocomplete hints and stays inside `interview-browser.ts`. Its ref holds the
key only while that leaf is mounted. By default, refresh, navigation,
sign-out and page exit require re-entry. Clear removes it immediately when no
request is running (and also removes a key kept for the tab); Stop cancels an
active request first. The parent receives callable turn/report operations and
a redactor, never the key. No key enters React server props, tRPC, a cookie,
localStorage, a URL or a log. Browsers and extensions may ignore
password-manager hints; neither memory nor sessionStorage can protect against
a compromised browser or injected script. Provider requests leave the
browser directly over TLS, and the member pays the provider under its own
retention terms. Never describe this as a key that never leaves the browser.

Two signed-in member options sit beside the key field:

- **Keep my key for this tab** (`prepkit.practice.key.keep.*`, off by
  default). When ticked, `tabVaultWrite` also stores `{ owner, key }` in this
  tab's sessionStorage under `prepkit.byok.tab`, so a refresh or
  back/forward-cache restore keeps the key and shows `keep.restored`. An owner
  mismatch or an invalid key discards the record. It ends with the tab and is
  removed by Clear key, unticking, sign-out (`clearSessionScopedState`) and a
  session that ends in another tab (`session-watcher.tsx` →
  `clearInterviewTabKey`). The hint states that browser session restore can
  bring it back and that any script on the page could read it.
- **Connect with OpenRouter** (`prepkit.practice.key.oauth.*`). OAuth PKCE
  with S256: the verifier, state, owner, keep choice and timestamp wait in
  `prepkit.byok.pkce`; OpenRouter returns `?code=&state=` to the practice
  page, which strips both from the address bar, reads and removes the
  pending record once, and exchanges the code directly with
  `https://openrouter.ai/api/v1/auth/keys`. The PrepKit server sees the
  one-time code in that page request (and its access logs can too), never
  the verifier or the key. The key belongs to the member's OpenRouter
  account.

`scripts/guard-interview-secrets.mjs` allows a storage call in
`interview-browser.ts` only when it is a direct
`window.sessionStorage.getItem/setItem/removeItem` with the literal key
`prepkit.byok.tab` or `prepkit.byok.pkce`, directly inside a function
declaration whose name starts with `tabVault`. Everything else, including
`localStorage`, still fails the guard.

| Provider | UI behavior |
| --- | --- |
| OpenRouter | Enabled; models come from the server's bounded public allow-list. Browser requests use the fixed chat-completions URL. |
| OpenAI, Anthropic, Google | Visible but disabled under the transport contract. |
| Ollama | Visible but disabled. There is no arbitrary or local base-URL input. |

The browser document CSP admits the exact OpenRouter chat-completions path
and the OAuth key-exchange path (`/api/v1/auth/keys`),
including documents from which the member navigates into practice. The
transport still refuses redirects and omits cookies/referrers. No server
proxy is a fallback. Actual provider CORS and model compatibility remain
external verification, not a claim established by recorded fixtures.

Setup includes the four practice modes, three interviewer styles, a separate
interview language, and optional company/role context. Selected company policy
shows the evidence source and date. Stale or unverified policies show unknown;
the recruiter reminder always accompanies selected company evidence.

The flow is setup, creating, ready, streaming, saving, then ready again or
preparing feedback and completed. `useChat` consumes a custom in-browser
transport: reserve the member answer on the server, invoke the existing
browser helper, and acknowledge the same request ID and response on the
server. Failed provider calls release their reservation. Retry saving reuses
the saved response and does not call the provider again. Retry response applies
to an unaccepted response; saved turns remain immutable. Reload reads the
server transcript and pending draft. Provider error messages never include
raw exceptions and guide the member to check credentials, provider balance,
rate limits and model availability.

Key-free drafts and pending acknowledgements live in owner-scoped
`sessionStorage`. They survive refresh and same-tab sign-in/navigation. The
key does not, unless the member opted to keep it for the tab. Closing the tab discards an unsent draft; accepted transcript
turns and reports stay in the account. Blocked storage gets a visible warning.
The server remains the authority for ownership and session status.
A rate-limited message keeps the draft and says when to try again.

The transcript uses plain text, a `role=log` region, natural reading order
and bidi isolation. No provider HTML executes. The log itself is
`aria-live=off` and `aria-busy` while a reply streams; a separate polite
region reads the reply in batches (see "Live regions" below). The timer has
`aria-live=off` so it does not interrupt the streamed question. Controls use
native labels, minimum 44px targets, wrapping action rows and logical margins.
Enter inserts a line; Ctrl+Enter or Command+Enter sends unless an IME
composition is active. No typing animation or smooth-scroll motion is added.

The feedback view uses the server-accepted rubric: each criterion has a score
from 1 to 4 with member evidence and improvement tips, or an explicit not-assessed
state. Feedback is unverified practice advice, never a hiring prediction.
Markdown export downloads the saved transcript through a temporary Blob URL;
related-resource links return to the public directory.

## Member area

All member routes are Server Components under the member shell, use
`prepkitMetadata({ visibility: "private" })` (`noindex, nofollow`, canonical
only), and read data through the tRPC server caller. Client leaves are small
and receive their labels as props; they call the server through the plain
tRPC client in `src/lib/prepkit/member-client.ts`.

| Route | Content | Server contract |
| --- | --- | --- |
| `/[locale]/member` | Newest saved items, roadmap progress, recent practice with rubric scores, shortcuts to search, practice, settings | `members.access`, `account.overview` |
| `/member/saved` | Every saved item, newest first, filter by kind, 24 per page (`?type=&page=`) | `account.saved` |
| `/member/progress` | Every roadmap with progress, step counts | `account.progress` |
| `/member/interviews` | Practice tool | `interview.*` |
| `/member/settings` | Email (read only), name, language preference, newsletter opt-in, submission-review emails, theme | `account.profile`, `updateProfile`, `updatePreferences` |
| `/member/privacy` | JSON export, retention in plain words, account deletion | `account.exportData`, `account.deleteAccount` |
| `/member/support` | Support contact or "not listed yet" | `PREPKIT_SUPPORT_EMAIL` |

**States.** Each section has first-use or empty, loading (shell
`loading.tsx`), populated, and read-failure states. A failed read shows an
error panel with a reload link and never an empty list, so the page does not
claim data is gone. Items unpublished after they were saved show "no longer
listed" instead of a dead link. Form leaves show in-flight, saved, offline,
validation (server-translated), and rate-limit messages in a polite status or
an alert.

**Settings.** Email is the magic-link address and is shown, not edited. Name
is optional (80 characters). The language preference is stored and saving a
new one reopens settings in that language. Newsletter consent is off by
default, stored with its consent time, and cleared on withdrawal. Submission
review emails default on; turning them off stops the submission decision email
to that member. A role is never editable here.

**Privacy.** "Download my data" returns a JSON file (`prepkit-account-export`
version 1) with account, preferences, favorites,
progress, practice transcripts and reports, upvotes, reports, and submissions.
It never contains a provider key. Deletion requires typing the account email
in a dialog whose initial focus is Cancel. After deletion the browser clears
`prepkit*` local and session storage and goes to search.

**Accessibility.** Tables have captions and row headers; the saved filter is a
`nav` with `aria-current`; progress bars are decorative next to text counts;
ingested titles keep `lang="en"` with `dir="auto"`; email is `dir="ltr"`.
Every action is at least 44 by 44 pixels and uses logical properties.

## Performance budgets, caching and bundles

**Budgets.** `lighthouserc.json` (desktop) and `lighthouserc.mobile.cjs`
(mobile) enforce, at error severity on every representative URL:
performance at least 0.9, accessibility at least 0.95, SEO 1, best practices
at least 0.9, FCP at most 1.8 s, LCP at most 2.5 s, CLS at most 0.1, TBT at
most 200 ms and time to interactive at most 3.5 s. The 2.5 s LCP and 0.1 CLS
values are Google's "good" Core Web Vitals thresholds, which search ranking
reads; 200 ms TBT is the lab proxy for a good INP. Programmatic pages target a
1.8 s LCP (equal to the FCP budget): their largest element is server-rendered
text, so LCP should land with first paint. Budgets are never loosened to pass.

**Representative URLs.** One list serves both form factors: `/en`, `/en/browse`,
one page of each programmatic family (`best`, `roadmaps`, `topics`,
`companies`, `languages`), four listing details and `/en/legal/privacy`.
Every URL is an indexable sitemap member created by the fixture records
that [TESTING.md](../TESTING.md) describes.

**Rendering.** Public pages are Server Components with all SEO copy in the
first HTML response. The per-request CSP nonce (`src/lib/security/csp.ts`)
makes every page render per request, so HTML is not prerendered; programmatic
and detail pages keep their `revalidate = 60` segment setting and read
through cross-request caches instead:

| Read | Cache | Invalidation |
| --- | --- | --- |
| Programmatic family pages (best, role, topic, company, language) | `unstable_cache`, 60 s, tag `DIRECTORY_CACHE_TAG`, keyed by a publication fingerprint | `invalidateDirectoryPages()` or any status/version change |
| Listing detail, search and related listings | Redis, 60 s, keyed by `prepkit_listing_revision` | revision bump on moderation |
| Landing listings and policies | `unstable_cache` | TTL |
| tRPC `registries.*` GET | `public, s-maxage=3600, stale-while-revalidate=86400` | TTL |
| tRPC public directory GETs (`listings.search/detail/related/byCategory/byType`, `companyQuestions.companyBySlug/companies/questionBySlug/questionsByTopic/questionsByPattern`, `roadmaps.bySlug/index`) | `public, s-maxage=60, stale-while-revalidate=300`, only when every call in the batch is cacheable and none failed | TTL (matches the server cache) |
| `/_next/static/*` | `public, max-age=31536000, immutable` | content hash |

Member, interview and every mutation stay `no-store`.
Nothing session-dependent may join `PUBLIC_DIRECTORY_READS`.

**Bundles.** Run `pnpm analyze` (writes `.next/analyze/`) after adding a client
dependency. Rules: heavy interactive leaves load with `next/dynamic` (the
practice interviewer, instant-search results); public programmatic pages ship
no chat, AI SDK, chart or editor code; `pnpm guard:client-boundary` keeps `src/server/**`,
`server-only` and `next/headers` out of every client graph; public pages make
no third-party request; images use `next/image` with explicit
dimensions and fonts use `next/font` with `display: swap`.

## Shell rules and component classes

### Breadcrumbs in the member shell

A top-level sidebar section (Overview, Saved, Progress, Practice,
Settings, Privacy, Support) has no breadcrumbs. A page
below a section shows one trail, built by `SectionBreadcrumb`
(`src/components/prepkit/shell/section-breadcrumb.tsx`). It starts at that
section's sidebar label, may pass through an intermediate list (Jobs,
Drills), and ends at the current page (`aria-current="page"`, not a link).
`SHELL_BREADCRUMB_RULES` in `src/lib/prepkit/shell.ts` classifies every member
page file as `section`, `exempt` (a redirect or the not-found
view) or a parent section. `src/lib/prepkit/shell-breadcrumbs.test.ts` fails
when a page file is added without a classification or breaks the rule.

The member sidebar's Roadmaps item opens the public roadmap directory. It sits
in its own group headed "Public directory", carries an arrow icon (mirrored in
RTL) and is not repeated as a member-only directory.

### Design-system component classes

Repeated utility strings live in `@layer components` in
`src/styles/globals.css`, so the server HTML and the RSC payload carry one
short class name instead of a long Tailwind string per element.

| Class | Used by |
| --- | --- |
| `pk-btn`, `pk-btn-<variant>`, `pk-btn-<size>`, `pk-disabled` | `PkButton`, `pkButtonVariants` |
| `pk-choice`, `pk-checkbox`, `pk-choice-row`, `pk-choice-check` | `choice.tsx` |
| `pk-tag`, `pk-tag-<tone>` | `PkTag` |
| `pk-card`, `pk-card-title`, `pk-card-credit`, `pk-card-link` | `ListingCard` |
| `pk-icon`, `pk-icon-external`, `pk-icon-globe` | CSS mask icons in cards |
| `pk-footer-link`, `pk-bar-link`, `pk-nav-link`, `pk-drawer-*` | public header and footers |
| `pk-filter-panel` | search filter rail and its mobile sheet |
| `pk-link-only` | the "Linked only" license status (P2-7) |

Change a component's look in its class, not by appending utilities at each
call site. A one-off override still goes through `cn()` after the class.
