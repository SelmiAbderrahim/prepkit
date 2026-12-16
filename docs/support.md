# PrepKit support

Members open and read requests at `/[locale]/member/support`. People with the
`moderator` or `admin` role answer them by email; there is no staff page.

## Configuration

All web runtime values are validated in `src/lib/env.ts` and passed through Docker.
Use placeholders from `.env.example`, then rebuild the standalone image after
code changes and apply the reviewed `drizzle/0026_prepkit_support.sql` migration
through the normal deploy.

| Variable | Purpose |
| --- | --- |
| `RESEND_API_KEY` | Existing shared Resend key; support uses the official SDK. Sending-only keys cannot fetch received emails. |
| `SUPPORT_FROM_EMAIL` | `PrepKit Support <support@prepkit.dev>` on the verified sending domain. |
| `SUPPORT_INBOX_EMAIL` | `support@prepkit.dev`, also used for member Reply-To. |
| `RESEND_WEBHOOK_SECRET` | Secret for this webhook endpoint, obtained from Resend. Never reuse another provider's secret. |
| `APP_URL` | Email link base; must have the same origin as `NEXT_PUBLIC_APP_URL`. Defaults to that URL when omitted. |
| `SUPPORT_INBOUND_ENABLED` | `false` by default; enable only after receiving setup. Disabled webhook returns 404. |

Without working sending configuration, ticket writes still succeed and delivery
intent stays pending. Never put credentials or webhook signatures in screenshots,
logs, commits, or support messages used as test fixtures.

## Enable Resend receiving

Sending verification does not enable receiving. On 2026-10-02, the public DNS
lookup for prepkit.dev returned no MX records. Listing Resend domains with the
available key returned 403, so receiving configuration was not verified.

1. In Resend, open Domains → prepkit.dev and enable Receiving.
2. Add the exact receiving MX record shown by that dashboard. Wait until Resend
   reports it verified. Do not guess the MX hostname or priority.
3. If another provider handles this domain, preserve its MX records. Configure
   forwarding for the support mailbox to a Resend receiving address or use a
   receiving subdomain. Do not add competing root MX records blindly.
4. Register `{APP_URL}/api/webhooks/resend` in Resend Webhooks and subscribe to
   `email.received`. Copy the endpoint's signing secret into
   `RESEND_WEBHOOK_SECRET` and use a key that can retrieve received emails.
5. Set `SUPPORT_INBOUND_ENABLED=true` and restart with the validated configuration.
6. Send a genuine reply to a confirmation and verify it appears once in the
   correct thread after maintenance runs. Verify actual RFC Message-ID
   preservation and threading in the mail clients you use.

The handler verifies the raw body using `resend.webhooks.verify()` and Svix
headers, commits an idempotent receipt, then acknowledges it. Maintenance calls
`resend.emails.receiving.get(email_id)` to retrieve text, HTML and headers.
Provider authentication is read from the API's separate `authentication` object;
mail-supplied Authentication-Results headers never grant member/staff authority.
The SDK's response typing currently omits this documented field, so runtime
validation handles it explicitly. Missing or failed aligned authentication,
including forwarding that loses evidence, sends the request to staff-only triage.

Official references: [receiving content](https://resend.com/docs/dashboard/receiving/get-email-content),
[received email response](https://resend.com/docs/api-reference/emails/retrieve-received-email),
[signature verification](https://resend.com/docs/webhooks/verify-webhooks-requests),
[receiving domains](https://resend.com/docs/dashboard/receiving/custom-domains),
and [threading](https://resend.com/docs/dashboard/receiving/reply-to-emails).

## Staff email replies

Inbox notifications use the member's email as Reply-To, as requested. Staff
replying in an email client must CC support so that the reply is ingested.
Confirmation and staff-reply
emails to members use the support inbox as Reply-To.

Automatic messages, our own outbound mail, wrong recipients and empty extracted
replies are ignored. Unknown senders receive a separate unowned triage request.
A closed thread receives a new request with an audit link to its predecessor. Threads
render escaped plain text; inbound HTML is converted to inert text.

## Maintenance and retries

Run `pnpm support:maintenance` through the existing operator-script runner with
validated support configuration. This command skips unrelated web-auth environment
requirements and validates its own database, mail, URL and receiving settings. It processes received-email receipts, sends
pending deliveries, and closes resolved/awaiting-member requests with no message
activity for 14 days. A status edit does not reset inactivity.

Run it every five minutes. The production Compose file has a one-shot
`support-maintenance` service for this, built from the `support-worker` target:

```bash
docker compose -f docker/compose/docker-compose.prod.yml --env-file .env --profile tools build support-maintenance
docker compose -f docker/compose/docker-compose.prod.yml --env-file .env --profile tools run --rm --no-deps support-maintenance
```

With systemd, copy the service and timer from `docker/systemd/` to
`/etc/systemd/system/`, set `WorkingDirectory` to your checkout, run
`systemctl daemon-reload` and enable `prepkit-support-maintenance.timer`. Runs do
not overlap. Use one scheduler per database, and rebuild the worker whenever
support code changes.

The production Compose file forwards support settings to both web and worker.
Restart the web container after changing a credential or inbound flag; each job
loads the current environment file when it starts. Receiving remains disabled
until valid credentials, a verified receiving MX record, and the webhook signing
secret are installed. A missing MX record means direct email to the support
address cannot yet be received.

Row claims prevent competing workers from sending the same due delivery; provider
idempotency keys remain stable across retries. Successful delivery records are
retained. Resend's idempotency window is 24 hours; uncertain attempts older than
23 hours are marked failed for manual reconciliation rather than risking a
second email. Check Resend delivery history before resetting a failed delivery's
state/attempt time. Never recreate tickets or messages to retry email.

## Local verification

Use `make test-infra` and a disposable `TEST_DATABASE_URL`. Support tests include
`src/lib/prepkit/support.test.ts`, `src/server/prepkit/support`,
`src/server/email/support.test.ts`, `src/app/api/webhooks/resend/route.test.ts`,
`src/server/trpc/routers/support.test.ts`, and `src/components/prepkit/support`.
Run them with Vitest, then run lint, typecheck and locale parity/reference checks.
`e2e/prepkit-support.spec.ts` exercises the member flow, the foreign-ticket 404
and English/Arabic accessibility against an isolated E2E build.

For a live local receiving drill, expose the Docker web service through a TLS
webhook tunnel. Register the tunnel's `/api/webhooks/resend` URL in Resend with its
own signing secret, enable receiving, send a reply using a test member account,
and run maintenance. Resend dashboard replay should leave one message. An unsigned
curl POST must return 400. Use synthetic message bodies; do not publish raw signed
payloads. Mocks prove application behavior, not real provider delivery.

## Remaining review

- Support controls, errors and member emails have eight-locale parity.
  All keys are present; source messages stay in their original language.
- TODO: Attachments need storage and an upload policy.
- Real domain receiving, delivery, forwarding authentication and custom Message-ID
  preservation need the operator drill above before being claimed verified.
