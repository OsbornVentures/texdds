# Checkout reporting maintenance

`worker.mjs` starts with the Worker downloaded from production on December 3,
2026, then applies the checkout-host and daily-email repair. `import.json`
identifies the observed pre-Git source without claiming a historical attestation.
This is a buildless module. The ignored `ppc-campaign/` folder contains a separate
unreleased rewrite and private data; do not publish it or deploy it for this fix.

The Worker remains restricted to `go.texdds.com`. It reads existing Cloudflare
traffic for successful GETs to `/checkout/pay` on `stg.texdds.com` and
`school.texdds.com`. The same IP across both hosts counts once per Central day.
Redirects, known bots, failed responses and cart/shipping pages do not count.
This retains the live daily-IP method; the unreleased 48-hour filter is not used.
The report cannot establish paid orders, billable courses or ad-caused sales.

The `/insurance-discount/` page inherits the main site's existing Google Tag
Manager loader. When it is the first observed public-site page before a matching
payment-page visit, the existing collector includes it under `other_main_site`
("Other website pages" in the daily email), with the same daily-IP deduplication.
The separate campaign enrollment-click counts cover `go.texdds.com` only. This
does not add insurance-specific click counts, a product breakdown or verified
paid sales to the report.

Corrected completed-day snapshots have measurement version
`dual-host-daily-ip-v2`. Older cached estimates are recalculated only if the
traffic service can supply them. A successful correction retains the original
aggregate under `supersededEstimate`. Failed recovery returns an explicit
incomplete status and does not replace the stored history with zero. Previously
sent emails remain unchanged. Traffic retention limits historical recovery.

The live daily schedule, recipient, existing browser tracking and database schema
are preserved. No test email or past-report resend is part of deployment.
Google Ads totals remain unavailable until that separate data connection works.

## Release

Run `node --test scripts/telemetry.test.mjs` and the static release checks.
Commit, push and wait for the Static handoff workflow. Then run:

```sh
node scripts/deploy_telemetry.mjs
```

The uploader uses the same repository gate as static deployment, reads the exact
committed module, verifies its SHA-256 against the checkout, and checks the
existing Worker and configuration before writing. Cloudflare retains the
existing asset set and bindings. No DNS, route, schedule, staging or school
configuration is written. The resulting deployment and content hashes are
recorded under `docs/deployments/` and must be committed afterward.

Credentials come from the environment or ignored root `.env`; they never belong
in this directory. Operational reports, traffic exports and private previews
remain ignored local files, never public release artifacts.

References: [Cloudflare retained assets](https://developers.cloudflare.com/workers/static-assets/direct-upload/)
and [sampled traffic limitations](https://developers.cloudflare.com/analytics/graphql-api/sampling/).
