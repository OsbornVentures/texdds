# Changelog

Dates use America/Chicago. Entries before November 23, 2026 are imported from
local release records and the site's existing public OKF log. They are not
historical Git commits or retroactive build attestations.

## 2026-12-07 — Insurance discount course page

- Added the $15 insurance discount landing page with insurer-first guidance,
  the school-certificate distinction, a responsive course comparison and ten
  matching visible/structured FAQs. The course is not TDLR-approved and cannot
  be used to dismiss a ticket.
- Linked the homepage insurance card and Courses details to the new page;
  retained the existing purchase button and used the current migrated checkout
  destination for the new enrollment links.
- Corrected the Resources insurance answer and synchronized its structured
  data and FAQ exports. Updated insurance offer metadata, operator-attested
  source records, OKF concept/FAQ exports and discovery mirrors.
- Preserved public course entity IDs and offer URLs; limited the new checkout
  exception to the insurance landing page's $15 enrollment links. Added release
  checks for that boundary and for visible/schema/export consistency.
- Verified compatibility with the current LMS checkout and existing tracking
  pipeline, including an insurance landing-to-payment reporting regression.
  The report retains its existing Other website pages category for this route.
- Updated affected page dates, sitemap, public maintenance log and static-file
  hashes.
- Deployed exact source `124895e` as `83b8d5d3-397a-4a5b-b557-354cb3dbaefd`
  after signed-package verification and passing CI. All 114 uploaded/reused
  asset manifest entries matched; all 35 changed public URLs, canonical and
  preview indexing headers, redirects, live schema/OKF and page layout passed
  verification. Recorded package hashes and results in `docs/deployments/`.

## 2026-12-03 — Catalog and fragment audit

- Verified 272 live catalog links across 35 pages, all four selected checkout
  products/prices, both PPC checkout routes and the returning-student login.
- Audited 1,056 internal fragment links across 37 live HTML pages. Course
  fragments were correct; repaired the one stale homepage license-verification
  fragment to the existing Resources provider-license section.
- Added HTML fragment validation, including same-page and percent-encoded
  anchors, so missing section targets fail the static release checks.
- Preserved catalog exports, prices, source claims and portal configuration.
  Updated the homepage schema date, sitemap date and public maintenance log.
- Deployed source `9ce6e86` as `4d3c96ae-cc23-458a-9049-205cbc9ace12`
  after signed-package verification and passing CI. The post-deployment audit
  found no broken internal fragments; all catalog, checkout and login checks
  passed. Recorded package hashes and results in `docs/deployments/`.

## 2026-12-03 — Checkout migration and readable daily emails

- Pointed the four Courses purchase buttons and the go-page course/bundle
  redirects directly to the verified school.texdds.com product endpoints.
  Public course fragments, prices and returning-student login links are unchanged.
- Imported the running reporting Worker into a narrowly allowlisted telemetry
  directory. The ignored local PPC rewrite remains outside this release.
- Read payment-page traffic from both old and new checkout hosts, deduplicating
  daily internet addresses across hosts and excluding redirects and known bots.
- Versioned corrected estimates; preserve the prior cached aggregate when
  recovery succeeds and mark unrecoverable historical data as incomplete.
  Already delivered emails and reported school totals are not rewritten.
- Reworded the existing daily email in plain English, distinguishing checkout
  activity from paid sales and disconnected advertising data from zero spend.
- Added focused telemetry regression checks and a repository-gated Worker
  uploader that retains existing assets, bindings, routes and schedules.
- No staging/LMS configuration, database schema, campaign settings or ad budgets
  are changed. Production application and verification are recorded separately.
- Applied and verified the reporting Worker from `d4398e2`; deployment
  `72c4af10-7560-4bd6-b867-18ce42b0e6dd`. Existing bindings, routes, schedule and
  landing assets were retained.
- Restored recoverable cached checkout estimates, preserving the original
  aggregates, sent-email history and school totals. No test or replacement
  email was sent. Operational traffic data remains private.
- Made upload verification tolerate observed edge propagation and hash the
  committed configuration bytes consistently across Windows and Linux.
- Deployed the verified static package from `e16195e`; production deployment
  `d88ad620-a8b6-4c87-8899-16e3568d983d`. The signed package, deployed asset
  manifest, four live purchase links, preserved course fragments, page dates
  and canonical redirect passed verification. Both deployment receipts include
  source commits and package hashes under `docs/deployments/`.
- Corrected the deployment-entry text encoding and recorded the static receipt
  added in `559e0fc`; no further production bytes changed.

## 2026-11-23 — Public static handoff (v1.0.0)

- Imported the current production static website: 113 files, including 111
  assets and two Cloudflare configuration files; 36 HTML pages and all media,
  knowledge exports, discovery files, sitemap and redirects.
- Verified every deployed asset against the current Cloudflare production
  manifest, with no differing, missing or extra static assets.
- Imported the public content log, page-date history and selected local
  deployment/verification records with original-file SHA-256 hashes.
- Added a restrictive public-file `.gitignore`, byte-preserving Git attributes,
  static validation, deterministic release ZIPs and per-file checksums.
- Made manifest path ordering explicitly case-sensitive so Windows imports and
  Linux CI agree on mixed-case asset names without changing website bytes.
- Added GitHub Actions build provenance covering the handoff, static ZIP,
  release metadata and changelog; tagged releases publish downloadable assets.
- Established repository-first changes and a deployment guard requiring clean,
  pushed `main`, passing attested CI and matching file hashes. Added hosting and
  handoff instructions, including the separate student portal dependency.
- No production deployment or customer-facing content change in this release.

## 2026-10-30 — Course comparison link visibility (imported)

- Made linked course names inherit the comparison table header color so the
  text remains visible. Preserved comparison content, schema and purchase links.
- Local production verification recorded one changed asset,
  `/courses/index.html`, and no removals. Deployment:
  `0e480199-802e-494e-bb44-7eeb2ab2c4d6`.
- Evidence: [verification](docs/history/imported/2026-10-30-verification.json).

## 2026-10-22 — October website updates (imported)

- Added the About page, updated the homepage and course comparison/FAQs, and
  expanded city-page titles, introductory content and related links.
- Updated separate review-platform snapshots, page dates, breadcrumbs, schema
  logo, court identifiers and relationships while preserving the source graph.
- Added the branded 404 page, revised legacy redirects and preview indexing
  headers, and limited the customer sitemap to 33 canonical pages.
- Retained the delayed analytics loader. Paid-checkout acceptance, analytics
  account changes and warning-free Search Console acceptance were not claimed
  complete by the prior release records. These remain outside this import.
- Deployment: `c65a9dd1-45a2-4620-9f75-8c0985556a10`.
- Evidence: [deployment](docs/history/imported/2026-10-22-deployment.json),
  [QA](docs/history/imported/2026-10-22-qa-results.json),
  [existing public log](texddssitefull/okf/log.md).

## 2026-10-02 — September copy and schema updates (imported)

- Updated page titles, brand copy, FAQs, review labeling and source records.
- Verified and labeled the San Angelo Google rating snapshot; preserved
  separate review platforms and omitted AggregateRating structured data.
- Preserved course and portal destinations and existing locality details.
- Deployment: `96d76ec9-1613-4552-ae26-0c23f7d5c47b`.
- Evidence: [deployment](docs/history/imported/2026-10-02-deployment.json),
  [QA](docs/history/imported/2026-10-02-qa-results.json),
  [existing public log](texddssitefull/okf/log.md).

## 2026-08-14 — Static website and knowledge bundle (imported)

- Generated customer pages, Terms, locality guidance and the OKF v0.2 public
  knowledge bundle with source ledger, offers, FAQs and discovery exports.
- Added canonical host handling and linked public course-anchor targets.
- The dated public log also records August 12 Waco-area research integration.
- Evidence: [existing public log](texddssitefull/okf/log.md).
