# ADMOST Global Advertising Network — REST API Specification (v1)

## Base URL
- Production: `https://api.admost.com`
- Development: `http://localhost:4000`

---

## 1. Authentication Endpoints

### 1.1 Register User
- **Method**: `POST`
- **Path**: `/api/v1/auth/register`
- **Access**: Public
- **Request Body**:
```json
{
  "email": "publisher@company.com",
  "password": "SecurePassword123!",
  "fullName": "Alice Smith",
  "companyName": "Acme Apps Ltd",
  "websiteUrl": "https://acmeapps.com",
  "country": "IN",
  "role": "PUBLISHER" // ADVERTISER | PUBLISHER | DEVELOPER
}
```
- **Response** (`201 Created`):
```json
{
  "success": true,
  "data": {
    "user": {
      "id": "c1f7a0b3-1f1c-4b3e-8f2c-1a2b3c4d5e6f",
      "email": "publisher@company.com",
      "fullName": "Alice Smith",
      "companyName": "Acme Apps Ltd",
      "role": "PUBLISHER",
      "verificationStatus": "UNVERIFIED",
      "mfaEnabled": false,
      "createdAt": "2026-11-13T12:00:00.000Z"
    },
    "tokens": {
      "accessToken": "eyJhbGciOi...",
      "refreshToken": "eyJhbGciOi...",
      "expiresIn": 900,
      "tokenType": "Bearer"
    }
  },
  "timestamp": "2026-11-13T12:00:00.000Z"
}
```

---

### 1.2 Login User
- **Method**: `POST`
- **Path**: `/api/v1/auth/login`
- **Access**: Public
- **Request Body**:
```json
{
  "email": "admin@admost.com",
  "password": "MasterPassword123!",
  "mfaCode": "123456" // Optional if MFA challenge flow is used
}
```
- **Response** (When MFA Required):
```json
{
  "success": true,
  "data": {
    "user": { ... },
    "tokens": { "accessToken": "", "refreshToken": "", "expiresIn": 0, "tokenType": "Bearer" },
    "mfaRequired": true,
    "mfaSessionToken": "eyJhbGciOi..."
  },
  "timestamp": "2026-11-13T12:00:00.000Z"
}
```

---

### 1.3 Complete MFA Challenge
- **Method**: `POST`
- **Path**: `/api/v1/auth/mfa/challenge`
- **Access**: Public (requires valid `mfaSessionToken`)
- **Request Body**:
```json
{
  "mfaSessionToken": "eyJhbGciOi...",
  "totpCode": "489201"
}
```

---

### 1.4 Generate API Key
- **Method**: `POST`
- **Path**: `/api/v1/auth/api-keys`
- **Access**: Authenticated (`Bearer <token>`)
- **Request Body**:
```json
{
  "name": "Android Mobile SDK Production",
  "expiresInDays": 90,
  "permissions": ["read", "write", "ad_request"]
}
```
- **Response** (`201 Created`):
```json
{
  "success": true,
  "data": {
    "apiKey": {
      "id": "e8a9b2...",
      "userId": "c1f7a0...",
      "name": "Android Mobile SDK Production",
      "keyPrefix": "adm_pub_8a9b1c",
      "isActive": true,
      "createdAt": "2026-11-13T12:00:00.000Z"
    },
    "rawKey": "adm_pub_8a9b1c2d3e4f5a6b7c8d9e0f" // Only shown once!
  },
  "timestamp": "2026-11-13T12:00:00.000Z"
}
```

---

## 2. Health & Audit Endpoints

### 2.1 System Health
- **Method**: `GET`
- **Path**: `/health`
- **Response** (`200 OK`):
```json
{
  "success": true,
  "data": {
    "status": "healthy",
    "service": "ADMOST Ad Network API",
    "version": "1.0.0",
    "uptimeSeconds": 3482,
    "system": {
      "nodeVersion": "v20.x",
      "memoryRssMb": 68,
      "memoryHeapUsedMb": 38
    },
    "ledger": {
      "integrityValid": true,
      "totalEntriesAudited": 1420
    }
  },
  "timestamp": "2026-11-13T12:00:00.000Z"
}
```
