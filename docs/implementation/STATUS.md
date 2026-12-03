# QORVYNTARA ADS implementation status

Updated 2026-11-26.

## Working in this development build

- Advertiser, publisher, admin, and developer APIs use authenticated accounts; dashboards no longer substitute demo accounts or sample metrics when requests fail.
- Public registration only accepts advertiser, publisher, or developer roles; admin role assignment is not available through the registration endpoint.
- Authenticated users can export their account data, and erasure requests are persisted with a reference ID for compliance processing.
- Admins can list and complete pending erasure requests; completion anonymizes the account, revokes its API keys, removes profile/website PII, and retains non-PII ledger/audit history.
- Advertisers can create campaigns with budgets, targeting, creatives, and review status, and see recorded campaign metrics.
- Publishers can register Android and iOS inventory, create ad units, see recorded earnings, and register websites with DNS TXT ownership challenges. Website and profile records now follow the database's loaded state and persist after writes.
- A browser SDK can request and render image banners, interstitials, native cards, and rewarded videos. Reward callbacks wait for server completion verification. Website requests require a verified website record and an Origin hostname that matches the registered domain.
- SDK ad requests require an active publisher API key, and the server rejects keys that do not belong to the requested app's publisher account.
- Successful API-key authentication records `lastUsedAt`, giving publishers and admins visibility into active integration keys.
- Browser delivery CORS permits the SDK authentication and version headers only on the public ad-request route; verified Origin checks continue to protect WEB inventory.
- Admins can review apps and campaigns, inspect recorded fraud alerts, and see ledger integrity results.
- Production ad requests cannot disable required test mode. Test inventory is separated from paid delivery.
- API routes use grouped rate limits for auth, uploads, ad delivery, events, and general requests. Redis provides atomic shared counters when enabled; local development falls back to per-process counters.
- Production startup validates HTTPS, PostgreSQL, Redis, S3 credentials, and non-development secrets before NestJS creates the application.
- `/metrics` exposes Prometheus-compatible real operational counters and ledger integrity for deployment monitoring.
- The Docker Compose development stack uses PostgreSQL to persist the single-writer application state snapshot and refuses a second API instance against that state store.
- A valid paid ad event, advertiser debit, publisher/platform credits, and campaign spend are persisted together as one snapshot write; a failed write restores the in-memory state. This is a development snapshot guarantee, not a substitute for production database transactions.
- Payout requests now reserve publisher funds and payout rejections release them in one atomic snapshot write; payout completion remains disabled until an external payment provider confirms settlement. The reserve/release path has a regression test.
- CPM/CPC/CPV auction comparisons use observed network results. CPC/CPV campaigns do not serve until enough real event history exists to calculate a rate.
- Advertisers can set optional campaign impression caps and a rolling window. Delivery checks recorded non-test impressions using a server-derived IP hash; no device fingerprint is used, and people sharing an IP share the cap.
- Creative and landing URLs are constrained to HTTP(S); OpenRTB/VAST markup escapes creative values, and click tracking validates redirect destinations.
- Advertisers can upload PNG, JPEG, WebP, GIF, or MP4 creative files up to 20 MB from the campaign form. The API checks file signatures, stores files on local disk or an S3-compatible bucket, and serves them with fixed content types; campaign format and creative MIME type must match.
- Rewarded Android ads play the creative video and call the server completion endpoint; the SDK only reports a reward after the server confirms completion.
- An Android SDK source module now provides initialization, authenticated ad requests, response caching, test-mode requests, and main-thread callbacks for host-app rendering.
- An iOS Swift Package source module provides authenticated async ad requests, response caching, and test-mode configuration for host-app rendering.
- A Unity SDK source module provides UnityWebRequest delivery, test-mode requests, response caching, and coroutine callbacks for host-app rendering.
- A Flutter Dart package source module provides authenticated HTTP delivery, test-mode requests, response caching, and disposable mobile HTTP resources.
- Advertiser deposits and publisher payout completion return a service-unavailable response until a payment provider can verify them.

## Still required before production

- The development API stores its application state as one PostgreSQL JSONB snapshot and takes a single-writer advisory lock. Ad event settlement is one snapshot write, but other domain operations and payment flows are not backed by normalized transactional repositories; production startup remains blocked.
- Frequency caps reserve an atomic Redis counter during ad issuance when Redis is enabled; local development uses the existing process-local limiter or recorded-impression fallback. Production still needs Redis authentication/TLS and monitoring.
- Shared API rate limiting depends on reachable Redis. Use Redis with production authentication and TLS; process-local fallback is only suitable for development or a single process.
- The npm install audit reported 11 dependency vulnerabilities (5 moderate, 6 high); package-level triage and remediation are still required.
- Payment provider integrations, verified deposits, payout settlement, and invoices are not connected.
- Creative uploads can use the S3-compatible MinIO service in the Docker setup or local disk in development. Production deployments still need malware scanning, CDN configuration, durable bucket policies, and deployment-specific public API URLs.
- The JavaScript SDK supports all four web formats; Android, iOS, Unity, and Flutter SDK source modules still need platform build, emulator, and device verification.
- External mediation providers are not connected. No provider is presented as active.
- Non-test impressions and clicks now pass the bot user-agent rule before billing; more than 10 clicks per minute per hashed IP is blocked and alerted. Click counters are process-local, and the rules are heuristics rather than production-grade fraud protection.
- Country targeting accepts only a two-letter country value signed by a configured trusted edge. Requests without a resolved country, including unsigned or spoofed headers, are marked `ZZ` and do not match country-targeted campaigns.
- GDPR/DPDP/COPPA consent handling, verified identity before public erasure, retention-policy review, and production security review still need completion.
- The dashboards cover the main review and setup flows, but several secondary navigation destinations from the original specification still need implementation.

## Verification

- API, shared types, shared UI, and web SDK TypeScript builds passed.
- Advertiser, publisher, admin, and developer dashboard TypeScript checks passed.
- Docker Compose YAML parsed successfully and contains the expected API, PostgreSQL, Redis, and MinIO services.
- Backend suite: 14 suites and 80 tests passed before the privacy route additions; updated auth integration and database suites pass 15 tests, covering export, persisted erasure requests, admin anonymization, and payout reserve/release. Ad-server/rate-limit suites pass 8 tests covering caps and rate limits. PostgreSQL adapter tests use a mocked client; live PostgreSQL, Redis, and MinIO services have not been exercised.
- Docker Compose could not be started on this machine because Docker is not installed.
- Full Next.js production build is blocked because the local `@next/swc-win32-x64-msvc` compiler binary is missing.
- Android SDK compilation is unverified: the installed Gradle requires Java 17, while this machine only has Java 8.
