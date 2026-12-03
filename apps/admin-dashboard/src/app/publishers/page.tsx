'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { DashboardLayout, Card, Button } from '@admost/shared-ui';
import { UserProfile, UserRole } from '@admost/shared-types';
import { apiClient } from '../../lib/api-client';

interface PublisherProfileRecord {
  id: string; userId: string; companyName?: string; publisherType: string;
  verificationStatus: string; contactEmail: string; website?: string; createdAt: string;
}

export default function AdminPublishersPage() {
  const router = useRouter();
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [publishers, setPublishers] = useState<PublisherProfileRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [filterStatus, setFilterStatus] = useState('');
  const [feedback, setFeedback] = useState('');

  const navItems = [
    { label: '🛡️ Operations Overview', href: '/dashboard' },
    { label: '👥 Manage Advertisers', href: '/advertisers' },
    { label: '📱 Manage Publishers', href: '/publishers', active: true },
    { label: '✅ App Approvals', href: '/apps' },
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

  useEffect(() => { if (profile) fetchPublishers(); }, [profile, filterStatus]);

  const fetchPublishers = async () => {
    try {
      setPublishers(await apiClient.getPublisherProfiles(filterStatus || undefined));
    } catch { setPublishers([]); }
  };

  const handleAction = async (id: string, action: 'APPROVE' | 'REJECT' | 'SUSPEND', reason?: string) => {
    try {
      await apiClient.reviewPublisherProfile(id, action, reason);
      setFeedback(`✅ ${action} applied`);
      fetchPublishers();
    } catch { setFeedback('❌ Action failed'); }
  };

  const statusColor = (s: string) => ({ VERIFIED: '#10b981', PENDING: '#f59e0b', REJECTED: '#ef4444', SUSPENDED: '#6b7280' }[s] || '#94a3b8');

  if (loading || !profile) return <div style={{ color: '#fff', padding: 40, textAlign: 'center' }}>Loading...</div>;

  return (
    <DashboardLayout appName="Admin Console" userRole={profile.role} userEmail={profile.email} navItems={navItems}
      onLogout={() => { apiClient.clearTokens(); router.push('/login'); }}>
      <div style={{ marginBottom: 24 }}>
        <h1 style={{ fontSize: 24, fontWeight: 700, color: '#f8fafc', margin: 0 }}>Publisher Management</h1>
        <p style={{ color: '#94a3b8', marginTop: 4 }}>Verify publisher identity, approve for live ad delivery, manage payouts.</p>
      </div>

      {feedback && <div style={{ padding: '10px 16px', borderRadius: 8, background: '#1e293b', color: '#94a3b8', marginBottom: 16 }}>{feedback}</div>}

      <div style={{ display: 'flex', gap: 8, marginBottom: 20 }}>
        {['', 'PENDING', 'VERIFIED', 'REJECTED', 'SUSPENDED'].map(s => (
          <button key={s} onClick={() => setFilterStatus(s)}
            style={{ padding: '6px 14px', borderRadius: 6, border: 'none', cursor: 'pointer', background: filterStatus === s ? '#3b82f6' : '#1e293b', color: filterStatus === s ? '#fff' : '#94a3b8', fontSize: 13 }}>
            {s || 'All'}
          </button>
        ))}
      </div>

      <Card title={`Publisher Profiles (${publishers.length})`}>
        {publishers.length === 0 ? (
          <p style={{ color: '#64748b', textAlign: 'center', padding: 24 }}>No publisher profiles found.</p>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
              <thead>
                <tr style={{ borderBottom: '1px solid #334155' }}>
                  {['Company', 'Website', 'Type', 'Email', 'Status', 'Created', 'Actions'].map(h => (
                    <th key={h} style={{ padding: '10px 12px', textAlign: 'left', color: '#64748b', fontWeight: 600 }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {publishers.map(pub => (
                  <tr key={pub.id} style={{ borderBottom: '1px solid #1e293b' }}>
                    <td style={{ padding: '10px 12px', color: '#f8fafc', fontWeight: 600 }}>{pub.companyName || '(Individual)'}</td>
                    <td style={{ padding: '10px 12px', color: '#38bdf8' }}>{pub.website || '—'}</td>
                    <td style={{ padding: '10px 12px', color: '#94a3b8' }}>{pub.publisherType}</td>
                    <td style={{ padding: '10px 12px', color: '#94a3b8' }}>{pub.contactEmail}</td>
                    <td style={{ padding: '10px 12px' }}>
                      <span style={{ color: statusColor(pub.verificationStatus), fontWeight: 600 }}>{pub.verificationStatus}</span>
                    </td>
                    <td style={{ padding: '10px 12px', color: '#64748b' }}>{new Date(pub.createdAt).toLocaleDateString()}</td>
                    <td style={{ padding: '10px 12px' }}>
                      {pub.verificationStatus === 'PENDING' && (
                        <div style={{ display: 'flex', gap: 6 }}>
                          <Button size="sm" variant="primary" onClick={() => handleAction(pub.id, 'APPROVE')}>Approve</Button>
                          <Button size="sm" variant="danger" onClick={() => { const r = window.prompt('Reason:') || 'Policy violation'; handleAction(pub.id, 'REJECT', r); }}>Reject</Button>
                        </div>
                      )}
                      {pub.verificationStatus === 'VERIFIED' && (
                        <Button size="sm" variant="outline" onClick={() => handleAction(pub.id, 'SUSPEND', 'Admin suspension')}>Suspend</Button>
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
