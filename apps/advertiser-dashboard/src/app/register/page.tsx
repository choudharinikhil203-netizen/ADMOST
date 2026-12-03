'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button, Input, Card } from '@admost/shared-ui';
import { UserRole } from '@admost/shared-types';
import { apiClient } from '../../lib/api-client';

export default function RegisterPage() {
  const router = useRouter();
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [companyName, setCompanyName] = useState('');
  const [country, setCountry] = useState('IN');
  const [websiteUrl, setWebsiteUrl] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      await apiClient.register({
        email,
        password,
        fullName,
        companyName,
        country,
        websiteUrl,
        role: UserRole.ADVERTISER
      });
      router.push('/dashboard');
    } catch (err: any) {
      setError(err.message || 'Registration failed. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div style={{ display: 'flex', minHeight: '100vh', alignItems: 'center', justifyContent: 'center', backgroundColor: '#0f172a', padding: '20px' }}>
      <div style={{ width: '100%', maxWidth: '480px' }}>
        <div style={{ textAlign: 'center', marginBottom: '24px' }}>
          <h1 style={{ fontSize: '28px', fontWeight: 800, color: '#38bdf8', margin: 0 }}>QORVYNTARA ADS</h1>
          <p style={{ fontSize: '14px', color: '#94a3b8', marginTop: '6px' }}>Create Advertiser Account</p>
        </div>

        <Card title="Start advertising globally" subtitle="Direct access to verified publishers and Android apps">
          <form onSubmit={handleSubmit} style={{ marginTop: '16px' }}>
            {error && (
              <div style={{ backgroundColor: 'rgba(239, 68, 68, 0.15)', border: '1px solid #ef4444', borderRadius: '6px', padding: '10px 14px', color: '#f87171', fontSize: '13px', marginBottom: '16px' }}>
                {error}
              </div>
            )}

            <Input
              label="Full Name"
              type="text"
              required
              placeholder="Sarah Jenkins"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
            />

            <Input
              label="Company Name"
              type="text"
              required
              placeholder="Acme Growth Inc."
              value={companyName}
              onChange={(e) => setCompanyName(e.target.value)}
            />

            <Input
              label="Work Email"
              type="email"
              required
              placeholder="sarah@acmegrowth.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />

            <Input
              label="Password (min 8 characters)"
              type="password"
              required
              placeholder="••••••••"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />

            <Input
              label="Website URL"
              type="url"
              placeholder="https://acmegrowth.com"
              value={websiteUrl}
              onChange={(e) => setWebsiteUrl(e.target.value)}
            />

            <div style={{ marginBottom: '16px' }}>
              <label style={{ display: 'block', fontSize: '13px', fontWeight: 500, color: '#cbd5e1', marginBottom: '6px' }}>
                Billing Country
              </label>
              <select
                value={country}
                onChange={(e) => setCountry(e.target.value)}
                style={{
                  width: '100%',
                  backgroundColor: '#0f172a',
                  color: '#f8fafc',
                  border: '1px solid #334155',
                  borderRadius: '6px',
                  padding: '10px 14px',
                  fontSize: '14px',
                  outline: 'none'
                }}
              >
                <option value="IN">India (IN)</option>
                <option value="US">United States (US)</option>
                <option value="GB">United Kingdom (GB)</option>
                <option value="DE">Germany (DE)</option>
                <option value="SG">Singapore (SG)</option>
                <option value="AE">United Arab Emirates (AE)</option>
              </select>
            </div>

            <Button type="submit" variant="primary" size="md" isLoading={loading} style={{ width: '100%', marginTop: '8px' }}>
              Create Account
            </Button>

            <div style={{ textAlign: 'center', marginTop: '16px', fontSize: '13px', color: '#94a3b8' }}>
              Already registered?{' '}
              <a href="/login" style={{ color: '#38bdf8', textDecoration: 'none', fontWeight: 600 }}>
                Sign in
              </a>
            </div>
          </form>
        </Card>
      </div>
    </div>
  );
}
