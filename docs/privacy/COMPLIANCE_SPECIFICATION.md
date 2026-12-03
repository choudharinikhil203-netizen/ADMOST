# ADMOST Privacy by Design & Global Compliance Specification

## 1. Regulatory Frameworks

ADMOST operates strictly under the legal frameworks of:
1. **India Digital Personal Data Protection Act (DPDP Act 2023)** & applicable rules
2. **European Union General Data Protection Regulation (GDPR)** & ePrivacy Directive
3. **United States Privacy Regulations**: COPPA, CCPA/CPRA, Virginia VCDPA, Colorado CPA

---

## 2. Core Privacy Guarantees

### Zero Unnecessary Device Collection
- **NO Precise Location**: ADMOST ad server resolves coarse country/region at the edge via MaxMind/GeoIP databases. Raw GPS latitude and longitude are never requested or stored.
- **NO Contact Book, Files, or Microphone Access**: The ADMOST Kotlin SDK requests only `android.permission.INTERNET` and `android.permission.ACCESS_NETWORK_STATE`.
- **IP Address Anonymization**: IP addresses are immediately hashed using HMAC-SHA256 with a daily rotating salt before any persistence in `ad_events`. Raw IP addresses are discarded in memory.

### Children's Privacy (COPPA & DPDP Section 9)
- If an app or ad request specifies `coppaChildDirected: true`, behavioral profiling and tracking are completely disabled.
- Only contextual ads based on content category (e.g. `GAMES_CASUAL`) are eligible.
- No unique persistent identifiers or personalized targeting cookies are returned.

### India DPDP Act Compliance
- **Notice & Consent**: Publishers provide clear notice before ad initialization.
- **Data Principal Rights**: Right to access, correct, and erase data (`/api/v1/privacy/erasure-request`).
- **Data Minimization**: Ad request tokens store only ephemeral transaction parameters necessary for billing reconciliation.
