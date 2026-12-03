'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Badge, Button, Card, DashboardLayout } from '@admost/shared-ui';
import { AppEntity, AppStatus, Campaign, CampaignStatus, UserProfile, UserRole } from '@admost/shared-types';
import { apiClient } from '../../lib/api-client';

type Overview = Awaited<ReturnType<typeof apiClient.getOverview>>;
type FraudAlert = Awaited<ReturnType<typeof apiClient.getFraudAlerts>>[number];
const money = (value = 0) => `$${Number(value || 0).toFixed(2)}`;
const actionButton = { minWidth: 82 } as React.CSSProperties;

export default function AdminDashboardPage() {
  const router = useRouter();
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [overview, setOverview] = useState<Overview | null>(null);
  const [apps, setApps] = useState<AppEntity[]>([]);
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [alerts, setAlerts] = useState<FraudAlert[]>([]);
  const [loading, setLoading] = useState(true);
  const [working, setWorking] = useState<string | null>(null);
  const [error, setError] = useState('');

  const refreshData = useCallback(async () => {
    const [nextOverview, nextApps, nextCampaigns, nextAlerts] = await Promise.all([
      apiClient.getOverview(),
      apiClient.getApps(AppStatus.PENDING),
      apiClient.getCampaigns(CampaignStatus.PENDING_APPROVAL),
      apiClient.getFraudAlerts()
    ]);
    setOverview(nextOverview);
    setApps(nextApps);
    setCampaigns(nextCampaigns);
    setAlerts(nextAlerts);
  }, []);

  useEffect(() => {
    let mounted = true;
    const load = async () => {
      let current: UserProfile;
      try {
        current = await apiClient.getProfile();
      } catch (reason) {
        if (mounted) {
          apiClient.clearTokens();
          setError(reason instanceof Error ? reason.message : 'Please sign in to continue.');
          router.replace('/login');
        }
        return;
      }
      if (!mounted) return;
      if (current.role !== UserRole.ADMIN) {
        apiClient.clearTokens();
        router.replace('/login');
        return;
      }
      setProfile(current);
      try {
        await refreshData();
      } catch (reason) {
        if (mounted) setError(reason instanceof Error ? reason.message : 'Could not load operations data.');
      } finally {
        if (mounted) setLoading(false);
      }
    };
    void load();
    return () => { mounted = false; };
  }, [refreshData, router]);

  const runAction = async (id: string, action: () => Promise<unknown>) => {
    setError('');
    setWorking(id);
    try {
      await action();
      await refreshData();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'The review action failed.');
    } finally {
      setWorking(null);
    }
  };

  const rejectWithReason = (label: string) => window.prompt(`Reason for rejecting ${label}:`)?.trim() || '';
  const navItems = [
    { label: 'Network overview', href: '/dashboard', active: true },
    { label: 'App review queue', href: '#app-review' },
    { label: 'Campaign review queue', href: '#campaign-review' },
    { label: 'API documentation', href: 'http://localhost:4000/api/docs' }
  ];

  if (loading || !profile) return <div style={{ color: '#fff', padding: 40, textAlign: 'center' }}>Loading operations console…</div>;

  return (
    <DashboardLayout appName="Network operations" userRole={profile.role} userEmail={profile.email} navItems={navItems}
      onLogout={() => { apiClient.clearTokens(); router.push('/login'); }}>
      <div style={{ marginBottom: 24 }}>
        <h1 style={{ fontSize: 24, margin: 0 }}>Network operations</h1>
        <p style={{ color: '#94a3b8', margin: '6px 0 0' }}>Account totals, review queues and ledger integrity from the API.</p>
      </div>
      {error && <div role="alert" style={{ marginBottom: 16, padding: 12, borderRadius: 6, color: '#fecaca', background: 'rgba(220,38,38,.16)' }}>{error}</div>}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 16, marginBottom: 24 }}>
        <Card title="Platform revenue"><strong style={{ display: 'block', fontSize: 26, marginTop: 8 }}>{money(overview?.platformRevenue)}</strong><small style={{ color: '#94a3b8' }}>Available ledger balance</small></Card>
        <Card title="Registered inventory"><strong style={{ display: 'block', fontSize: 26, marginTop: 8 }}>{overview?.totalApps ?? 0}</strong><small style={{ color: '#94a3b8' }}>Applications and websites</small></Card>
        <Card title="Active campaigns"><strong style={{ display: 'block', fontSize: 26, marginTop: 8 }}>{overview?.activeCampaigns ?? 0}</strong><small style={{ color: '#94a3b8' }}>Approved campaigns with spend</small></Card>
        <Card title="Ledger integrity"><strong style={{ display: 'block', fontSize: 21, marginTop: 12, color: overview?.ledgerIntegrity ? '#34d399' : '#f87171' }}>{overview?.ledgerIntegrity ? 'Verified' : 'Check required'}</strong><small style={{ color: '#94a3b8' }}>{(overview?.totalAuditedEntries ?? 0).toLocaleString()} entries audited</small></Card>
      </div>

      <div id="app-review" style={{ marginBottom: 20 }}><Card title={`Application review · ${apps.length}`} subtitle="Approval is required before production delivery is enabled.">
        {apps.length === 0 ? <p style={{ color: '#94a3b8', margin: 0 }}>No applications are waiting for review.</p> : <div style={{ display: 'grid', gap: 10 }}>
          {apps.map(app => <div key={app.id} style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 12, padding: 14, border: '1px solid #334155', borderRadius: 8 }}>
            <div><strong>{app.name}</strong><div style={{ color: '#94a3b8', fontSize: 13, marginTop: 5 }}>{app.platform} · {app.bundleId}</div><div style={{ color: '#64748b', fontSize: 12, marginTop: 4 }}>Publisher {app.publisherId} · {app.id}</div></div>
            <div style={{ display: 'flex', gap: 8 }}><Button size="sm" style={actionButton} isLoading={working === app.id} onClick={() => void runAction(app.id, () => apiClient.approveApp(app.id))}>Approve</Button><Button size="sm" variant="danger" style={actionButton} disabled={working === app.id} onClick={() => { const reason = rejectWithReason(app.name); if (reason) void runAction(app.id, () => apiClient.rejectApp(app.id, reason)); }}>Reject</Button></div>
          </div>)}
        </div>}
      </Card></div>

      <div style={{ marginBottom: 20 }}><Card title={`Campaign review · ${campaigns.length}`} subtitle="Review campaign creatives and targeting before the ad server can select them.">
        {campaigns.length === 0 ? <p style={{ color: '#94a3b8', margin: 0 }}>No campaigns are waiting for review.</p> : <div style={{ display: 'grid', gap: 10 }}>
          {campaigns.map(campaign => <div key={campaign.id} style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 12, padding: 14, border: '1px solid #334155', borderRadius: 8 }}>
            <div><strong>{campaign.name}</strong><div style={{ color: '#94a3b8', fontSize: 13, marginTop: 5 }}>{campaign.format} · {campaign.pricingModel} · Bid {money(campaign.bidAmount)}</div><div style={{ color: '#64748b', fontSize: 12, marginTop: 4 }}>Advertiser {campaign.advertiserId} · {campaign.creative?.title || 'Creative attached'}</div></div>
            <div style={{ display: 'flex', gap: 8 }}><Button size="sm" style={actionButton} isLoading={working === campaign.id} onClick={() => void runAction(campaign.id, () => apiClient.approveCampaign(campaign.id))}>Approve</Button><Button size="sm" variant="danger" style={actionButton} disabled={working === campaign.id} onClick={() => { const reason = rejectWithReason(campaign.name); if (reason) void runAction(campaign.id, () => apiClient.rejectCampaign(campaign.id, reason)); }}>Reject</Button></div>
          </div>)}
        </div>}
      </Card></div>

      <Card title={`Fraud alerts · ${alerts.length}`} subtitle="Alerts currently recorded by the traffic checks.">
        {alerts.length === 0 ? <p style={{ color: '#94a3b8', margin: 0 }}>No fraud alerts recorded.</p> : <div style={{ display: 'grid', gap: 8 }}>{alerts.slice(0, 8).map((alert, index) => <div key={alert.id || index} style={{ display: 'flex', justifyContent: 'space-between', gap: 12, borderTop: '1px solid #334155', paddingTop: 9, fontSize: 13 }}><span>{alert.rule || 'Traffic rule'} · {alert.actionTaken || 'Review'}</span><Badge variant={alert.riskLevel === 'CRITICAL' || alert.riskLevel === 'HIGH' ? 'danger' : 'warning'}>{alert.riskLevel || 'REVIEW'}</Badge></div>)}</div>}
      </Card>
      <p style={{ color: '#64748b', fontSize: 12, marginTop: 16 }}>Payment-provider verification and settlement controls are not configured in this workspace.</p>
    </DashboardLayout>
  );
}
