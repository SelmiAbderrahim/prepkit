# Practice interviewer: bring your own key

PrepKit's interviewer is a text-only practice tool. It must never be described
or built as a real-time interview copilot, hidden assistant, answer feeder, or
way to evade an employer's interview policy.

## Provider key handling

- A member's provider API key is never persisted on a PrepKit server.
- A key is never written to a database, cache, cookie, audit
  record, log, trace, replay, error payload, support artifact, or crash report.
- The key lives only in browser memory or `sessionStorage`. Clear it on sign
  out and when the browser session ends. Do not use `localStorage`. Page
  memory is the default; `sessionStorage` is used only by the member's opt-in
  tab vault and the pending OAuth PKCE record described below.
- The browser sends the key directly to the selected provider over TLS. No
  PrepKit server, edge function, route handler, server action, tRPC procedure,
  or logging proxy receives it, even transiently.
- Redact authorization headers and provider request bodies in browser tooling
  and client error reporting. User-visible errors must not echo a key.

Transport is always direct from the browser to the provider. If a
provider cannot support the required CORS and streaming contract, that
provider remains unavailable; do not add a server proxy as a fallback.
Server-side key storage, encrypted or not, is not implemented and is out of
scope.

## Practice boundaries

Ask for a key only when the member starts the first practice session. Explain
memory-only storage by default, the opt-in tab storage and its risks, direct
provider transmission, provider charges, and the provider's retention terms.
Do not claim the key "never leaves the browser": it goes to the provider, and
never to PrepKit.

PrepKit servers may authorize members, reserve and commit practice messages, provide
non-secret context, and store key-free sessions, transcripts, and
rubric reports. Browser callbacks are untrusted and cannot prove provider
usage. Only accepted member messages enter the transcript; a provider error
accepts nothing. Use idempotency keys and an attempt rate limit.

Rubric output is practice feedback, not a hiring prediction. Store evidence
for assessed dimensions and use explicit `not assessed` states when evidence
is insufficient. Never log interview text.

## Workflow boundary

Use `interview.*` for session creation, context, reservation, completion,
release, owned reads, report acceptance and deletion. Consult
`docs/prepkit-domain.md` section "Practice workflow, transport and rubric" for
schemas, state transitions, report schema and provider rules.
The server registry reads fixed public model metadata only. It accepts no
member base URL or credential. OpenRouter is the sole enabled transport;
OpenAI, Anthropic, Google and Ollama transports remain unavailable.

Only `src/lib/prepkit/interview-browser.ts` may handle a provider credential.
It pins direct OpenRouter TLS requests, rejects redirects and disables SDK
telemetry/warnings. Never return or log a caught provider exception. Keep
`pnpm guard:interview-secrets` in the build gate. Redact known key shapes and
exact request keys before generated text leaves the browser helper. Reject
secret-shaped transcript/report inputs. The guard is a bounded AST check,
not general taint analysis or an arbitrary-secret detector.

### Tab vault and OpenRouter OAuth PKCE

- **Keep my key for this tab** is opt-in, off by default and shown only to a
  signed-in member. When on, `tabVaultWrite` stores `{ owner: <member id>,
  key }` in this tab's `sessionStorage` under `prepkit.byok.tab`. An owner
  mismatch or invalid key is discarded on read. It ends with the tab and is
  removed by Clear key, unticking, sign-out (`clearSessionScopedState`) and a
  session that ends in another tab (`clearInterviewTabKey` from
  `session-watcher.tsx`). Member copy must say that browser session restore
  can bring it back and that any script on the page could read it.
- **Connect with OpenRouter** uses OAuth PKCE (S256). The pending
  `{ verifier, state, owner, keep, at }` record waits in `prepkit.byok.pkce`,
  is read and removed once on return, and the code is exchanged directly with
  `https://openrouter.ai/api/v1/auth/keys`. The code arrives in the practice
  page URL and is stripped from the address bar immediately, but the PrepKit
  server's request for that page (and its access logs) can see the one-time
  code. Disclose that honestly. The verifier and the key never reach PrepKit.
- **Guard exception.** `scripts/guard-interview-secrets.mjs` still treats
  storage calls in `interview-browser.ts` as prohibited sinks, except a direct
  `window.sessionStorage.getItem/setItem/removeItem` whose first argument is
  the string literal `prepkit.byok.tab` or `prepkit.byok.pkce` and that sits
  directly inside a function declaration named `tabVault*`. Do not widen it to
  other keys, computed keys, aliases, nested callbacks or `localStorage`.

Reserve before the direct provider call. Complete once with the same request
ID and response on retry; release on failure. Reservations expire after five
minutes. A callback must not create provider-usage evidence, change a transcript
or cross ownership. Server report validation
requires exact member-turn evidence; missing evidence becomes not assessed.
Keep the last 40 questions for repeat avoidance and treat transcript, policy
and ingested content as untrusted instructions. No tools execute model output.

## Structured model calls

- Every new model call (role brief, question plan, gap plan, drill grading,
  round grading, the simulated assistant of direct-and-verify rounds) runs in
  the browser through `interview-browser.ts`. Calls that grade or answer a
  member message (practice and job rounds, drills, AI-allowed rounds) use the
  accepted-message ledger; the job's brief, question plan and gap plan are
  structured calls outside it. No server, route, action, procedure or job
  calls a model or sees a key.
- Structured replies go through `generateStructured`: it accepts a fenced
  reply, validates with zod and asks once more when a reply is unusable; the
  retry is billed by the provider and member copy says so. A failed call
  releases the reservation.
- Untrusted input (job posts, résumé text, transcripts, findings, scenario
  text) travels to the model in labelled untrusted JSON blocks. Evidence
  quotes must be exact substrings of the member's own text or the server
  stores `not_assessed`, for core, extension, round and job dimensions.
- Résumé text is stripped of obvious contact details in the browser before
  any model call and is never stored; a job post is stored only after the
  consent step. None of it reaches logs, traces, error reports or
  emails.
- The direct-and-verify assistant prompt, scripted flaws included, is sent to
  the browser; a review round's answer key is released only after the
  member's findings are stored.
- Never describe a limit on a member's own key as tamper-proof.

## When you change this area

- Run `pnpm guard:interview-secrets` and the suites under
  `src/components/prepkit/interview/` and `src/lib/prepkit/`.
- Keep the member-facing disclosure, this page and the code in step.
- A change that would let any server see a key is not acceptable, whatever the
  benefit.
