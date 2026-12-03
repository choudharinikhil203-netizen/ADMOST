'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Badge, Button, Card, DashboardLayout } from '@admost/shared-ui';
import { UserProfile, UserRole } from '@admost/shared-types';
import { apiClient } from '../../lib/api-client';

type Alert = Awaited<ReturnType<typeof apiClient.getFraudAlerts>>[number];

const navItems = [
  { label: 'Operations Overview', href: '/dashboard' },
  { label: 'Manage Advertisers', href: '/advertisers' },
  { label: 'Manage Publishers', href: '/publishers' },
  { label: 'App Approvals', href: '/apps' },
  { label: 'Website Registrations', href: '/websites' },
  { label: 'Fraud Alerts', href: '/fraud', active: true },
  { label: 'Audit Logs', href: '/audit' },
];

export default function AdminFraudPage() {
  const router = useRouter();
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [alerts, setAlerts] = useState<Alert[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  const refreshAlerts = useCallback(async () => {
    setError('');
    setRefreshing(true);
    try {
      setAlerts(await apiClient.getFraudAlerts());
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not load fraud alerts.');
    } finally {
      setRefreshing(false);
    }
  }, []);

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
          setAlerts(await apiClient.getFraudAlerts());
        } catch (reason) {
          if (mounted) setError(reason instanceof Error ? reason.message : 'Could not load fraud alerts.');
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

  if (loading || !profile) return <div style={{ color: '#fff', padding: 40, textAlign: 'center' }}>Loading fraud alerts…</div>;

  return (
    <DashboardLayout appName="Admin Console" userRole={profile.role} userEmail={profile.email} navItems={navItems}
      onLogout={() => { apiClient.clearTokens(); router.push('/login'); }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 12, marginBottom: 20 }}>
        <div>
          <h1 style={{ margin: 0, fontSize: 24, color: '#f8fafc' }}>Fraud alerts</h1>
          <p style={{ color: '#94a3b8', margin: '6px 0 0' }}>Blocked traffic rules recorded by the ad server.</p>
        </div>
        <Button variant="outline" isLoading={refreshing} onClick={() => void refreshAlerts()}>Refresh</Button>
      </div>
      {error && <div role="alert" style={{ marginBottom: 16, padding: 12, borderRadius: 6, color: '#fecaca', background: 'rgba(220,38,38,.16)' }}>{error}</div>}
      <Card title={`Recorded alerts · ${alerts.length}`}>
        {alerts.length === 0 ? <p style={{ color: '#94a3b8', margin: 0 }}>{error ? 'Alert data is unavailable.' : 'No fraud alerts have been recorded.'}</p> : (
          <div style={{ display: 'grid', gap: 10 }}>
            {alerts.map(alert => <article key={alert.id} style={{ border: '1px solid #334155', borderRadius: 8, padding: 14, display: 'grid', gap: 9 }}>
              <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: 10, alignItems: 'center' }}>
                <strong>{alert.rule || 'Traffic rule'}</strong>
                <Badge variant={alert.riskLevel === 'CRITICAL' || alert.riskLevel === 'HIGH' ? 'danger' : 'warning'}>{alert.riskLevel || 'REVIEW'}</Badge>
              </div>
              <div style={{ color: '#94a3b8', fontSize: 13 }}>
                {alert.actionTaken || 'Review'} · {alert.createdAt ? new Date(alert.createdAt).toLocaleString() : 'Time unavailable'}
              </div>
              <div style={{ color: '#64748b', fontSize: 12 }}>
                {[alert.publisherId && `Publisher ${alert.publisherId}`, alert.appId && `App ${alert.appId}`, alert.adUnitId && `Unit ${alert.adUnitId}`].filter(Boolean).join(' · ') || 'No linked inventory details'}
              </div>
              {alert.details && <pre style={{ margin: 0, padding: 10, overflowX: 'auto', borderRadius: 6, background: '#0b1220', color: '#94a3b8', fontSize: 12 }}>{JSON.stringify(alert.details, null, 2)}</pre>}
            </article>)}
          </div>
        )}
      </Card>
      <p style={{ color: '#64748b', fontSize: 12, marginTop: 14 }}>Traffic rules are heuristics with process-local click counters; review alerts before making account decisions.</p>
    </DashboardLayout>
  );
}
