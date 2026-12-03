'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { DashboardLayout, Card, Button, Badge } from '@admost/shared-ui';
import { AppStatus, UserProfile, UserRole } from '@admost/shared-types';
import { apiClient } from '../../lib/api-client';

interface AppRecord {
  id: string; publisherId: string; name: string; bundleId: string; platform: string;
  isSideloaded: boolean; testModeEnabled: boolean; status: string;
  rejectionReason?: string; storeUrl?: string; createdAt: string;
}

export default function AdminAppsPage() {
  const router = useRouter();
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [apps, setApps] = useState<AppRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [filterStatus, setFilterStatus] = useState('PENDING');
  const [feedback, setFeedback] = useState('');

  const navItems = [
    { label: '🛡️ Operations Overview', href: '/dashboard' },
    { label: '👥 Manage Advertisers', href: '/advertisers' },
    { label: '📱 Manage Publishers', href: '/publishers' },
    { label: '✅ App Approvals', href: '/apps', active: true },
    { label: '🌐 Website Approvals', href: '/websites' },
    { label: '🚨 Fraud Alerts', href: '/fraud' },
    { label: '📜 Audit Logs', href: '/audit' },
  ];

  useEffect(() => {
    apiClient.getProfile()
      .then(p => { if (p.role !== UserRole.ADMIN) { apiClient.clearTokens(); router.replace('/login'); } else setProfile(p); })
      .catch(() => { apiClient.clearTokens(); router.replace('/login'); })
      .finally(() => setLoading(false));
  }, [router]);

  useEffect(() => { if (profile) fetchApps(); }, [profile, filterStatus]);

  const fetchApps = async () => {
    try {
      setApps(await apiClient.getApps(filterStatus ? filterStatus as AppStatus : undefined));
    } catch (reason) { setFeedback(reason instanceof Error ? reason.message : 'Could not load applications.'); }
  };

  const handleApprove = async (appId: string) => {
    try {
      await apiClient.approveApp(appId);
      setFeedback(`✅ App approved`);
      fetchApps();
    } catch { setFeedback('❌ Approval failed'); }
  };

  const handleReject = async (appId: string) => {
    const reason = window.prompt('Rejection reason:') || 'Policy violation';
    try {
      await apiClient.rejectApp(appId, reason);
      setFeedback(`✅ App rejected: ${reason}`);
      fetchApps();
    } catch { setFeedback('❌ Rejection failed'); }
  };

  const platformIcon = (p: string) => ({ ANDROID: '🤖', IOS: '🍎', WEB: '🌐' }[p] || '📱');
  const statusColor = (s: string) => ({ APPROVED: '#10b981', PENDING: '#f59e0b', REJECTED: '#ef4444', SUSPENDED: '#6b7280' }[s] || '#94a3b8');

  if (loading || !profile) return <div style={{ color: '#fff', padding: 40, textAlign: 'center' }}>Loading...</div>;

  return (
    <DashboardLayout appName="Admin Console" userRole={profile.role} userEmail={profile.email} navItems={navItems}
      onLogout={() => { apiClient.clearTokens(); router.push('/login'); }}>
      <div style={{ marginBottom: 24 }}>
        <h1 style={{ fontSize: 24, fontWeight: 700, color: '#f8fafc', margin: 0 }}>App Approval Queue</h1>
        <p style={{ color: '#94a3b8', marginTop: 4 }}>
          Review and approve Android apps (including sideloaded APKs) and websites for live ad delivery.
        </p>
      </div>

      {feedback && <div style={{ padding: '10px 16px', borderRadius: 8, background: '#1e293b', color: '#94a3b8', marginBottom: 16 }}>{feedback}</div>}

      <div style={{ display: 'flex', gap: 8, marginBottom: 20 }}>
        {['', 'PENDING', 'APPROVED', 'REJECTED', 'SUSPENDED'].map(s => (
          <button key={s} onClick={() => setFilterStatus(s)}
            style={{ padding: '6px 14px', borderRadius: 6, border: 'none', cursor: 'pointer', background: filterStatus === s ? '#3b82f6' : '#1e293b', color: filterStatus === s ? '#fff' : '#94a3b8', fontSize: 13 }}>
            {s || 'All'}
          </button>
        ))}
      </div>

      <Card title={`Apps (${apps.length})`}>
        {apps.length === 0 ? (
          <p style={{ color: '#64748b', textAlign: 'center', padding: 24 }}>No apps found for selected status.</p>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
              <thead>
                <tr style={{ borderBottom: '1px solid #334155' }}>
                  {['Platform', 'App Name', 'Bundle / Domain', 'Sideloaded', 'Test Mode', 'Status', 'Actions'].map(h => (
                    <th key={h} style={{ padding: '10px 12px', textAlign: 'left', color: '#64748b', fontWeight: 600 }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {apps.map(app => (
                  <tr key={app.id} style={{ borderBottom: '1px solid #1e293b' }}>
                    <td style={{ padding: '10px 12px', fontSize: 20 }}>{platformIcon(app.platform)}</td>
                    <td style={{ padding: '10px 12px', color: '#f8fafc', fontWeight: 600 }}>{app.name}</td>
                    <td style={{ padding: '10px 12px', color: '#94a3b8', fontFamily: 'monospace' }}>{app.bundleId}</td>
                    <td style={{ padding: '10px 12px' }}>
                      {app.isSideloaded
                        ? <Badge variant="warning">Sideloaded APK</Badge>
                        : <Badge variant="info">Store Listed</Badge>}
                    </td>
                    <td style={{ padding: '10px 12px' }}>
                      {app.testModeEnabled ? <Badge variant="info">Test Mode ON</Badge> : <Badge variant="success">Production</Badge>}
                    </td>
                    <td style={{ padding: '10px 12px' }}>
                      <span style={{ color: statusColor(app.status), fontWeight: 600 }}>{app.status}</span>
                      {app.rejectionReason && <div style={{ fontSize: 11, color: '#ef4444', marginTop: 2 }}>{app.rejectionReason}</div>}
                    </td>
                    <td style={{ padding: '10px 12px' }}>
                      {app.status === 'PENDING' && (
                        <div style={{ display: 'flex', gap: 6 }}>
                          <Button size="sm" variant="primary" onClick={() => handleApprove(app.id)}>Approve</Button>
                          <Button size="sm" variant="danger" onClick={() => handleReject(app.id)}>Reject</Button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </DashboardLayout>
  );
}
