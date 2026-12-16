# Security policy

## Supported versions

PrepKit is before 1.0. Security fixes go to the latest release and to `main`.
Older versions get no backports.

## Report a vulnerability

Please do not open a public issue. Use GitHub's private reporting:
**Security → Report a vulnerability** in this repository
([direct link](https://github.com/SelmiAbderrahim/prepkit/security/advisories/new)).

Include the affected version or commit, the impact, the steps to reproduce and a
minimal proof of concept. Remove tokens, provider keys, transcripts and personal
data first.

We aim to answer within seven days, agree on a disclosure date with you, and
credit you if you want. There is no bug bounty.

To report a problem with a site that someone else runs, contact its operator. A
configured install publishes a contact at `/.well-known/security.txt`.

## What matters most

- Access to another member's data, or gaining a role
- Forged or replayed webhooks
- Any path that sends a member's AI provider key to a PrepKit server, log or
  error report
- Leaked submission tokens or sign-in links
- Server-side request forgery in ingestion or link checks
- Script injection

## Test responsibly

Use your own install and your own accounts. Do not run denial-of-service tests,
social engineering, mass scraping or anything destructive against a public site.
