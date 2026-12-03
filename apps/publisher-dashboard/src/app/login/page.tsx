'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button, Input, Card } from '@admost/shared-ui';
import { apiClient } from '../../lib/api-client';

export default function PublisherLoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      await apiClient.login({ email, password });
      router.push('/dashboard');
    } catch (err: any) {
      setError(err.message || 'Login failed. Please check your credentials.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div style={{ display: 'flex', minHeight: '100vh', alignItems: 'center', justifyContent: 'center', backgroundColor: '#0f172a', padding: '20px' }}>
      <div style={{ width: '100%', maxWidth: '420px' }}>
        <div style={{ textAlign: 'center', marginBottom: '28px' }}>
          <h1 style={{ fontSize: '28px', fontWeight: 800, color: '#10b981', margin: 0 }}>QORVYNTARA ADS</h1>
          <p style={{ fontSize: '14px', color: '#94a3b8', marginTop: '6px' }}>Publisher Monetization Portal</p>
        </div>

        <Card title="Sign in as Publisher" subtitle="Access your app ad units, live eCPM, and revenue">
          <form onSubmit={handleSubmit} style={{ marginTop: '16px' }}>
            {error && (
              <div style={{ backgroundColor: 'rgba(239, 68, 68, 0.15)', border: '1px solid #ef4444', borderRadius: '6px', padding: '10px 14px', color: '#f87171', fontSize: '13px', marginBottom: '16px' }}>
                {error}
              </div>
            )}

            <Input
              label="Email Address"
              type="email"
              required
              placeholder="developer@studio.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />

            <Input
              label="Password"
              type="password"
              required
              placeholder="••••••••"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />

            <Button type="submit" variant="primary" size="md" isLoading={loading} style={{ width: '100%', marginTop: '8px', backgroundColor: '#059669' }}>
              Sign In
            </Button>

            <div style={{ textAlign: 'center', marginTop: '16px', fontSize: '13px', color: '#94a3b8' }}>
              Want to monetize an Android app?{' '}
              <a href="/register" style={{ color: '#10b981', textDecoration: 'none', fontWeight: 600 }}>
                Register here
              </a>
            </div>
          </form>
        </Card>
      </div>
    </div>
  );
}
