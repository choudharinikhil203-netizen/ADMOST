'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button, Input, Card } from '@admost/shared-ui';
import { apiClient } from '../../lib/api-client';

export default function AdminLoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [mfaCode, setMfaCode] = useState('');
  const [mfaSessionToken, setMfaSessionToken] = useState('');
  const [step, setStep] = useState<'CREDENTIALS' | 'MFA'>('CREDENTIALS');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleCredentialSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await apiClient.login({ email, password });
      if (res.mfaRequired && res.mfaSessionToken) {
        setMfaSessionToken(res.mfaSessionToken);
        setStep('MFA');
      } else {
        router.push('/dashboard');
      }
    } catch (err: any) {
      setError(err.message || 'Authentication failed. Please verify credentials.');
    } finally {
      setLoading(false);
    }
  };

  const handleMfaSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      await apiClient.completeMfa(mfaSessionToken, mfaCode);
      router.push('/dashboard');
    } catch (err: any) {
      setError(err.message || 'Invalid MFA code. Please enter the 6-digit code from your authenticator.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div style={{ display: 'flex', minHeight: '100vh', alignItems: 'center', justifyContent: 'center', backgroundColor: '#090d16', padding: '20px' }}>
      <div style={{ width: '100%', maxWidth: '420px' }}>
        <div style={{ textAlign: 'center', marginBottom: '28px' }}>
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', backgroundColor: 'rgba(239, 68, 68, 0.1)', border: '1px solid rgba(239, 68, 68, 0.3)', padding: '4px 12px', borderRadius: '9999px', marginBottom: '12px' }}>
            <span style={{ width: '8px', height: '8px', borderRadius: '50%', backgroundColor: '#ef4444' }}></span>
            <span style={{ fontSize: '12px', fontWeight: 600, color: '#f87171', textTransform: 'uppercase' }}>Restricted Privileged Access</span>
          </div>
          <h1 style={{ fontSize: '28px', fontWeight: 800, color: '#f8fafc', margin: 0 }}>QORVYNTARA ADS ADMIN</h1>
          <p style={{ fontSize: '13px', color: '#94a3b8', marginTop: '6px' }}>Network Operations & Cryptographic Ledger Audit</p>
        </div>

        {step === 'CREDENTIALS' ? (
          <Card title="Administrator Sign In" subtitle="Mandatory Multi-Factor Authentication (MFA) required">
            <form onSubmit={handleCredentialSubmit} style={{ marginTop: '16px' }}>
              {error && (
                <div style={{ backgroundColor: 'rgba(239, 68, 68, 0.15)', border: '1px solid #ef4444', borderRadius: '6px', padding: '10px 14px', color: '#f87171', fontSize: '13px', marginBottom: '16px' }}>
                  {error}
                </div>
              )}

              <Input
                label="Admin Email"
                type="email"
                required
                placeholder="admin@admost.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />

              <Input
                label="Master Password"
                type="password"
                required
                placeholder="••••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />

              <Button type="submit" variant="danger" size="md" isLoading={loading} style={{ width: '100%', marginTop: '8px' }}>
                Verify Credentials
              </Button>
            </form>
          </Card>
        ) : (
          <Card title="Security Challenge (MFA)" subtitle="Enter 6-digit TOTP from your authenticator app">
            <form onSubmit={handleMfaSubmit} style={{ marginTop: '16px' }}>
              {error && (
                <div style={{ backgroundColor: 'rgba(239, 68, 68, 0.15)', border: '1px solid #ef4444', borderRadius: '6px', padding: '10px 14px', color: '#f87171', fontSize: '13px', marginBottom: '16px' }}>
                  {error}
                </div>
              )}

              <Input
                label="TOTP 6-Digit Code or Backup Key"
                type="text"
                required
                autoFocus
                placeholder="123456"
                value={mfaCode}
                onChange={(e) => setMfaCode(e.target.value)}
                maxLength={8}
                style={{ textAlign: 'center', fontSize: '20px', letterSpacing: '0.2em', fontFamily: 'monospace' }}
              />

              <Button type="submit" variant="primary" size="md" isLoading={loading} style={{ width: '100%', marginTop: '8px' }}>
                Authorize Admin Session
              </Button>

              <button
                type="button"
                onClick={() => setStep('CREDENTIALS')}
                style={{ marginTop: '14px', width: '100%', background: 'none', border: 'none', color: '#94a3b8', fontSize: '12px', cursor: 'pointer' }}
              >
                &larr; Back to email login
              </button>
            </form>
          </Card>
        )}
      </div>
    </div>
  );
}
