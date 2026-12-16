import { createCallerFactory, createTRPCRouter } from "./init";
import { accountRouter } from "./routers/account";
import { companyChangesRouter } from "./routers/company-changes";
import { companyQuestionsRouter } from "./routers/company-questions";
import { drillsRouter } from "./routers/drills";
import { flashcardsRouter } from "./routers/flashcards";
import { growthRouter } from "./routers/growth";
import { guideRouter } from "./routers/guide";
import { interviewRouter } from "./routers/interview";
import { jobsRouter } from "./routers/jobs";
import { legalReportsRouter } from "./routers/legal-reports";
import { listingsRouter } from "./routers/listings";
import { membersRouter } from "./routers/members";
import { registriesRouter } from "./routers/registries";
import { roadmapsRouter } from "./routers/roadmaps";
import { roundsRouter } from "./routers/rounds";
import { submissionsRouter } from "./routers/submissions";
import { supportRouter } from "./routers/support";

/** Every procedure served on `/api/trpc` and to Server Components. */
export const prepkitRouters = {
  support: supportRouter,
  legalReports: legalReportsRouter,
  interview: interviewRouter,
  companyChanges: companyChangesRouter,
  drills: drillsRouter,
  flashcards: flashcardsRouter,
  rounds: roundsRouter,
  jobs: jobsRouter,
  registries: registriesRouter,
  roadmaps: roadmapsRouter,
  members: membersRouter,
  account: accountRouter,
  listings: listingsRouter,
  companyQuestions: companyQuestionsRouter,
  submissions: submissionsRouter,
  growth: growthRouter,
  // Prompt 71 P7: "Guide me" preferences.
  guide: guideRouter,
};

export const appRouter = createTRPCRouter(prepkitRouters);

export type AppRouter = typeof appRouter;

export const createCaller = createCallerFactory(appRouter);
