/**
 * Live Infrastructure Integration Verification Script
 * Runs against real PostgreSQL 16, Redis 7, MinIO, ClamAV, and ADMOST API containers.
 * No mocked databases or simulated providers are used.
 */
import assert from 'node:assert/strict';
import net from 'node:net';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { Pool } = require('../../node_modules/pg');
const { createClient } = require('../../node_modules/redis');

const API_URL = (process.env.API_URL || 'http://localhost:4000').replace(/\/+$/, '');
const API_URL_2 = (process.env.API_URL_2 || API_URL).replace(/\/+$/, '');
const DATABASE_URL = process.env.DATABASE_URL || 'postgresql://admost_user:admost_local_dev_password@localhost:5432/admost_db';
const REDIS_URL = process.env.REDIS_URL || 'redis://localhost:6379';

const VALID_PNG = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
  0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4,
  0x89, 0x00, 0x00, 0x00, 0x0a, 0x49, 0x44, 0x41,
  0x54, 0x78, 0x9c, 0x63, 0x00, 0x01, 0x00, 0x00,
  0x05, 0x00, 0x01, 0x0d, 0x0a, 0x2d, 0xb4, 0x00,
  0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae,
  0x42, 0x60, 0x82,
]);

async function jsonRequest(url, options = {}) {
  const res = await fetch(url, options);
  const text = await res.text();
  let body = null;
  try { body = JSON.parse(text); } catch { body = text; }
  return { status: res.status, headers: res.headers, body };
}

async function run() {
  console.log('1. Checking PostgreSQL 16 schema & migrations 001-005...');
  const pool = new Pool({ connectionString: DATABASE_URL });
  const tablesRes = await pool.query(
    `SELECT tablename FROM pg_tables WHERE schemaname = 'public'`,
  );
  const tables = new Set(tablesRes.rows.map(r => r.tablename));
  for (const required of [
    'users', 'api_keys', 'apps', 'ad_units', 'campaigns', 'creatives',
    'financial_accounts', 'ledger_entries', 'payout_requests', 'ad_events',
    'fraud_alerts', 'audit_logs', 'privacy_requests', 'advertiser_profiles',
    'publisher_profiles', 'websites', 'verification_events', 'mediation_configs',
  ]) {
    assert.ok(tables.has(required), `Missing normalized PostgreSQL table: ${required}`);
  }

  console.log('2. Verifying PostgreSQL transaction rollback...');
  const txClient = await pool.connect();
  try {
    await txClient.query('BEGIN');
    await txClient.query(
      `INSERT INTO privacy_requests (id, email, reason, status) VALUES (gen_random_uuid(), 'rollback-test@example.test', 'tx test', 'PENDING')`,
    );
    await txClient.query('ROLLBACK');
    const check = await pool.query(`SELECT COUNT(*)::int AS cnt FROM privacy_requests WHERE email = 'rollback-test@example.test'`);
    assert.equal(check.rows[0].cnt, 0, 'Rolled back row must not persist');
  } finally {
    txClient.release();
  }

  console.log('3. Checking Redis 7 connectivity...');
  const redis = createClient({ url: REDIS_URL });
  await redis.connect();
  const pong = await redis.ping();
  assert.equal(pong, 'PONG');
  await redis.quit();

  console.log('4. Checking API /health and Prometheus /metrics...');
  const health = await jsonRequest(`${API_URL}/health`);
  assert.equal(health.status, 200);
  assert.equal(health.body.data.ledger.integrityValid, true);

  console.log('5. Registering Publisher & Advertiser and testing multi-instance PostgreSQL consistency...');
  const suffix = Date.now();
  const pubEmail = `live-pub-${suffix}@example.test`;
  const advEmail = `live-adv-${suffix}@example.test`;

  const pubReg = await jsonRequest(`${API_URL}/api/v1/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: pubEmail,
      password: 'LivePassword123!',
      fullName: 'Live Publisher',
      country: 'IN',
      role: 'PUBLISHER',
    }),
  });
  assert.equal(pubReg.status, 201);
  const pubToken = pubReg.body.data.tokens.accessToken;

  // Verify user is immediately visible via Instance 2 (or API_URL_2)
  const pubMe = await jsonRequest(`${API_URL_2}/api/v1/auth/me`, {
    headers: { Authorization: `Bearer ${pubToken}` },
  });
  assert.equal(pubMe.status, 200);
  assert.equal(pubMe.body.data.email, pubEmail);

  console.log('6. Testing Publisher App, AdUnit, and persistent Mediation Config...');
  const appRes = await jsonRequest(`${API_URL}/api/v1/publisher/apps`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${pubToken}` },
    body: JSON.stringify({
      name: 'Live Test App',
      bundleId: `com.admost.live${suffix}`,
      platform: 'ANDROID',
    }),
  });
  assert.equal(appRes.status, 201);
  const appId = appRes.body.data.id;

  const unitRes = await jsonRequest(`${API_URL}/api/v1/publisher/apps/${appId}/ad-units`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${pubToken}` },
    body: JSON.stringify({
      name: 'Live Banner',
      format: 'BANNER',
      floorCpm: 0.5,
    }),
  });
  assert.equal(unitRes.status, 201);
  const adUnitId = unitRes.body.data.id;

  const medRes = await jsonRequest(`${API_URL}/api/v1/mediation/configs`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${pubToken}` },
    body: JSON.stringify({
      adUnitId,
      provider: 'APPLOVIN_MAX',
      placementId: 'live-max-zone',
      ecpmFloor: 2.5,
    }),
  });
  assert.equal(medRes.status, 201);

  const medList = await jsonRequest(`${API_URL_2}/api/v1/mediation/configs?adUnitId=${adUnitId}`, {
    headers: { Authorization: `Bearer ${pubToken}` },
  });
  assert.equal(medList.status, 200);
  assert.equal(medList.body.data.length, 1);

  console.log('7. Testing MinIO object storage + ClamAV malware scan...');
  const advReg = await jsonRequest(`${API_URL}/api/v1/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: advEmail,
      password: 'LivePassword123!',
      fullName: 'Live Advertiser',
      country: 'US',
      role: 'ADVERTISER',
    }),
  });
  assert.equal(advReg.status, 201);
  const advToken = advReg.body.data.tokens.accessToken;

  const form = new FormData();
  form.append('file', new Blob([VALID_PNG], { type: 'image/png' }), 'pixel.png');
  const uploadRes = await fetch(`${API_URL}/api/v1/creatives/assets`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${advToken}` },
    body: form,
  });
  assert.equal(uploadRes.status, 201);
  const uploadJson = await uploadRes.json();
  const assetUrl = uploadJson.data.assetUrl;
  assert.ok(assetUrl.includes('/api/v1/creatives/assets/'));

  const fetchAsset = await fetch(assetUrl);
  assert.equal(fetchAsset.status, 200);
  assert.equal(fetchAsset.headers.get('content-type'), 'image/png');

  // Embedded active script payload in PNG must be rejected with 400
  const scriptPng = Buffer.concat([
    VALID_PNG,
    Buffer.from('<script>alert(1)</script>'),
  ]);
  const scriptForm = new FormData();
  scriptForm.append('file', new Blob([scriptPng], { type: 'image/png' }), 'script.png');
  const scriptRes = await fetch(`${API_URL}/api/v1/creatives/assets`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${advToken}` },
    body: scriptForm,
  });
  assert.equal(scriptRes.status, 400, 'API must reject embedded active script content');

  // Verify live ClamAV daemon detects EICAR signature via zINSTREAM (ClamAV only matches EICAR at offset 0)
  const clamHost = process.env.CLAMAV_HOST || '127.0.0.1';
  const clamPort = Number(process.env.CLAMAV_PORT || 3310);
  const eicar = Buffer.from('X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*');
  const clamResponse = await new Promise((resolve, reject) => {
    const socket = net.createConnection({ host: clamHost, port: clamPort });
    const chunks = [];
    socket.setTimeout(10_000);
    socket.on('connect', () => {
      socket.write('zINSTREAM\0');
      const lenBuf = Buffer.alloc(4);
      lenBuf.writeUInt32BE(eicar.length, 0);
      socket.write(lenBuf);
      socket.write(eicar);
      socket.write(Buffer.alloc(4, 0));
    });
    socket.on('data', d => chunks.push(d));
    socket.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    socket.on('timeout', () => { socket.destroy(); reject(new Error('ClamAV timeout')); });
    socket.on('error', reject);
  });
  assert.ok(clamResponse.includes('FOUND'), `ClamAV must detect EICAR signature, got: ${clamResponse}`);

  console.log('8. Testing concurrent requests & Prometheus /metrics...');
  const concurrent = await Promise.all(
    Array.from({ length: 20 }, () => fetch(`${API_URL}/health`)),
  );
  assert.ok(concurrent.every(r => r.status === 200));

  const metricsRes = await fetch(`${API_URL}/metrics`);
  assert.equal(metricsRes.status, 200);
  const metricsText = await metricsRes.text();
  assert.ok(metricsText.includes('qorvyntara_http_requests_total'));
  assert.ok(metricsText.includes('qorvyntara_ledger_integrity 1'));

  await pool.end();
  console.log('ALL LIVE INFRASTRUCTURE INTEGRATION CHECKS PASSED!');
}

run().catch(err => {
  console.error('Live infrastructure integration check failed:', err);
  process.exit(1);
});
