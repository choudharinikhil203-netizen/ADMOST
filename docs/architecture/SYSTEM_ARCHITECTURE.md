# ADMOST Global Advertising Network — System Architecture Specification

## 1. Executive Overview

ADMOST is an independent global advertising network connecting advertisers directly with Android app developers and website publishers. Built on a modular monolith architecture, ADMOST eliminates third-party black-box mediation intermediaries and guarantees transparency through cryptographically hash-chained financial ledger accounting and real-time fraud mitigation.

### Core Principles
1. **Zero Fake Metrics**: No synthetic impressions, clicks, fake balances, or simulated revenue. Every dollar credited to a publisher is backed by audited ad impressions funded by an advertiser.
2. **Double-Entry Cryptographic Ledger**: Every financial transaction (deposits, ad spends, publisher rev shares, platform commissions, payouts) is recorded in an immutable hash-chained ledger using SHA-256 block hashing.
3. **Privacy by Design**: Fully compliant with India DPDP Act 2023, GDPR, and US State Privacy Laws. No collection of precise geolocation, contacts, or unnecessary device identifiers. Personalized ads are strictly forbidden on child-directed applications.
4. **Independent Delivery Engine**: High-throughput internal ad server delivering Banner, Interstitial, Rewarded Video, and Native Ads without requiring external SSP/DSP dependencies.

---

## 2. Monorepo Architecture

```
admost/
  apps/
    advertiser-dashboard/   # Next.js 14 - Campaign creation, budgeting, targeting, creative review
    publisher-dashboard/    # Next.js 14 - App & ad unit registration, eCPM, finalized earnings
    admin-dashboard/        # Next.js 14 - Privileged ops, MFA challenge, app & campaign review, ledger audit
    developer-portal/       # Next.js 14 - Android SDK documentation, sample code, API keys
    api-server/             # NestJS Modular Monolith - Core REST API, Auth, Ad Server, Ledger
    android-demo/           # Demo workspace
  packages/
    shared-types/           # Common TypeScript interfaces, DTOs, Enums, API definitions
    shared-ui/              # Dark/light AdTech design system, buttons, cards, layout, badges
  sdk/
    android/
      admost-sdk/           # Kotlin Android Gradle Library (com.admost.sdk)
      demo-app/             # Kotlin sample Android app showcasing Banner, Interstitial, Rewarded, Native
  infrastructure/
    docker/                 # Docker Compose, PostgreSQL 16, Redis 7, MinIO S3
    database/               # Schema SQL, migrations, seed data
    deployment/             # Production deployment scripts & configs
  docs/
    architecture/           # Architecture diagrams, security specifications, ledger design
    api/                    # REST API specifications and OpenAPI docs
    sdk/                    # Android SDK integration guides
    privacy/                # DPDP Act, GDPR, COPPA compliance matrices
```

---

## 3. Security & Access Control Model

### Role-Based Access Control (RBAC)
| Role | Capabilities | MFA Requirement |
|---|---|---|
| `ADMIN` | Manage all accounts, approve apps/campaigns, adjust floors/rev share, audit ledger, suspend accounts | **Mandatory MFA (TOTP / Hardware)** |
| `ADVERTISER` | Create campaigns, upload creatives, fund balance, configure targeting & budget caps | Optional MFA |
| `PUBLISHER` | Register apps (Play Store or sideloaded APKs), create ad units, view earnings, request payouts | Optional MFA |
| `DEVELOPER` | Access SDK docs, test mode configurations, generate API keys | Optional MFA |

### Cryptographic Token Security
- **Ad Event Tokens**: Issued when an ad is chosen in an auction. Signed with HMAC-SHA256 containing `adId`, `campaignId`, `adUnitId`, `clearingPrice`, `ipHash`, and a unique single-use `nonce` with a 15-minute expiration.
- **Replay Protection**: The event processor checks the token's nonce against an in-memory/Redis Bloom filter or hash table to ensure impressions and clicks cannot be replayed.

---

## 4. Cryptographic Immutable Ledger Specification

All financial entries adhere to double-entry bookkeeping:
$$\sum \text{Debits} = \sum \text{Credits}$$

Each ledger block $B_i$ contains:
- $H_{i-1}$: SHA-256 hash of previous block $B_{i-1}$
- Transaction ID, Account ID, Entry Type (`DEBIT` or `CREDIT`), Amount (USD)
- Reference ID (e.g., `IMPRESSION_EVENT_ID`), Description, ISO Timestamp
- Current Block Hash:
  $$H_i = \text{SHA256}(H_{i-1} \parallel \text{TxID} \parallel \text{AccID} \parallel \text{Amount} \parallel \text{Type} \parallel \text{RefID} \parallel \text{Timestamp})$$

Any modification to historical transactions alters the hash chain, triggering instant alerts in the Admin Console.

---

## 5. Economic Distribution Model

For every \$1.00 spent by an advertiser on verified ad delivery:
- **Publisher Share**: \$0.70 (70% standard rev share credited to Publisher account)
- **ADMOST Platform Fee**: \$0.30 (30% platform commission credited to Platform Revenue account)

Floor CPM enforcement guarantees that publishers are never served ads paying below their specified threshold.
