import { readFileSync } from "node:fs";
import path from "node:path";
import * as directorySource22 from "../../app/[locale]/(marketing)/loading";
import * as directorySource0 from "../../app/[locale]/(prepkit)/(directory)/best/[slug]/og/route";
import * as directorySource1 from "../../app/[locale]/(prepkit)/(directory)/best/[slug]/page";
import * as directorySource24 from "../../app/[locale]/(prepkit)/(directory)/browse/og/route";
import * as directorySource2 from "../../app/[locale]/(prepkit)/(directory)/browse/page";
import * as directorySource3 from "../../app/[locale]/(prepkit)/(directory)/categories/[slug]/page";
import * as directorySource4 from "../../app/[locale]/(prepkit)/(directory)/companies/[slug]/og/route";
import * as directorySource5 from "../../app/[locale]/(prepkit)/(directory)/companies/[slug]/page";
import * as directorySource27 from "../../app/[locale]/(prepkit)/(directory)/error";
import * as directorySource6 from "../../app/[locale]/(prepkit)/(directory)/languages/[slug]/og/route";
import * as directorySource7 from "../../app/[locale]/(prepkit)/(directory)/languages/[slug]/page";
import * as directorySource25 from "../../app/[locale]/(prepkit)/(directory)/layout";
import * as directorySource26 from "../../app/[locale]/(prepkit)/(directory)/not-found";
import * as directorySource8 from "../../app/[locale]/(prepkit)/(directory)/roadmaps/[slug]/og/route";
import * as directorySource9 from "../../app/[locale]/(prepkit)/(directory)/roadmaps/[slug]/page";
import * as directorySearchRoute from "../../app/[locale]/(prepkit)/(directory)/search/page";
import * as seoSource50_0 from "../../app/[locale]/(prepkit)/(directory)/sitemap/page";
import * as directorySource10 from "../../app/[locale]/(prepkit)/(directory)/topics/[slug]/og/route";
import * as directorySource11 from "../../app/[locale]/(prepkit)/(directory)/topics/[slug]/page";
import * as directorySource12 from "../../app/[locale]/(prepkit)/(directory)/types/[slug]/page";
import * as shellSource0 from "../../app/[locale]/(prepkit)/(public)/error";
import * as shellSource1 from "../../app/[locale]/(prepkit)/(public)/layout";
import * as shellSource3 from "../../app/[locale]/(prepkit)/(public)/not-found";
import * as shellSource4 from "../../app/[locale]/(prepkit)/(public)/search/page";
import * as shellSource5 from "../../app/[locale]/(prepkit)/(public)/session-expired/page";
import * as shellSource6 from "../../app/[locale]/(prepkit)/(public)/sign-in/complete/route";
import * as shellSource7 from "../../app/[locale]/(prepkit)/(public)/sign-in/page";
import * as shellSource8 from "../../app/[locale]/(prepkit)/(public)/sign-in/sent/page";
import * as shellSource9 from "../../app/[locale]/(prepkit)/(public)/sign-in/verify/page";
import * as shellSource10 from "../../app/[locale]/(prepkit)/(public)/sign-out/page";
import * as shellSource17 from "../../app/[locale]/(prepkit)/member/[section]/page";
import * as shellSource18 from "../../app/[locale]/(prepkit)/member/error";
import * as practice35Source0 from "../../app/[locale]/(prepkit)/member/interviews/page";
import * as shellSource19 from "../../app/[locale]/(prepkit)/member/layout";
import * as shellSource20 from "../../app/[locale]/(prepkit)/member/loading";
import * as shellSource21 from "../../app/[locale]/(prepkit)/member/not-found";
import * as shellSource22 from "../../app/[locale]/(prepkit)/member/page";
import * as seoSource50_1 from "../../app/[locale]/feed.xml/route";
import * as seoCanonical50 from "../../app/api/prepkit/canonical/route";
import * as seoSource50_2 from "../../app/api/prepkit/gone/route";
import * as seoSource50_3 from "../../app/api/prepkit/seo-status/route";
import * as directorySource13 from "../../app/directory-sitemap.xml/route";
import * as seoGlobalNotFound50 from "../../app/global-not-found";
import * as seoSource50_4 from "../../app/image-sitemap.xml/route";
import * as seoSource50_5 from "../../app/indexnow.txt/route";
import * as seoSource50_6 from "../../app/llms-full.txt/route";
import * as directorySource14 from "../../app/llms.txt/route";
import * as directorySource15 from "../../app/robots";
import * as seoSource50_7 from "../../app/sitemaps/[shard]/route";
import * as directoryLocaleMessages from "../../components/locale-messages";
import * as shellSource23 from "../../components/prepkit/account/account-frame";
import * as shellSource24 from "../../components/prepkit/account/local-work-summary";
import * as shellSource25 from "../../components/prepkit/account/rate-limit-notice";
import * as shellSource26 from "../../components/prepkit/account/remember-search";
import * as shellSource27 from "../../components/prepkit/account/sent-panel";
import * as shellSource28 from "../../components/prepkit/account/sign-in-form";
import * as shellSource29 from "../../components/prepkit/account/sign-out-panel";
import * as shellSource30 from "../../components/prepkit/account/use-countdown";
import * as shellSource31 from "../../components/prepkit/account/verify-leaves";
import * as shellSource32 from "../../components/prepkit/attribution-footer";
import * as shellSource33 from "../../components/prepkit/button";
import * as shellSource34 from "../../components/prepkit/confirm-dialog";
import * as directorySource16 from "../../components/prepkit/directory-discovery";
import * as directorySource17 from "../../components/prepkit/directory-page";
import * as shellSource35 from "../../components/prepkit/facet-filter-rail";
import * as directorySource18 from "../../components/prepkit/instant-search";
import * as practice61Source1 from "../../components/prepkit/interview/cost-estimate";
import * as practice61Source2 from "../../components/prepkit/interview/key-connect";
import * as practice35Source1 from "../../components/prepkit/interview/loader";
import * as practice61Source3 from "../../components/prepkit/interview/model-combobox";
import * as practice35Source2 from "../../components/prepkit/interview/practice";
import * as practice61Source5 from "../../components/prepkit/interview/practice-setup";
import * as practice61Source6 from "../../components/prepkit/interview/practice-skeleton";
import * as practice61Source4 from "../../components/prepkit/interview/provider-picker";
import * as practice61Source7 from "../../components/prepkit/interview/setup-connect-step";
import * as practice61Source8 from "../../components/prepkit/interview/setup-question-picker";
import * as practice61Source9 from "../../components/prepkit/interview/setup-question-step";
import * as practice61Source10 from "../../components/prepkit/interview/setup-settings-step";
import * as shellSource37 from "../../components/prepkit/listing-card";
import * as member37Source1 from "../../components/prepkit/member/dashboard-view";
import * as member37Source3 from "../../components/prepkit/member/privacy-actions";
import * as member37Source4 from "../../components/prepkit/member/privacy-view";
import * as member37Source5 from "../../components/prepkit/member/progress-view";
import * as member37Source6 from "../../components/prepkit/member/saved-view";
import * as member37Source7 from "../../components/prepkit/member/settings-forms";
import * as member37Source8 from "../../components/prepkit/member/settings-view";
import * as member37Source9 from "../../components/prepkit/member/shared";
import * as shellSource38 from "../../components/prepkit/notices";
import * as shellSource39 from "../../components/prepkit/progress-checklist";
import * as shellSource41 from "../../components/prepkit/search-bar";
import * as shellSource42 from "../../components/prepkit/shell/boundaries";
import * as shellSource43 from "../../components/prepkit/shell/brand";
import * as shellSource44 from "../../components/prepkit/shell/client-leaves";
import * as shellSource45 from "../../components/prepkit/shell/member-shell";
import * as shellSource46 from "../../components/prepkit/shell/mobile-menu";
import * as shellSource47 from "../../components/prepkit/shell/page-header";
import * as shellSource48 from "../../components/prepkit/shell/public-footer";
import * as shellSource49 from "../../components/prepkit/shell/public-header";
import * as shellSource50 from "../../components/prepkit/shell/session-watcher";
import * as shellSource51 from "../../components/prepkit/shell/skip-to-content";
import * as directoryThemeToggle from "../../components/prepkit/shell/theme-toggle";
import * as shellSource53 from "../../components/prepkit/skeleton";
import * as shellSource54 from "../../components/prepkit/state-panel";
import * as editorialDepthSource0 from "../../components/prepkit/study-links";
import * as shellSource55 from "../../components/prepkit/tag";
import * as directorySource19 from "../../lib/prepkit/directory-pages";
import * as interviewSource0 from "../../lib/prepkit/interview";
import * as interviewSource1 from "../../lib/prepkit/interview-browser";
import * as member37Source10 from "../../lib/prepkit/member-area";
import * as member37Source11 from "../../lib/prepkit/member-client";
import * as directorySource20 from "../../lib/seo/jsonld";
import * as shellSource63 from "../../middleware";
import * as shellSource64 from "../../server/auth/auth";
import * as member37Source12 from "../../server/prepkit/account";
import * as directorySource21 from "../../server/prepkit/directory-pages";
import * as seoSource50_9 from "../../server/prepkit/indexnow";
import * as interviewSource2 from "../../server/prepkit/interview";
import * as interviewSource3 from "../../server/prepkit/interview-providers";
import * as shellSource65 from "../../server/prepkit/magic-link-state";
import * as seoSource50_10 from "../../server/prepkit/seo-discovery";
import * as seoSource50_11 from "../../server/prepkit/seo-sitemap";
import * as shellSource66 from "../../server/prepkit/shell-viewer";
import * as editorialDepthSource1 from "../../server/prepkit/study-links";
import * as member37Source13 from "../../server/trpc/routers/account";
import * as interviewSource4 from "../../server/trpc/routers/interview";
import * as clientMessageSource from "../i18n/client-messages";
import * as practice35Csp from "../security/csp";
import * as shellSource57 from "./account-access";
import * as shellSource58 from "./anonymous-state";
import * as practice35Source3 from "./interview-ui";
import * as shellSource59 from "./metadata";
import * as directoryNavigation from "./navigation";
import * as practice61Source11 from "./practice-setup";
import * as shellSource60 from "./request-path";
import * as seoSource50_8 from "./seo";
import * as shellSource62 from "./shell";
import * as shellSource61 from "./shell-telemetry";

import { describe, expect, it, vi } from "vitest";

// `next/font/google` only resolves inside a Next build; the 404 document and
// locale layout import the shared UI font.
vi.mock("next/font/google", () => ({
  Inter: () => ({ variable: "font-ui", className: "font-ui" }),
  Noto_Sans_Arabic: () => ({
    variable: "font-arabic",
    className: "font-arabic",
  }),
}));

import * as authRoute from "../../app/api/auth/[...all]/route";
import * as trpcRoute from "../../app/api/trpc/[trpc]/route";
import * as signInRateLimit from "../../server/auth/sign-in-rate-limit";
import * as schema from "../../server/db/schema";
import * as emailIndex from "../../server/email";
import * as emailOutbox from "../../server/email/outbox";
import * as emailPipeline from "../../server/email/pipeline";
import * as emailLayout from "../../server/email/templates/layout";
import * as emailSubmission from "../../server/email/templates/submission";
import * as companyQuestionService from "../../server/prepkit/company-questions";
import * as ingestionService from "../../server/prepkit/ingestion";
import * as ingestionFetch from "../../server/prepkit/ingestion-fetch";
import * as listingSearch from "../../server/prepkit/listing-search";
import * as listingService from "../../server/prepkit/listings";
import * as prepkitRateLimits from "../../server/prepkit/rate-limits";
import * as adminConsoleRoadmapService from "../../server/prepkit/roadmap-editor";
import * as roadmapService from "../../server/prepkit/roadmaps";
import * as submissionBadges from "../../server/prepkit/submission-badges";
import * as submissionService from "../../server/prepkit/submissions";
import * as trpcInit from "../../server/trpc/init";
import * as trpcRoot from "../../server/trpc/root";
import * as companyQuestionsRouter from "../../server/trpc/routers/company-questions";
import * as listingsRouter from "../../server/trpc/routers/listings";
import * as membersRouter from "../../server/trpc/routers/members";
import * as registriesRouter from "../../server/trpc/routers/registries";
import * as roadmapsRouter from "../../server/trpc/routers/roadmaps";
import * as submissionsRouter from "../../server/trpc/routers/submissions";
import * as audit from "../audit";
import * as env from "../env";
import * as errors from "../i18n/errors";
import * as redis from "../redis";
import * as access from "./access";
import * as companies from "./companies";
import * as identity from "./identity";
import * as ingestion from "./ingestion";
import * as ingestionParsers from "./ingestion-parsers";
import * as listings from "./listings";
import * as registries from "./registries";
import * as adminConsoleRoadmapEditor from "./roadmap-editor";
import * as roadmaps from "./roadmaps";
import * as slugs from "./slugs";
import * as submissions from "./submissions";

const testedPrepKitSources = {
  // Prompt 70: audit hardening sources.
  "src/components/prepkit/account/account-messages.tsx": () =>
    import("../../components/prepkit/account/account-messages"),
  "src/components/prepkit/derived-roadmap.ts": () =>
    import("../../components/prepkit/derived-roadmap"),
  "src/components/prepkit/filter-panel.tsx": () =>
    import("../../components/prepkit/filter-panel"),
  "src/components/prepkit/link-only-license.tsx": () =>
    import("../../components/prepkit/link-only-license"),
  "src/components/prepkit/listing-card-view.tsx": () =>
    import("../../components/prepkit/listing-card-view"),
  "src/components/prepkit/listing-card-list.tsx": () =>
    import("../../components/prepkit/listing-card-list"),
  "src/components/prepkit/facet-rail-form.tsx": () =>
    import("../../components/prepkit/facet-rail-form"),
  "src/components/prepkit/shell/locale-not-found.tsx": () =>
    import("../../components/prepkit/shell/locale-not-found"),
  "src/components/prepkit/shell/section-breadcrumb.tsx": () =>
    import("../../components/prepkit/shell/section-breadcrumb"),
  "src/lib/i18n/detail-messages.ts": () => import("../i18n/detail-messages"),
  "src/lib/i18n/member-messages.ts": () => import("../i18n/member-messages"),
  "src/lib/i18n/practice-messages.ts": () =>
    import("../i18n/practice-messages"),
  "src/lib/prepkit/derived-roadmap-text.ts": () =>
    import("./derived-roadmap-text"),
  "src/lib/prepkit/not-found-metadata.ts": () => import("./not-found-metadata"),
  "src/lib/prepkit/route-params.ts": () => import("./route-params"),
  "src/lib/prepkit/undo.ts": () => import("./undo"),
  // Prompt 68: path picker, starter tracks and flashcards.
  "src/app/[locale]/(prepkit)/(directory)/questions/practice/flashcards/page.tsx":
    () =>
      import(
        "../../app/[locale]/(prepkit)/(directory)/questions/practice/flashcards/page"
      ),
  "src/app/[locale]/(prepkit)/(directory)/roadmaps/start/page.tsx": () =>
    import("../../app/[locale]/(prepkit)/(directory)/roadmaps/start/page"),
  "src/components/prepkit/flashcards/flashcard-deck.tsx": () =>
    import("../../components/prepkit/flashcards/flashcard-deck"),
  "src/components/prepkit/flashcards/flashcards-page.tsx": () =>
    import("../../components/prepkit/flashcards/flashcards-page"),
  "src/components/prepkit/path-picker/path-picker-page.tsx": () =>
    import("../../components/prepkit/path-picker/path-picker-page"),
  "src/lib/prepkit/flashcard-guest.ts": () => import("./flashcard-guest"),
  "src/lib/prepkit/flashcards.ts": () => import("./flashcards"),
  "src/lib/prepkit/path-picker.ts": () => import("./path-picker"),
  "src/lib/prepkit/roadmap-starter.ts": () => import("./roadmap-starter"),
  "src/server/prepkit/flashcards.ts": () =>
    import("../../server/prepkit/flashcards"),
  "src/server/trpc/routers/flashcards.ts": () =>
    import("../../server/trpc/routers/flashcards"),
  "src/components/prepkit/member/report-foot.tsx": () =>
    import("../../components/prepkit/member/report-foot"),
  "src/server/prepkit/lifecycle-emails.ts": () =>
    import("../../server/prepkit/lifecycle-emails"),
  "src/server/email/templates/first-report.ts": () =>
    import("../../server/email/templates/first-report"),
  "src/app/[locale]/(prepkit)/member/drills/next/page.tsx": () =>
    import("../../app/[locale]/(prepkit)/member/drills/next/page"),
  "src/app/[locale]/(prepkit)/(directory)/ai-rounds/page.tsx": () =>
    import("../../app/[locale]/(prepkit)/(directory)/ai-rounds/page"),
  "src/app/[locale]/(prepkit)/member/ai-rounds/[slug]/page.tsx": () =>
    import("../../app/[locale]/(prepkit)/member/ai-rounds/[slug]/page"),
  "src/components/prepkit/rounds/round-screen.tsx": () =>
    import("../../components/prepkit/rounds/round-screen"),
  "src/lib/prepkit/prompts/ai-round.ts": () =>
    import("../../lib/prepkit/prompts/ai-round"),
  "src/lib/prepkit/scenarios.ts": () => import("../../lib/prepkit/scenarios"),
  "src/server/prepkit/scenarios.ts": () =>
    import("../../server/prepkit/scenarios"),
  "src/server/trpc/routers/rounds.ts": () =>
    import("../../server/trpc/routers/rounds"),
  "src/app/[locale]/(prepkit)/(directory)/companies/ai-policies/changes/feed.xml/route.ts":
    () =>
      import(
        "../../app/[locale]/(prepkit)/(directory)/companies/ai-policies/changes/feed.xml/route"
      ),
  "src/app/[locale]/(prepkit)/(directory)/companies/ai-policies/changes/page.tsx":
    () =>
      import(
        "../../app/[locale]/(prepkit)/(directory)/companies/ai-policies/changes/page"
      ),
  "src/components/prepkit/company-changes/change-history.tsx": () =>
    import("../../components/prepkit/company-changes/change-history"),
  "src/components/prepkit/company-changes/change-notice.tsx": () =>
    import("../../components/prepkit/company-changes/change-notice"),
  "src/components/prepkit/company-changes/mark-seen.tsx": () =>
    import("../../components/prepkit/company-changes/mark-seen"),
  "src/server/email/templates/policy-change.ts": () =>
    import("../../server/email/templates/policy-change"),
  "src/server/prepkit/company-changes.ts": () =>
    import("../../server/prepkit/company-changes"),
  "src/server/trpc/routers/company-changes.ts": () =>
    import("../../server/trpc/routers/company-changes"),
  "src/app/[locale]/(prepkit)/member/drills/[id]/page.tsx": () =>
    import("../../app/[locale]/(prepkit)/member/drills/[id]/page"),
  "src/app/[locale]/(prepkit)/member/drills/page.tsx": () =>
    import("../../app/[locale]/(prepkit)/member/drills/page"),
  "src/components/prepkit/drills/drill-actions.tsx": () =>
    import("../../components/prepkit/drills/drill-actions"),
  "src/components/prepkit/drills/drill-screen.tsx": () =>
    import("../../components/prepkit/drills/drill-screen"),
  "src/components/prepkit/member/skill-profile.tsx": () =>
    import("../../components/prepkit/member/skill-profile"),
  "src/lib/prepkit/drills.ts": () => import("../../lib/prepkit/drills"),
  "src/lib/prepkit/prompts/drill-grade.ts": () =>
    import("../../lib/prepkit/prompts/drill-grade"),
  "src/lib/prepkit/skill-profile.ts": () =>
    import("../../lib/prepkit/skill-profile"),
  "src/server/email/templates/drill-reminder.ts": () =>
    import("../../server/email/templates/drill-reminder"),
  "src/server/prepkit/drill-reminders.ts": () =>
    import("../../server/prepkit/drill-reminders"),
  "src/server/prepkit/drill-reports.ts": () =>
    import("../../server/prepkit/drill-reports"),
  "src/server/prepkit/drills.ts": () => import("../../server/prepkit/drills"),
  "src/server/trpc/routers/drills.ts": () =>
    import("../../server/trpc/routers/drills"),
  "src/components/prepkit/jobs/job-button.tsx": () =>
    import("../../components/prepkit/jobs/job-button"),
  "src/app/[locale]/(prepkit)/member/jobs/[id]/page.tsx": () =>
    import("../../app/[locale]/(prepkit)/member/jobs/[id]/page"),
  "src/app/[locale]/(prepkit)/member/jobs/new/page.tsx": () =>
    import("../../app/[locale]/(prepkit)/member/jobs/new/page"),
  "src/app/[locale]/(prepkit)/member/jobs/page.tsx": () =>
    import("../../app/[locale]/(prepkit)/member/jobs/page"),
  "src/components/prepkit/jobs/job-actions.tsx": () =>
    import("../../components/prepkit/jobs/job-actions"),
  "src/components/prepkit/jobs/job-setup.tsx": () =>
    import("../../components/prepkit/jobs/job-setup"),
  "src/components/prepkit/jobs/model-connect.tsx": () =>
    import("../../components/prepkit/jobs/model-connect"),
  "src/components/prepkit/member/member-messages.tsx": () =>
    import("../../components/prepkit/member/member-messages"),
  "src/lib/prepkit/jobs.ts": () => import("../../lib/prepkit/jobs"),
  "src/lib/prepkit/prompts/gap-plan.ts": () =>
    import("../../lib/prepkit/prompts/gap-plan"),
  "src/lib/prepkit/prompts/job-questions.ts": () =>
    import("../../lib/prepkit/prompts/job-questions"),
  "src/lib/prepkit/prompts/role-brief.ts": () =>
    import("../../lib/prepkit/prompts/role-brief"),
  "src/lib/prepkit/resume-pdf.ts": () => import("../../lib/prepkit/resume-pdf"),
  "src/server/prepkit/jobs.ts": () => import("../../server/prepkit/jobs"),
  "src/server/trpc/routers/jobs.ts": () =>
    import("../../server/trpc/routers/jobs"),
  "src/app/[locale]/(prepkit)/(public)/notifications/unsubscribe/page.tsx":
    () =>
      import(
        "../../app/[locale]/(prepkit)/(public)/notifications/unsubscribe/page"
      ),
  "src/app/api/prepkit/notifications/unsubscribe/route.ts": () =>
    import("../../app/api/prepkit/notifications/unsubscribe/route"),
  "src/components/prepkit/member/notification-settings.tsx": () =>
    import("../../components/prepkit/member/notification-settings"),
  "src/components/prepkit/member/value-blocks.tsx": () =>
    import("../../components/prepkit/member/value-blocks"),
  "src/lib/prepkit/features.ts": () => import("../../lib/prepkit/features"),
  "src/lib/prepkit/notifications.ts": () =>
    import("../../lib/prepkit/notifications"),
  "src/lib/prepkit/prompts/interview-report.ts": () =>
    import("../../lib/prepkit/prompts/interview-report"),
  "src/lib/prepkit/prompts/interviewer.ts": () =>
    import("../../lib/prepkit/prompts/interviewer"),
  "src/lib/prepkit/prompts/registry.ts": () =>
    import("../../lib/prepkit/prompts/registry"),
  "src/lib/prepkit/question-plan.ts": () =>
    import("../../lib/prepkit/question-plan"),
  "src/lib/prepkit/rubric.ts": () => import("../../lib/prepkit/rubric"),
  "src/server/prepkit/dashboard-blocks.ts": () =>
    import("../../server/prepkit/dashboard-blocks"),
  "src/server/prepkit/notification-sources.ts": () =>
    import("../../server/prepkit/notification-sources"),
  "src/server/prepkit/notification-tokens.ts": () =>
    import("../../server/prepkit/notification-tokens"),
  "src/server/prepkit/notifications.ts": () =>
    import("../../server/prepkit/notifications"),
  "src/server/prepkit/rubric-scores.ts": () =>
    import("../../server/prepkit/rubric-scores"),
  // Content-depth program (2026-12-09): PrepKit original practice questions.
  "src/lib/prepkit/original-questions.ts": () =>
    import("../../lib/prepkit/original-questions"),
  "src/lib/prepkit/original-question-index.ts": () =>
    import("../../lib/prepkit/original-question-index"),
  "src/server/prepkit/original-questions.ts": () =>
    import("../../server/prepkit/original-questions"),
  "src/components/prepkit/original-questions/parts.tsx": () =>
    import("../../components/prepkit/original-questions/parts"),
  "src/components/prepkit/original-questions/original-question-detail.tsx":
    () =>
      import(
        "../../components/prepkit/original-questions/original-question-detail"
      ),
  "src/components/prepkit/original-questions/original-question-index.tsx": () =>
    import(
      "../../components/prepkit/original-questions/original-question-index"
    ),
  "src/app/[locale]/(prepkit)/(directory)/questions/practice/page.tsx": () =>
    import("../../app/[locale]/(prepkit)/(directory)/questions/practice/page"),
  "src/app/[locale]/(prepkit)/(directory)/questions/practice/[slug]/page.tsx":
    () =>
      import(
        "../../app/[locale]/(prepkit)/(directory)/questions/practice/[slug]/page"
      ),
  "src/components/prepkit/shell/slim-footer.tsx": () =>
    import("../../components/prepkit/shell/slim-footer"),
  "src/app/[locale]/(prepkit)/member/[section]/[...rest]/page.tsx": () =>
    import("../../app/[locale]/(prepkit)/member/[section]/[...rest]/page"),
  "src/components/prepkit/member/company-links.ts": () =>
    import("../../components/prepkit/member/company-links"),
  "src/app/[locale]/(prepkit)/(directory)/companies/ai-policies/page.tsx": () =>
    import(
      "../../app/[locale]/(prepkit)/(directory)/companies/ai-policies/page"
    ),
  "src/components/prepkit/detail/add-to-roadmap.tsx": () =>
    import("../../components/prepkit/detail/add-to-roadmap"),
  "src/components/prepkit/detail/member-roadmap-additions.tsx": () =>
    import("../../components/prepkit/detail/member-roadmap-additions"),
  "src/components/prepkit/facet-form-enhancer.tsx": () =>
    import("../../components/prepkit/facet-form-enhancer"),
  "src/components/prepkit/page-licenses.tsx": () =>
    import("../../components/prepkit/page-licenses"),
  "src/components/prepkit/search-pagination.tsx": () =>
    import("../../components/prepkit/search-pagination"),
  "src/lib/prepkit/search-synonyms.ts": () =>
    import("../../lib/prepkit/search-synonyms"),
  // 3x prompt 14: family hubs and directory backlinks.
  "src/app/[locale]/(prepkit)/(directory)/best/page.tsx": () =>
    import("../../app/[locale]/(prepkit)/(directory)/best/page"),
  "src/app/[locale]/(prepkit)/(directory)/companies/page.tsx": () =>
    import("../../app/[locale]/(prepkit)/(directory)/companies/page"),
  "src/app/[locale]/(prepkit)/(directory)/languages/page.tsx": () =>
    import("../../app/[locale]/(prepkit)/(directory)/languages/page"),
  "src/app/[locale]/(prepkit)/(directory)/topics/page.tsx": () =>
    import("../../app/[locale]/(prepkit)/(directory)/topics/page"),
  "src/components/prepkit/directory-backlinks.tsx": () =>
    import("../../components/prepkit/directory-backlinks"),
  "src/components/prepkit/directory-hub.tsx": () =>
    import("../../components/prepkit/directory-hub"),
  "src/components/prepkit/hub-guide.tsx": () =>
    import("../../components/prepkit/hub-guide"),
  // Prompt 61 P2.3/P2.11: question index, practice handoff, and practice
  // history with rubric trends.
  "src/app/[locale]/(prepkit)/(directory)/questions/page.tsx": () =>
    import("../../app/[locale]/(prepkit)/(directory)/questions/page"),
  "src/app/[locale]/(prepkit)/member/interviews/history/page.tsx": () =>
    import("../../app/[locale]/(prepkit)/member/interviews/history/page"),
  "src/components/prepkit/questions/question-card.tsx": () =>
    import("../../components/prepkit/questions/question-card"),
  "src/components/prepkit/questions/question-filters.tsx": () =>
    import("../../components/prepkit/questions/question-filters"),
  "src/components/prepkit/questions/random-question.tsx": () =>
    import("../../components/prepkit/questions/random-question"),
  "src/components/prepkit/member/history-session.tsx": () =>
    import("../../components/prepkit/member/history-session"),
  "src/components/prepkit/member/history-trends.tsx": () =>
    import("../../components/prepkit/member/history-trends"),
  // Prompt 61 P5.4: tracked upgrade link at a free limit.
  "src/lib/prepkit/question-modes.ts": () => import("./question-modes"),
  "src/lib/prepkit/interview-history.ts": () => import("./interview-history"),
  // Prompt 61 P1.4-P1.6: roadmap index, roadmap fallback, entity-kind
  // search contract, and reviewed roadmap seed definitions.
  "src/app/[locale]/(prepkit)/(directory)/roadmaps/page.tsx": () =>
    import("../../app/[locale]/(prepkit)/(directory)/roadmaps/page"),
  "src/components/prepkit/roadmap-card.tsx": () =>
    import("../../components/prepkit/roadmap-card"),
  "src/components/prepkit/roadmap-detail.tsx": () =>
    import("../../components/prepkit/roadmap-detail"),
  "src/lib/prepkit/directory-search.ts": () => import("./directory-search"),
  "src/lib/prepkit/roadmap-seed.ts": () => import("./roadmap-seed"),
  "src/server/prepkit/roadmap-pages.ts": () =>
    import("../../server/prepkit/roadmap-pages"),
  // Prompt 60: guide-page selections and reviewed listing editorial.
  "src/lib/prepkit/guide-sources.ts": () => import("./guide-sources"),
  "src/lib/prepkit/listing-editorial.ts": () => import("./listing-editorial"),
  "src/server/prepkit/listing-editorial.ts": () =>
    import("../../server/prepkit/listing-editorial"),
  "src/components/prepkit/detail/listing-editorial.tsx": () =>
    import("../../components/prepkit/detail/listing-editorial"),
  "src/app/global-not-found.tsx": seoGlobalNotFound50,
  "src/app/[locale]/(prepkit)/(directory)/sitemap/page.tsx": seoSource50_0,
  "src/app/[locale]/feed.xml/route.ts": seoSource50_1,
  "src/app/api/prepkit/canonical/route.ts": seoCanonical50,
  "src/app/api/prepkit/gone/route.ts": seoSource50_2,
  "src/app/api/prepkit/seo-status/route.ts": seoSource50_3,
  "src/app/image-sitemap.xml/route.ts": seoSource50_4,
  "src/app/indexnow.txt/route.ts": seoSource50_5,
  "src/app/llms-full.txt/route.ts": seoSource50_6,
  "src/app/sitemaps/[shard]/route.ts": seoSource50_7,
  "src/lib/prepkit/seo.ts": seoSource50_8,
  "src/server/prepkit/indexnow.ts": seoSource50_9,
  "src/server/prepkit/seo-discovery.ts": seoSource50_10,
  "src/server/prepkit/seo-sitemap.ts": seoSource50_11,
  "src/app/[locale]/(prepkit)/(home)/page.tsx": () =>
    import("../../app/[locale]/(prepkit)/(home)/page"),
  "src/app/[locale]/(prepkit)/(home)/og/route.tsx": () =>
    import("../../app/[locale]/(prepkit)/(home)/og/route"),
  "src/app/[locale]/(prepkit)/(home)/layout.tsx": () =>
    import("../../app/[locale]/(prepkit)/(home)/layout"),
  "src/components/prepkit/landing/bento.tsx": () =>
    import("../../components/prepkit/landing/bento"),
  "src/components/prepkit/landing/page-intro.tsx": () =>
    import("../../components/prepkit/landing/page-intro"),
  "src/components/prepkit/landing/policy-checker.tsx": () =>
    import("../../components/prepkit/landing/policy-checker"),
  "src/components/prepkit/landing/sample-report.tsx": () =>
    import("../../components/prepkit/landing/sample-report"),
  "src/components/prepkit/landing/step-observer.tsx": () =>
    import("../../components/prepkit/landing/step-observer"),
  "src/components/prepkit/landing/try-it.tsx": () =>
    import("../../components/prepkit/landing/try-it"),
  "src/components/prepkit/shell/command-palette.tsx": () =>
    import("../../components/prepkit/shell/command-palette"),
  "src/components/prepkit/shell/directory-menu.tsx": () =>
    import("../../components/prepkit/shell/directory-menu"),
  "src/app/[locale]/(prepkit)/(pages)/layout.tsx": () =>
    import("../../app/[locale]/(prepkit)/(pages)/layout"),
  "src/app/[locale]/(prepkit)/(pages)/faq/page.tsx": () =>
    import("../../app/[locale]/(prepkit)/(pages)/faq/page"),
  "src/components/prepkit/landing/explore-guides.tsx": () =>
    import("../../components/prepkit/landing/explore-guides"),
  "src/components/prepkit/landing/faq.tsx": () =>
    import("../../components/prepkit/landing/faq"),
  "src/components/prepkit/landing/hero.tsx": () =>
    import("../../components/prepkit/landing/hero"),
  "src/components/prepkit/landing/section.tsx": () =>
    import("../../components/prepkit/landing/section"),
  "src/components/prepkit/landing/trust-strip.tsx": () =>
    import("../../components/prepkit/landing/trust-strip"),
  "src/components/prepkit/landing/how-it-works.tsx": () =>
    import("../../components/prepkit/landing/how-it-works"),
  "src/components/prepkit/landing/try-question.tsx": () =>
    import("../../components/prepkit/landing/try-question"),
  "src/components/prepkit/landing/final-cta.tsx": () =>
    import("../../components/prepkit/landing/final-cta"),
  "src/components/prepkit/landing/faq-accordion.tsx": () =>
    import("../../components/prepkit/landing/faq-accordion"),
  "src/components/prepkit/landing/tabs.tsx": () =>
    import("../../components/prepkit/landing/tabs"),
  "src/components/prepkit/landing/mobile-cta-bar.tsx": () =>
    import("../../components/prepkit/landing/mobile-cta-bar"),
  "src/components/prepkit/landing/use-hero-cta.ts": () =>
    import("../../components/prepkit/landing/use-hero-cta"),
  "src/components/prepkit/account/lazy-sign-in-dialog.tsx": () =>
    import("../../components/prepkit/account/lazy-sign-in-dialog"),
  "src/components/prepkit/account/sign-in-dialog.tsx": () =>
    import("../../components/prepkit/account/sign-in-dialog"),
  "src/components/prepkit/account/social-sign-in.tsx": () =>
    import("../../components/prepkit/account/social-sign-in"),
  "src/components/prepkit/account/social-sign-in-buttons.tsx": () =>
    import("../../components/prepkit/account/social-sign-in-buttons"),
  "src/components/prepkit/shell/not-found-panel.tsx": () =>
    import("../../components/prepkit/shell/not-found-panel"),
  "src/components/prepkit/shell/source-link.tsx": () =>
    import("../../components/prepkit/shell/source-link"),
  "src/lib/prepkit/sign-in-intent.ts": () =>
    import("../../lib/prepkit/sign-in-intent"),
  "src/lib/prepkit/social-providers.ts": () =>
    import("../../lib/prepkit/social-providers"),
  "src/server/prepkit/source-repository.ts": () =>
    import("../../server/prepkit/source-repository"),
  "src/server/auth/social-providers.ts": () =>
    import("../../server/auth/social-providers"),
  "src/lib/prepkit/brand-assets.ts": () =>
    import("../../lib/prepkit/brand-assets"),
  "src/lib/prepkit/landing.ts": () => import("../../lib/prepkit/landing"),
  "src/server/prepkit/landing.ts": () => import("../../server/prepkit/landing"),
  "src/app/.well-known/security.txt/route.ts": () =>
    import("../../app/.well-known/security.txt/route"),
  "src/app/[locale]/(marketing)/legal/[slug]/page.tsx": () =>
    import("../../app/[locale]/(marketing)/legal/[slug]/page"),
  "src/app/[locale]/(marketing)/legal/acceptable-use/page.tsx": () =>
    import("../../app/[locale]/(marketing)/legal/acceptable-use/page"),
  "src/app/[locale]/(marketing)/legal/page.tsx": () =>
    import("../../app/[locale]/(marketing)/legal/page"),
  "src/app/[locale]/(marketing)/legal/privacy/page.tsx": () =>
    import("../../app/[locale]/(marketing)/legal/privacy/page"),
  "src/app/[locale]/(marketing)/legal/terms/page.tsx": () =>
    import("../../app/[locale]/(marketing)/legal/terms/page"),
  "src/app/[locale]/not-found.tsx": () =>
    import("../../app/[locale]/not-found"),
  "src/app/legal-sitemap.xml/route.ts": () =>
    import("../../app/legal-sitemap.xml/route"),
  "src/components/prepkit/legal/links.tsx": () =>
    import("../../components/prepkit/legal/links"),
  "src/components/prepkit/legal/page.tsx": () =>
    import("../../components/prepkit/legal/page"),
  "src/components/prepkit/legal/report-entry.tsx": () =>
    import("../../components/prepkit/legal/report-entry"),
  "src/components/prepkit/legal/report-form.tsx": () =>
    import("../../components/prepkit/legal/report-form"),
  "src/lib/prepkit/legal.ts": () => import("../../lib/prepkit/legal"),
  "src/lib/prepkit/live-announcer.ts": () =>
    import("../../lib/prepkit/live-announcer"),
  "src/server/trpc/routers/legal-reports.ts": () =>
    import("../../server/trpc/routers/legal-reports"),

  "src/lib/prepkit/roadmap-editor.ts": adminConsoleRoadmapEditor,
  "src/server/prepkit/roadmap-editor.ts": adminConsoleRoadmapService,
  "src/components/prepkit/member/dashboard-view.tsx": member37Source1,
  "src/components/prepkit/member/privacy-actions.tsx": member37Source3,
  "src/components/prepkit/member/privacy-view.tsx": member37Source4,
  "src/components/prepkit/member/progress-view.tsx": member37Source5,
  "src/components/prepkit/member/saved-view.tsx": member37Source6,
  "src/components/prepkit/member/settings-forms.tsx": member37Source7,
  "src/components/prepkit/member/settings-view.tsx": member37Source8,
  "src/components/prepkit/member/shared.tsx": member37Source9,
  "src/components/prepkit/member/list-actions.tsx": () =>
    import("../../components/prepkit/member/list-actions"),
  "src/lib/prepkit/member-area.ts": member37Source10,
  "src/lib/prepkit/member-client.ts": member37Source11,
  "src/server/prepkit/account.ts": member37Source12,
  "src/server/trpc/routers/account.ts": member37Source13,
  "src/lib/security/csp.ts": practice35Csp,
  "src/app/[locale]/(prepkit)/member/interviews/page.tsx": practice35Source0,
  "src/components/prepkit/interview/loader.tsx": practice35Source1,
  "src/components/prepkit/interview/practice.tsx": practice35Source2,
  "src/components/prepkit/interview/cost-estimate.tsx": practice61Source1,
  "src/components/prepkit/interview/key-connect.tsx": practice61Source2,
  "src/components/prepkit/interview/model-combobox.tsx": practice61Source3,
  "src/components/prepkit/interview/provider-picker.tsx": practice61Source4,
  "src/lib/prepkit/interview-ui.ts": practice35Source3,
  "src/components/prepkit/interview/practice-setup.tsx": practice61Source5,
  "src/components/prepkit/interview/practice-skeleton.tsx": practice61Source6,
  "src/components/prepkit/interview/setup-connect-step.tsx": practice61Source7,
  "src/components/prepkit/interview/setup-question-picker.tsx":
    practice61Source8,
  "src/components/prepkit/interview/setup-question-step.tsx": practice61Source9,
  "src/components/prepkit/interview/setup-settings-step.tsx":
    practice61Source10,
  "src/lib/prepkit/practice-setup.ts": practice61Source11,

  "src/components/prepkit/shell/theme-toggle.tsx": directoryThemeToggle,
  "src/components/locale-messages.tsx": directoryLocaleMessages,
  "src/lib/prepkit/navigation.ts": directoryNavigation,
  "src/components/providers.tsx": () => import("../../components/providers"),
  "src/components/query-providers.tsx": () =>
    import("../../components/query-providers"),
  "src/components/prepkit/instant-search-results.tsx": () =>
    import("../../components/prepkit/instant-search-results"),
  "src/app/[locale]/(marketing)/layout.tsx": () =>
    import("../../app/[locale]/(marketing)/layout"),
  "src/app/[locale]/(prepkit)/(directory)/search/page.tsx":
    directorySearchRoute,
  "src/lib/i18n/client-messages.ts": clientMessageSource,
  "src/app/[locale]/layout.tsx": () => import("../../app/[locale]/layout"),
  "src/app/[locale]/(prepkit)/(directory)/error.tsx": directorySource27,
  "src/app/[locale]/(prepkit)/(directory)/not-found.tsx": directorySource26,
  "src/app/[locale]/(prepkit)/(directory)/layout.tsx": directorySource25,
  "src/app/[locale]/(prepkit)/(directory)/browse/og/route.tsx":
    directorySource24,
  "src/app/[locale]/(marketing)/loading.tsx": directorySource22,
  "src/app/[locale]/(prepkit)/(directory)/best/[slug]/og/route.tsx":
    directorySource0,
  "src/app/[locale]/(prepkit)/(directory)/best/[slug]/page.tsx":
    directorySource1,
  "src/app/[locale]/(prepkit)/(directory)/browse/page.tsx": directorySource2,
  "src/app/[locale]/(prepkit)/(directory)/categories/[slug]/page.tsx":
    directorySource3,
  "src/app/[locale]/(prepkit)/(directory)/companies/[slug]/og/route.tsx":
    directorySource4,
  "src/app/[locale]/(prepkit)/(directory)/companies/[slug]/page.tsx":
    directorySource5,
  "src/app/[locale]/(prepkit)/(directory)/languages/[slug]/og/route.tsx":
    directorySource6,
  "src/app/[locale]/(prepkit)/(directory)/languages/[slug]/page.tsx":
    directorySource7,
  "src/app/[locale]/(prepkit)/(directory)/roadmaps/[slug]/og/route.tsx":
    directorySource8,
  "src/app/[locale]/(prepkit)/(directory)/roadmaps/[slug]/page.tsx":
    directorySource9,
  "src/app/[locale]/(prepkit)/(directory)/topics/[slug]/og/route.tsx":
    directorySource10,
  "src/app/[locale]/(prepkit)/(directory)/topics/[slug]/page.tsx":
    directorySource11,
  "src/app/[locale]/(prepkit)/(directory)/types/[slug]/page.tsx":
    directorySource12,
  "src/app/directory-sitemap.xml/route.ts": directorySource13,
  "src/app/llms.txt/route.ts": directorySource14,
  "src/app/robots.ts": directorySource15,
  "src/components/prepkit/directory-discovery.tsx": directorySource16,
  "src/components/prepkit/directory-page.tsx": directorySource17,
  "src/components/prepkit/study-links.tsx": editorialDepthSource0,
  "src/components/prepkit/instant-search.tsx": directorySource18,
  "src/lib/prepkit/directory-pages.ts": directorySource19,
  "src/lib/seo/jsonld.ts": directorySource20,
  "src/server/prepkit/directory-pages.ts": directorySource21,
  "src/server/prepkit/study-links.ts": editorialDepthSource1,
  "src/app/[locale]/(prepkit)/(public)/error.tsx": shellSource0,
  "src/app/[locale]/(prepkit)/(public)/layout.tsx": shellSource1,
  "src/app/[locale]/(prepkit)/(public)/not-found.tsx": shellSource3,
  "src/app/[locale]/(prepkit)/(public)/search/page/index.tsx": shellSource4,
  "src/app/[locale]/(prepkit)/(public)/session-expired/page.tsx": shellSource5,
  "src/app/[locale]/(prepkit)/(public)/sign-in/complete/route.ts": shellSource6,
  "src/app/[locale]/(prepkit)/(public)/sign-in/page.tsx": shellSource7,
  "src/app/[locale]/(prepkit)/(public)/sign-in/sent/page.tsx": shellSource8,
  "src/app/[locale]/(prepkit)/(public)/sign-in/verify/page.tsx": shellSource9,
  "src/app/[locale]/(prepkit)/(public)/sign-out/page.tsx": shellSource10,
  "src/app/[locale]/(prepkit)/member/[section]/page.tsx": shellSource17,
  "src/app/[locale]/(prepkit)/member/error.tsx": shellSource18,
  "src/app/[locale]/(prepkit)/member/layout.tsx": shellSource19,
  "src/app/[locale]/(prepkit)/member/loading.tsx": shellSource20,
  "src/app/[locale]/(prepkit)/member/not-found.tsx": shellSource21,
  "src/app/[locale]/(prepkit)/member/page.tsx": shellSource22,
  "src/components/prepkit/account/account-frame.tsx": shellSource23,
  "src/components/prepkit/account/local-work-summary.tsx": shellSource24,
  "src/components/prepkit/account/rate-limit-notice.tsx": shellSource25,
  "src/components/prepkit/account/remember-search.tsx": shellSource26,
  "src/components/prepkit/account/sent-panel.tsx": shellSource27,
  "src/components/prepkit/account/sign-in-form.tsx": shellSource28,
  "src/components/prepkit/account/sign-out-panel.tsx": shellSource29,
  "src/components/prepkit/account/use-countdown.ts": shellSource30,
  "src/components/prepkit/account/verify-leaves.tsx": shellSource31,
  "src/components/prepkit/attribution-footer.tsx": shellSource32,
  "src/components/prepkit/button.tsx": shellSource33,
  "src/components/prepkit/confirm-dialog.tsx": shellSource34,
  "src/components/prepkit/facet-filter-rail.tsx": shellSource35,
  "src/components/prepkit/listing-card.tsx": shellSource37,
  "src/components/prepkit/notices.tsx": shellSource38,
  "src/components/prepkit/progress-checklist.tsx": shellSource39,
  "src/components/prepkit/search-bar.tsx": shellSource41,
  "src/components/prepkit/shell/boundaries.tsx": shellSource42,
  "src/components/prepkit/shell/brand.tsx": shellSource43,
  "src/components/prepkit/shell/client-leaves.tsx": shellSource44,
  "src/components/prepkit/shell/member-shell.tsx": shellSource45,
  "src/components/prepkit/shell/mobile-menu.tsx": shellSource46,
  "src/components/prepkit/shell/page-header.tsx": shellSource47,
  "src/components/prepkit/shell/public-footer.tsx": shellSource48,
  "src/components/prepkit/shell/public-header.tsx": shellSource49,
  "src/components/prepkit/shell/session-watcher.tsx": shellSource50,
  "src/components/prepkit/shell/skip-to-content.tsx": shellSource51,
  "src/components/prepkit/skeleton.tsx": shellSource53,
  "src/components/prepkit/state-panel.tsx": shellSource54,
  "src/components/prepkit/tag.tsx": shellSource55,
  "src/lib/prepkit/account-access.ts": shellSource57,
  "src/lib/prepkit/anonymous-state.ts": shellSource58,
  "src/lib/prepkit/metadata.ts": shellSource59,
  "src/lib/prepkit/request-path.ts": shellSource60,
  "src/lib/prepkit/shell-telemetry.ts": shellSource61,
  "src/lib/prepkit/shell.ts": shellSource62,
  "src/middleware.ts": shellSource63,
  "src/server/auth/auth.ts": shellSource64,
  "src/server/prepkit/magic-link-state.ts": shellSource65,
  "src/server/prepkit/shell-viewer.ts": shellSource66,
  "src/server/trpc/routers/interview.ts": interviewSource4,
  "src/server/prepkit/interview-providers.ts": interviewSource3,
  "src/server/prepkit/interview.ts": interviewSource2,
  "src/lib/prepkit/interview-browser.ts": interviewSource1,
  "src/lib/prepkit/interview.ts": interviewSource0,
  "src/app/api/auth/[...all]/route.ts": authRoute,
  "src/app/api/trpc/[trpc]/route.ts": trpcRoute,
  "src/lib/audit.ts": audit,
  "src/lib/env.ts": env,
  "src/lib/i18n/errors.ts": errors,
  "src/lib/prepkit/access.ts": access,
  "src/lib/prepkit/companies.ts": companies,
  "src/lib/prepkit/identity.ts": identity,
  "src/lib/prepkit/ingestion.ts": ingestion,
  "src/lib/prepkit/ingestion-parsers.ts": ingestionParsers,
  "src/lib/prepkit/listings.ts": listings,
  "src/lib/prepkit/registries.ts": registries,
  "src/lib/prepkit/roadmaps.ts": roadmaps,
  "src/lib/prepkit/slugs.ts": slugs,
  "src/lib/prepkit/submissions.ts": submissions,
  "src/lib/redis.ts": redis,
  "src/lib/rate-limit.ts": () => import("../rate-limit"),
  "src/server/auth/magic-link-mailer.ts": () =>
    import("../../server/auth/magic-link-mailer"),
  "src/server/auth/sign-in-rate-limit.ts": signInRateLimit,
  "src/server/db/schema.ts": schema,
  "src/server/email/index.ts": emailIndex,
  "src/server/email/outbox.ts": emailOutbox,
  "src/server/email/pipeline.ts": emailPipeline,
  "src/server/email/templates/layout.ts": emailLayout,
  "src/server/email/templates/submission.ts": emailSubmission,
  "src/server/prepkit/ingestion.ts": ingestionService,
  "src/server/prepkit/ingestion-fetch.ts": ingestionFetch,
  "src/server/prepkit/company-questions.ts": companyQuestionService,
  "src/server/prepkit/listing-search.ts": listingSearch,
  "src/server/prepkit/listings.ts": listingService,
  "src/server/prepkit/rate-limits.ts": prepkitRateLimits,
  "src/server/prepkit/roadmaps.ts": roadmapService,
  "src/lib/prepkit/roadmap-constants.ts": () => import("./roadmap-constants"),
  "src/lib/prepkit/item-report-input.ts": () => import("./item-report-input"),
  "src/lib/prepkit/item-reports.ts": () => import("./item-reports"),
  "src/lib/prepkit/guest-state.ts": () => import("./guest-state"),
  "src/lib/prepkit/member-action-errors.ts": () =>
    import("./member-action-errors"),
  "src/server/prepkit/member-actions.ts": () =>
    import("../../server/prepkit/member-actions"),
  "src/server/prepkit/detail-pages.ts": () =>
    import("../../server/prepkit/detail-pages"),
  "src/app/[locale]/(prepkit)/(directory)/listings/[slug]/page.tsx": () =>
    import("../../app/[locale]/(prepkit)/(directory)/listings/[slug]/page"),
  "src/app/[locale]/(prepkit)/(directory)/questions/[slug]/page.tsx": () =>
    import("../../app/[locale]/(prepkit)/(directory)/questions/[slug]/page"),
  "src/components/prepkit/detail/action-message.tsx": () =>
    import("../../components/prepkit/detail/action-message"),
  "src/components/prepkit/detail/detail-parts.tsx": () =>
    import("../../components/prepkit/detail/detail-parts"),
  "src/components/prepkit/detail/favorite-toggle.tsx": () =>
    import("../../components/prepkit/detail/favorite-toggle"),
  "src/components/prepkit/detail/guest-sync-offer.tsx": () =>
    import("../../components/prepkit/detail/guest-sync-offer"),
  "src/components/prepkit/detail/listing-detail.tsx": () =>
    import("../../components/prepkit/detail/listing-detail"),
  "src/components/prepkit/detail/member-boundary.tsx": () =>
    import("../../components/prepkit/detail/member-boundary"),
  "src/components/prepkit/detail/question-detail.tsx": () =>
    import("../../components/prepkit/detail/question-detail"),
  "src/components/prepkit/detail/report-entry.tsx": () =>
    import("../../components/prepkit/detail/report-entry"),
  "src/components/prepkit/detail/roadmap-checklist.tsx": () =>
    import("../../components/prepkit/detail/roadmap-checklist"),
  "src/components/prepkit/detail/roadmap-progress.tsx": () =>
    import("../../components/prepkit/detail/roadmap-progress"),
  "src/components/prepkit/detail/upvote-button.tsx": () =>
    import("../../components/prepkit/detail/upvote-button"),
  "src/components/prepkit/detail/directory-members.ts": () =>
    import("../../components/prepkit/detail/directory-members"),
  "src/components/prepkit/detail/use-member.ts": () =>
    import("../../components/prepkit/detail/use-member"),
  "src/server/prepkit/submission-badges.ts": submissionBadges,
  "src/server/prepkit/submissions.ts": submissionService,
  "src/server/trpc/init.ts": trpcInit,
  "src/server/trpc/root.ts": trpcRoot,
  "src/server/trpc/routers/listings.ts": listingsRouter,
  "src/server/trpc/routers/company-questions.ts": companyQuestionsRouter,
  "src/server/trpc/routers/members.ts": membersRouter,
  "src/server/trpc/routers/registries.ts": registriesRouter,
  "src/server/trpc/routers/roadmaps.ts": roadmapsRouter,
  "src/server/trpc/routers/submissions.ts": submissionsRouter,
  // Prompt 41: newsletter, submission, badge, and growth analytics.
  "src/app/[locale]/(prepkit)/(public)/newsletter/confirm/page.tsx": () =>
    import("../../app/[locale]/(prepkit)/(public)/newsletter/confirm/page"),
  "src/app/[locale]/(prepkit)/(public)/newsletter/page.tsx": () =>
    import("../../app/[locale]/(prepkit)/(public)/newsletter/page"),
  "src/app/[locale]/(prepkit)/(public)/newsletter/preferences/page.tsx": () =>
    import("../../app/[locale]/(prepkit)/(public)/newsletter/preferences/page"),
  "src/app/[locale]/(prepkit)/(public)/newsletter/unsubscribe/page.tsx": () =>
    import("../../app/[locale]/(prepkit)/(public)/newsletter/unsubscribe/page"),
  "src/app/[locale]/(prepkit)/(public)/submit/page.tsx": () =>
    import("../../app/[locale]/(prepkit)/(public)/submit/page"),
  "src/app/[locale]/(prepkit)/(public)/submit/status/page.tsx": () =>
    import("../../app/[locale]/(prepkit)/(public)/submit/status/page"),
  "src/app/api/prepkit/badge/route.ts": () =>
    import("../../app/api/prepkit/badge/route"),
  "src/app/api/prepkit/newsletter/unsubscribe/route.ts": () =>
    import("../../app/api/prepkit/newsletter/unsubscribe/route"),
  "src/components/prepkit/growth/badge-installer.tsx": () =>
    import("../../components/prepkit/growth/badge-installer"),
  "src/components/prepkit/growth/exclusive-action.ts": () =>
    import("../../components/prepkit/growth/exclusive-action"),
  "src/components/prepkit/growth/growth-boundary.tsx": () =>
    import("../../components/prepkit/growth/growth-boundary"),
  "src/components/prepkit/growth/newsletter-confirm.tsx": () =>
    import("../../components/prepkit/growth/newsletter-confirm"),
  "src/components/prepkit/growth/newsletter-preferences.tsx": () =>
    import("../../components/prepkit/growth/newsletter-preferences"),
  "src/components/prepkit/growth/newsletter-section.tsx": () =>
    import("../../components/prepkit/growth/newsletter-section"),
  "src/components/prepkit/growth/newsletter-signup.tsx": () =>
    import("../../components/prepkit/growth/newsletter-signup"),
  "src/components/prepkit/growth/submission-status.tsx": () =>
    import("../../components/prepkit/growth/submission-status"),
  "src/components/prepkit/growth/submission-storage.ts": () =>
    import("../../components/prepkit/growth/submission-storage"),
  "src/components/prepkit/growth/submit-form.tsx": () =>
    import("../../components/prepkit/growth/submit-form"),
  "src/components/prepkit/growth/use-fragment-token.ts": () =>
    import("../../components/prepkit/growth/use-fragment-token"),
  "src/lib/prepkit/growth.ts": () => import("../../lib/prepkit/growth"),
  "src/server/email/client.ts": () => import("../../server/email/client"),
  "src/server/email/templates/newsletter.ts": () =>
    import("../../server/email/templates/newsletter"),
  "src/server/prepkit/badge-image.ts": () =>
    import("../../server/prepkit/badge-image"),
  "src/server/prepkit/growth-rate-limits.ts": () =>
    import("../../server/prepkit/growth-rate-limits"),
  "src/server/prepkit/newsletter-tokens.ts": () =>
    import("../../server/prepkit/newsletter-tokens"),
  "src/server/prepkit/newsletter.ts": () =>
    import("../../server/prepkit/newsletter"),
  "src/server/trpc/routers/growth.ts": () =>
    import("../../server/trpc/routers/growth"),
  "src/instrumentation.ts": () => import("../../instrumentation"),
  "src/lib/trpc/client.ts": () => import("../trpc/client"),
  "src/lib/seo/site.ts": () => import("../seo/site"),
  "src/app/[locale]/error.tsx": () => import("../../app/[locale]/error"),
  "src/server/email/i18n.ts": () => import("../../server/email/i18n"),
  "src/server/prepkit/readiness.ts": () =>
    import("../../server/prepkit/readiness"),
  "src/app/api/readyz/[[...probe]]/route.ts": () =>
    import("../../app/api/readyz/[[...probe]]/route"),
  "src/app/sitemap.xml/route.ts": () => import("../../app/sitemap.xml/route"),
  "src/app/[locale]/manifest.webmanifest/route.ts": () =>
    import("../../app/[locale]/manifest.webmanifest/route"),
  "src/app/site.webmanifest/route.ts": () =>
    import("../../app/site.webmanifest/route"),
  "src/lib/prepkit/web-manifest.ts": () => import("./web-manifest"),
  // Prompt 58 certification fixes.
  "src/i18n/routing.ts": () => import("../../i18n/routing"),
  "src/lib/prepkit/typed-before-hydration.ts": () =>
    import("./typed-before-hydration"),
  "src/components/prepkit/external-link.tsx": () =>
    import("../../components/prepkit/external-link"),
  "src/lib/prepkit/operator.ts": () => import("./operator"),
  "src/lib/prepkit/operator-fields.ts": () => import("./operator-fields"),
  "src/lib/prepkit/license-labels.ts": () => import("./license-labels"),
  "src/lib/i18n/message-errors.ts": () => import("../i18n/message-errors"),
  "src/components/prepkit/hydration.tsx": () =>
    import("../../components/prepkit/hydration"),
  "src/components/prepkit/route-progress.tsx": () =>
    import("../../components/prepkit/route-progress"),
  "src/components/prepkit/detail/lazy-favorite-toggle.tsx": () =>
    import("../../components/prepkit/detail/lazy-favorite-toggle"),
  "src/lib/prepkit/form-validation.ts": () => import("./form-validation"),
  "src/components/prepkit/form-validation.tsx": () =>
    import("../../components/prepkit/form-validation"),
  "src/components/prepkit/empty-state.tsx": () =>
    import("../../components/prepkit/empty-state"),
  "src/components/prepkit/tooltip.tsx": () =>
    import("../../components/prepkit/tooltip"),
  "src/components/prepkit/choice.tsx": () =>
    import("../../components/prepkit/choice"),
  "src/components/prepkit/breadcrumb.tsx": () =>
    import("../../components/prepkit/breadcrumb"),
  "src/components/prepkit/status-slot.tsx": () =>
    import("../../components/prepkit/status-slot"),
  "src/components/prepkit/notice-area.tsx": () =>
    import("../../components/prepkit/notice-area"),
  "src/components/prepkit/search-clear.tsx": () =>
    import("../../components/prepkit/search-clear"),
  "src/lib/i18n/locale-preference.ts": () =>
    import("../i18n/locale-preference"),
  "src/lib/prepkit/sitemap-labels.ts": () => import("./sitemap-labels"),
  "src/server/prepkit/catalog-corrections.ts": () =>
    import("../../server/prepkit/catalog-corrections"),
  "src/lib/prepkit/taxonomy-labels.ts": () => import("./taxonomy-labels"),
  "src/lib/prepkit/listing-facts.ts": () => import("./listing-facts"),
  "src/lib/prepkit/roadmap-step-text.ts": () => import("./roadmap-step-text"),
  "src/lib/prepkit/roadmap-steps.ts": () => import("./roadmap-steps"),
  "src/lib/prepkit/roadmap-practice.ts": () => import("./roadmap-practice"),
  "src/lib/prepkit/roadmap-practice-seed.ts": () =>
    import("./roadmap-practice-seed"),
  "src/lib/prepkit/roadmap-reading.ts": () => import("./roadmap-reading"),
  "src/lib/prepkit/modification-notes.ts": () => import("./modification-notes"),
  "src/lib/prepkit/summary-boilerplate.ts": () =>
    import("./summary-boilerplate"),
  "src/lib/prepkit/license-notices.ts": () => import("./license-notices"),
  "src/server/prepkit/original-question-record.ts": () =>
    import("../../server/prepkit/original-question-record"),
  "src/components/prepkit/detail/guest-only.tsx": () =>
    import("../../components/prepkit/detail/guest-only"),
  "src/components/prepkit/interview/policy-panel.tsx": () =>
    import("../../components/prepkit/interview/policy-panel"),
  "src/components/prepkit/member/saved-tabs.tsx": () =>
    import("../../components/prepkit/member/saved-tabs"),
  // Prompt 71: guides and suspension.
  "src/app/[locale]/(prepkit)/(pages)/help/[slug]/page.tsx": () =>
    import("../../app/[locale]/(prepkit)/(pages)/help/[slug]/page"),
  "src/app/[locale]/(prepkit)/(pages)/help/page.tsx": () =>
    import("../../app/[locale]/(prepkit)/(pages)/help/page"),
  "src/app/api/prepkit/guide-words/[locale]/route.ts": () =>
    import("../../app/api/prepkit/guide-words/[locale]/route"),
  "src/components/prepkit/guide/guide-cards.tsx": () =>
    import("../../components/prepkit/guide/guide-cards"),
  "src/components/prepkit/guide/guide-help-cta.tsx": () =>
    import("../../components/prepkit/guide/guide-help-cta"),
  "src/components/prepkit/guide/guide-host.tsx": () =>
    import("../../components/prepkit/guide/guide-host"),
  "src/components/prepkit/guide/guide-launcher-preference.tsx": () =>
    import("../../components/prepkit/guide/guide-launcher-preference"),
  "src/components/prepkit/guide/guide-launcher.tsx": () =>
    import("../../components/prepkit/guide/guide-launcher"),
  "src/components/prepkit/guide/guide-mount.tsx": () =>
    import("../../components/prepkit/guide/guide-mount"),
  "src/components/prepkit/guide/guide-overview-link.tsx": () =>
    import("../../components/prepkit/guide/guide-overview-link"),
  "src/components/prepkit/guide/guide-palette-group.tsx": () =>
    import("../../components/prepkit/guide/guide-palette-group"),
  "src/components/prepkit/guide/guide-picker.tsx": () =>
    import("../../components/prepkit/guide/guide-picker"),
  "src/components/prepkit/guide/guide-resume.tsx": () =>
    import("../../components/prepkit/guide/guide-resume"),
  "src/components/prepkit/guide/guide-runtime.tsx": () =>
    import("../../components/prepkit/guide/guide-runtime"),
  "src/lib/prepkit/guide/bridge.ts": () =>
    import("../../lib/prepkit/guide/bridge"),
  "src/lib/prepkit/guide/catalogue.ts": () =>
    import("../../lib/prepkit/guide/catalogue"),
  "src/lib/prepkit/guide/dom.ts": () => import("../../lib/prepkit/guide/dom"),
  "src/lib/prepkit/guide/engine.ts": () =>
    import("../../lib/prepkit/guide/engine"),
  "src/lib/prepkit/guide/entry.ts": () =>
    import("../../lib/prepkit/guide/entry"),
  "src/lib/prepkit/guide/focus.ts": () =>
    import("../../lib/prepkit/guide/focus"),
  "src/lib/prepkit/guide/guides/add-a-job.ts": () =>
    import("../../lib/prepkit/guide/guides/add-a-job"),
  "src/lib/prepkit/guide/guides/choose-a-path.ts": () =>
    import("../../lib/prepkit/guide/guides/choose-a-path"),
  "src/lib/prepkit/guide/guides/export-or-delete-your-data.ts": () =>
    import("../../lib/prepkit/guide/guides/export-or-delete-your-data"),
  "src/lib/prepkit/guide/guides/find-a-resource.ts": () =>
    import("../../lib/prepkit/guide/guides/find-a-resource"),
  "src/lib/prepkit/guide/guides/save-a-resource.ts": () =>
    import("../../lib/prepkit/guide/guides/save-a-resource"),
  "src/lib/prepkit/guide/guides/start-a-practice-session.ts": () =>
    import("../../lib/prepkit/guide/guides/start-a-practice-session"),
  "src/lib/prepkit/guide/guides/study-with-flashcards.ts": () =>
    import("../../lib/prepkit/guide/guides/study-with-flashcards"),
  "src/lib/prepkit/guide/guides/submit-a-resource.ts": () =>
    import("../../lib/prepkit/guide/guides/submit-a-resource"),
  "src/lib/prepkit/guide/guides/track-a-roadmap-step.ts": () =>
    import("../../lib/prepkit/guide/guides/track-a-roadmap-step"),
  "src/lib/prepkit/guide/ids.ts": () => import("../../lib/prepkit/guide/ids"),
  "src/lib/prepkit/guide/launcher-storage.ts": () =>
    import("../../lib/prepkit/guide/launcher-storage"),
  "src/lib/prepkit/guide/layer.ts": () =>
    import("../../lib/prepkit/guide/layer"),
  "src/lib/prepkit/guide/location.ts": () =>
    import("../../lib/prepkit/guide/location"),
  "src/lib/prepkit/guide/next.ts": () => import("../../lib/prepkit/guide/next"),
  "src/lib/prepkit/guide/place.ts": () =>
    import("../../lib/prepkit/guide/place"),
  "src/lib/prepkit/guide/preconditions.ts": () =>
    import("../../lib/prepkit/guide/preconditions"),
  "src/lib/prepkit/guide/rules.ts": () =>
    import("../../lib/prepkit/guide/rules"),
  "src/lib/prepkit/guide/search.ts": () =>
    import("../../lib/prepkit/guide/search"),
  "src/lib/prepkit/guide/storage.ts": () =>
    import("../../lib/prepkit/guide/storage"),
  "src/lib/prepkit/guide/targets.ts": () =>
    import("../../lib/prepkit/guide/targets"),
  "src/lib/prepkit/guide/text.ts": () => import("../../lib/prepkit/guide/text"),
  "src/lib/prepkit/guide/topics.ts": () =>
    import("../../lib/prepkit/guide/topics"),
  "src/lib/prepkit/guide/types.ts": () =>
    import("../../lib/prepkit/guide/types"),
  "src/lib/prepkit/guide/words.ts": () =>
    import("../../lib/prepkit/guide/words"),
  "src/lib/prepkit/operator-format.ts": () =>
    import("../../lib/prepkit/operator-format"),
  "src/server/prepkit/feature-gate.ts": () =>
    import("../../server/prepkit/feature-gate"),
  "src/server/prepkit/guides.ts": () => import("../../server/prepkit/guides"),
  "src/server/prepkit/suspensions.ts": () =>
    import("../../server/prepkit/suspensions"),
  "src/server/trpc/routers/guide.ts": () =>
    import("../../server/trpc/routers/guide"),
  "src/lib/prepkit/moved-paths.ts": () => import("./moved-paths"),
  "src/server/auth/magic-link-token.ts": () =>
    import("../../server/auth/magic-link-token"),
} as const;

describe("PrepKit source manifest", () => {
  it("uses the stable machine product identifier", () => {
    expect(identity.PREPKIT_PRODUCT_ID).toBe("prepkit");
  });

  it("has an explicit test import for every listed production source", () => {
    const manifest = JSON.parse(
      readFileSync(
        path.resolve(process.cwd(), "quality/prepkit-source-manifest.json"),
        "utf8",
      ),
    ) as string[];

    expect(Object.keys(testedPrepKitSources).sort()).toEqual(manifest);
    for (const source of manifest) {
      expect(
        testedPrepKitSources[source as keyof typeof testedPrepKitSources],
      ).toBeDefined();
    }
  });
});
