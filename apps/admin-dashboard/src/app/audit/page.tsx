'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button, Card, DashboardLayout } from '@admost/shared-ui';
import { UserProfile, UserRole } from '@admost/shared-types';
import { apiClient } from '../../lib/api-client';

type AuditEvent = Awaited<ReturnType<typeof apiClient.getAuditLogs>>[number];

const navItems = [
  { label: 'Operations Overview', href: '/dashboard' },
  { label: 'Manage Advertisers', href: '/advertisers' },
  { label: 'Manage Publishers', href: '/publishers' },
  { label: 'App Approvals', href: '/apps' },
  { label: 'Website Registrations', href: '/websites' },
  { label: 'Fraud Alerts', href: '/fraud' },
  { label: 'Audit Logs', href: '/audit', active: true },
];

export default function AdminAuditPage() {
  const router = useRouter();
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [events, setEvents] = useState<AuditEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  const refreshEvents = async () => {
    setError('');
    setRefreshing(true);
    try {
      setEvents(await apiClient.getAuditLogs(200));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not load audit events.');
    } finally {
      setRefreshing(false);
    }
  };

  useEffect(() => {
    let mounted = true;
    const load = async () => {
      try {
        const current = await apiClient.getProfile();
        if (!mounted) return;
        if (current.role !== UserRole.ADMIN) {
          apiClient.clearTokens();
          router.replace('/login');
          return;
        }
        setProfile(current);
        try {
          setEvents(await apiClient.getAuditLogs(200));
        } catch (reason) {
          if (mounted) setError(reason instanceof Error ? reason.message : 'Could not load audit events.');
        }
      } catch {
        if (mounted) {
          apiClient.clearTokens();
          router.replace('/login');
        }
      } finally {
        if (mounted) setLoading(false);
      }
    };
    void load();
    return () => { mounted = false; };
  }, [router]);

  if (loading || !profile) return <div style={{ color: '#fff', padding: 40, textAlign: 'center' }}>Loading audit logs…</div>;

  return (
    <DashboardLayout appName="Admin Console" userRole={profile.role} userEmail={profile.email} navItems={navItems}
      onLogout={() => { apiClient.clearTokens(); router.push('/login'); }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 12, marginBottom: 20 }}>
        <div>
          <h1 style={{ margin: 0, fontSize: 24, color: '#f8fafc' }}>Audit logs</h1>
          <p style={{ color: '#94a3b8', margin: '6px 0 0' }}>Most recent administrative and account changes.</p>
        </div>
        <Button variant="outline" isLoading={refreshing} onClick={() => void refreshEvents()}>Refresh</Button>
      </div>
      {error && <div role="alert" style={{ marginBottom: 16, padding: 12, borderRadius: 6, color: '#fecaca', background: 'rgba(220,38,38,.16)' }}>{error}</div>}
      <Card title={`Recent events · ${events.length}`}>
        {events.length === 0 ? <p style={{ color: '#94a3b8', margin: 0 }}>{error ? 'Audit data is unavailable.' : 'No audit events have been recorded.'}</p> : (
          <div style={{ display: 'grid', gap: 10 }}>
            {events.map(event => <article key={event.id} style={{ display: 'grid', gap: 7, border: '1px solid #334155', borderRadius: 8, padding: 14 }}>
              <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: 10 }}>
                <strong>{event.action}</strong>
                <time style={{ color: '#64748b', fontSize: 12 }}>{new Date(event.createdAt).toLocaleString()}</time>
              </div>
              <div style={{ color: '#94a3b8', fontSize: 13 }}>{event.resourceType} · {event.resourceId}</div>
              <div style={{ color: '#64748b', fontSize: 12 }}>Actor: {event.actorEmail || event.actorId || 'System'}</div>
              {event.changes && <pre style={{ margin: 0, padding: 10, overflowX: 'auto', borderRadius: 6, background: '#0b1220', color: '#94a3b8', fontSize: 12 }}>{JSON.stringify(event.changes, null, 2)}</pre>}
            </article>)}
          </div>
        )}
      </Card>
    </DashboardLayout>
  );
}
