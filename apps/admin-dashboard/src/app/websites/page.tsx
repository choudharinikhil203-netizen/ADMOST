'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { DashboardLayout, Card, Badge } from '@admost/shared-ui';
import { UserProfile, UserRole } from '@admost/shared-types';
import { apiClient } from '../../lib/api-client';

interface WebsiteRecord {
  id: string; publisherId: string; domain: string; name: string;
  ownershipVerificationMethod: string; challengeVerified: boolean;
  status: string; categoryTags?: string[]; createdAt: string;
}

export default function AdminWebsitesPage() {
  const router = useRouter();
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [websites, setWebsites] = useState<WebsiteRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [filterStatus, setFilterStatus] = useState('');

  const navItems = [
    { label: '🛡️ Operations Overview', href: '/dashboard' },
    { label: '👥 Manage Advertisers', href: '/advertisers' },
    { label: '📱 Manage Publishers', href: '/publishers' },
    { label: '✅ App Approvals', href: '/apps' },
    { label: '🌐 Website Approvals', href: '/websites', active: true },
    { label: '🚨 Fraud Alerts', href: '/fraud' },
    { label: '📜 Audit Logs', href: '/audit' },
  ];

  useEffect(() => {
    apiClient.getProfile()
      .then(p => { if (p.role !== UserRole.ADMIN) { apiClient.clearTokens(); router.replace('/login'); } else setProfile(p); })
      .catch(() => { apiClient.clearTokens(); router.replace('/login'); })
      .finally(() => setLoading(false));
  }, [router]);

  useEffect(() => { if (profile) fetchWebsites(); }, [profile, filterStatus]);

  const fetchWebsites = async () => {
    try {
      setWebsites(await apiClient.getWebsites(filterStatus || undefined));
    } catch { setWebsites([]); }
  };

  const statusColor = (s: string) => ({ VERIFIED: '#10b981', PENDING: '#f59e0b', REJECTED: '#ef4444' }[s] || '#94a3b8');

  if (loading || !profile) return <div style={{ color: '#fff', padding: 40, textAlign: 'center' }}>Loading...</div>;

  return (
    <DashboardLayout appName="Admin Console" userRole={profile.role} userEmail={profile.email} navItems={navItems}
      onLogout={() => { apiClient.clearTokens(); router.push('/login'); }}>
      <div style={{ marginBottom: 24 }}>
        <h1 style={{ fontSize: 24, fontWeight: 700, color: '#f8fafc', margin: 0 }}>Website Registrations</h1>
        <p style={{ color: '#94a3b8', marginTop: 4 }}>Monitor publisher domain registrations and ownership verification status.</p>
      </div>

      <div style={{ display: 'flex', gap: 8, marginBottom: 20 }}>
        {['', 'PENDING', 'VERIFIED', 'REJECTED'].map(s => (
          <button key={s} onClick={() => setFilterStatus(s)}
            style={{ padding: '6px 14px', borderRadius: 6, border: 'none', cursor: 'pointer', background: filterStatus === s ? '#3b82f6' : '#1e293b', color: filterStatus === s ? '#fff' : '#94a3b8', fontSize: 13 }}>
            {s || 'All'}
          </button>
        ))}
      </div>

      <Card title={`Registered Websites (${websites.length})`}>
        {websites.length === 0 ? (
          <p style={{ color: '#64748b', textAlign: 'center', padding: 24 }}>No websites registered yet.</p>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
              <thead>
                <tr style={{ borderBottom: '1px solid #334155' }}>
                  {['Domain', 'Name', 'Verification Method', 'Challenge Verified', 'Status', 'Tags', 'Registered'].map(h => (
                    <th key={h} style={{ padding: '10px 12px', textAlign: 'left', color: '#64748b', fontWeight: 600 }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {websites.map(site => (
                  <tr key={site.id} style={{ borderBottom: '1px solid #1e293b' }}>
                    <td style={{ padding: '10px 12px', color: '#38bdf8', fontFamily: 'monospace' }}>{site.domain}</td>
                    <td style={{ padding: '10px 12px', color: '#f8fafc' }}>{site.name}</td>
                    <td style={{ padding: '10px 12px', color: '#94a3b8' }}>{site.ownershipVerificationMethod}</td>
                    <td style={{ padding: '10px 12px' }}>
                      {site.challengeVerified
                        ? <Badge variant="success">✓ Verified</Badge>
                        : <Badge variant="warning">⏳ Pending</Badge>}
                    </td>
                    <td style={{ padding: '10px 12px' }}>
                      <span style={{ color: statusColor(site.status), fontWeight: 600 }}>{site.status}</span>
                    </td>
                    <td style={{ padding: '10px 12px', color: '#64748b' }}>{(site.categoryTags || []).join(', ') || '—'}</td>
                    <td style={{ padding: '10px 12px', color: '#64748b' }}>{new Date(site.createdAt).toLocaleDateString()}</td>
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
