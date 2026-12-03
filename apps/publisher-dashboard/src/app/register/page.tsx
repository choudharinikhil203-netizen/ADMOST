'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button, Input, Card } from '@admost/shared-ui';
import { UserRole } from '@admost/shared-types';
import { apiClient } from '../../lib/api-client';

export default function PublisherRegisterPage() {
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
        role: UserRole.PUBLISHER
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
          <h1 style={{ fontSize: '28px', fontWeight: 800, color: '#10b981', margin: 0 }}>QORVYNTARA ADS</h1>
          <p style={{ fontSize: '14px', color: '#94a3b8', marginTop: '6px' }}>Publisher Registration</p>
        </div>

        <Card title="Monetize your Android Apps" subtitle="High fill rates, test mode for sideloaded APKs, and fast payouts">
          <form onSubmit={handleSubmit} style={{ marginTop: '16px' }}>
            {error && (
              <div style={{ backgroundColor: 'rgba(239, 68, 68, 0.15)', border: '1px solid #ef4444', borderRadius: '6px', padding: '10px 14px', color: '#f87171', fontSize: '13px', marginBottom: '16px' }}>
                {error}
              </div>
            )}

            <Input
              label="Full Name / Developer Name"
              type="text"
              required
              placeholder="Rahul Sharma"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
            />

            <Input
              label="Studio or Company Name"
              type="text"
              placeholder="Indie Game Studios"
              value={companyName}
              onChange={(e) => setCompanyName(e.target.value)}
            />

            <Input
              label="Email Address"
              type="email"
              required
              placeholder="rahul@indiegames.com"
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
              label="Website or Play Store Developer URL"
              type="url"
              placeholder="https://play.google.com/store/apps/dev?id=..."
              value={websiteUrl}
              onChange={(e) => setWebsiteUrl(e.target.value)}
            />

            <div style={{ marginBottom: '16px' }}>
              <label style={{ display: 'block', fontSize: '13px', fontWeight: 500, color: '#cbd5e1', marginBottom: '6px' }}>
                Country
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
                <option value="ID">Indonesia (ID)</option>
                <option value="BR">Brazil (BR)</option>
              </select>
            </div>

            <Button type="submit" variant="primary" size="md" isLoading={loading} style={{ width: '100%', marginTop: '8px', backgroundColor: '#059669' }}>
              Register as Publisher
            </Button>

            <div style={{ textAlign: 'center', marginTop: '16px', fontSize: '13px', color: '#94a3b8' }}>
              Already registered?{' '}
              <a href="/login" style={{ color: '#10b981', textDecoration: 'none', fontWeight: 600 }}>
                Sign in
              </a>
            </div>
          </form>
        </Card>
      </div>
    </div>
  );
}
