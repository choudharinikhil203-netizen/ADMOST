'use client';

import React, { useState, useEffect } from 'react';
import { Card, Button, Input, Badge } from '@admost/shared-ui';
import { ApiKey } from '@admost/shared-types';
import { apiClient } from '../../lib/api-client';

export default function ApiKeysManagerPage() {
  const [keys, setKeys] = useState<ApiKey[]>([]);
  const [keyName, setKeyName] = useState('');
  const [newRawKey, setNewRawKey] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    void loadKeys();
  }, []);

  const loadKeys = async () => {
    try {
      setKeys(await apiClient.listApiKeys());
      setError('');
    } catch (reason) {
      setKeys([]);
      setError(reason instanceof Error ? reason.message : 'Sign in to load your API keys.');
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!keyName) return;
    setLoading(true);
    setNewRawKey(null);
    setError('');
    try {
      const res = await apiClient.createApiKey({ name: keyName });
      setNewRawKey(res.rawKey);
      setKeyName('');
      await loadKeys();
    } catch (err: any) {
      alert(err.message || 'Failed to create key');
    } finally {
      setLoading(false);
    }
  };

  const handleRevoke = async (id: string) => {
    if (!confirm('Are you sure you want to revoke this API key? This action is irreversible.')) return;
    try {
      await apiClient.revokeApiKey(id);
      await loadKeys();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not revoke this key.');
    }
  };

  const copyToClipboard = () => {
    if (newRawKey) {
      navigator.clipboard.writeText(newRawKey);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  return (
    <div style={{ minHeight: '100vh', backgroundColor: '#0f172a', color: '#f8fafc', padding: '32px 48px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '32px', borderBottom: '1px solid #334155', paddingBottom: '20px' }}>
        <div>
          <h1 style={{ fontSize: '26px', fontWeight: 800, color: '#f8fafc', margin: 0 }}>API Key Management</h1>
          <p style={{ fontSize: '14px', color: '#94a3b8', margin: '4px 0 0 0' }}>
            Authenticate SDK ad requests and server-to-server reporting
          </p>
        </div>
        <a href="/">
          <Button variant="outline" size="sm">&larr; Back to Docs</Button>
        </a>
      </div>

      {error && <div role="alert" style={{ background: 'rgba(220,38,38,.16)', color: '#fecaca', borderRadius: 8, padding: 12, marginBottom: 20 }}>{error}</div>}

      {newRawKey && (
        <div style={{ backgroundColor: 'rgba(16, 185, 129, 0.15)', border: '1px solid #10b981', borderRadius: '8px', padding: '20px', marginBottom: '28px' }}>
          <div style={{ fontWeight: 700, color: '#34d399', fontSize: '15px' }}>
            🎉 API Key Generated Successfully!
          </div>
          <p style={{ fontSize: '13px', color: '#cbd5e1', margin: '8px 0 12px 0' }}>
            Make sure to copy your API key now. You will not be able to see it again!
          </p>
          <div style={{ display: 'flex', gap: '12px', alignItems: 'center' }}>
            <code style={{ flex: 1, backgroundColor: '#090d16', padding: '12px', borderRadius: '6px', fontSize: '14px', color: '#38bdf8', wordBreak: 'break-all' }}>
              {newRawKey}
            </code>
            <Button variant="primary" size="md" onClick={copyToClipboard} style={{ backgroundColor: '#059669' }}>
              {copied ? 'Copied! ✓' : 'Copy Key'}
            </Button>
          </div>
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 2fr', gap: '28px' }}>
        {/* Create Key Card */}
        <Card title="Generate New Key" subtitle="Keys inherit your account permissions">
          <form onSubmit={handleCreate}>
            <Input
              label="Key Description / Identifier"
              type="text"
              required
              placeholder="e.g. Android Game v2.1"
              value={keyName}
              onChange={(e) => setKeyName(e.target.value)}
            />
            <Button type="submit" variant="primary" size="md" isLoading={loading} style={{ width: '100%' }}>
              + Generate API Key
            </Button>
          </form>
        </Card>

        {/* Existing Keys Card */}
        <Card title="Active API Keys" subtitle="Hashed with SHA-256 in the secure database">
          {keys.length === 0 ? (
            <div style={{ color: '#94a3b8', fontSize: '14px', padding: '20px 0' }}>No active API keys found.</div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              {keys.map((k) => (
                <div key={k.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '12px 16px', backgroundColor: '#0f172a', borderRadius: '6px', border: '1px solid #334155' }}>
                  <div>
                    <div style={{ fontWeight: 600, color: '#f8fafc', fontSize: '14px' }}>{k.name}</div>
                    <div style={{ fontSize: '12px', color: '#94a3b8', marginTop: '2px' }}>
                      Prefix: <code>{k.keyPrefix}...</code> &middot; Created: {new Date(k.createdAt).toLocaleDateString()}
                    </div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                    <Badge variant="success">Active</Badge>
                    <button
                      onClick={() => handleRevoke(k.id)}
                      style={{ backgroundColor: 'transparent', border: 'none', color: '#ef4444', cursor: 'pointer', fontSize: '12px', fontWeight: 600 }}
                    >
                      Revoke
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
