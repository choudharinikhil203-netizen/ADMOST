'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { DashboardLayout, Card, Button, Badge } from '@admost/shared-ui';
import { UserProfile, UserRole } from '@admost/shared-types';
import { apiClient } from '../../lib/api-client';

interface AdvertiserProfile {
  id: string;
  userId: string;
  companyName: string;
  companyWebsite: string;
  businessType: string;
  verificationStatus: string;
  contactEmail: string;
  reviewedAt?: string;
  rejectionReason?: string;
  createdAt: string;
}

export default function AdminAdvertisersPage() {
  const router = useRouter();
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [advertisers, setAdvertisers] = useState<AdvertiserProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [filterStatus, setFilterStatus] = useState<string>('');
  const [actionFeedback, setActionFeedback] = useState<string>('');

  const navItems = [
    { label: '🛡️ Operations Overview', href: '/dashboard' },
    { label: '👥 Manage Advertisers', href: '/advertisers', active: true },
    { label: '📱 Manage Publishers', href: '/publishers' },
    { label: '✅ App Approvals', href: '/apps' },
    { label: '🌐 Website Approvals', href: '/websites' },
    { label: '🚨 Fraud Alerts', href: '/fraud' },
    { label: '📜 Audit Logs', href: '/audit' },
  ];

  useEffect(() => {
    apiClient.getProfile()
      .then(p => {
        if (p.role !== UserRole.ADMIN) { apiClient.clearTokens(); router.replace('/login'); }
        else setProfile(p);
      })
      .catch(() => { apiClient.clearTokens(); router.replace('/login'); })
      .finally(() => setLoading(false));
  }, [router]);

  useEffect(() => {
    if (!profile) return;
    fetchAdvertisers();
  }, [profile, filterStatus]);

  const fetchAdvertisers = async () => {
    try {
      setAdvertisers(await apiClient.getAdvertiserProfiles(filterStatus || undefined));
    } catch { setAdvertisers([]); }
  };

  const handleAction = async (profileId: string, action: 'APPROVE' | 'REJECT' | 'SUSPEND', reason?: string) => {
    try {
      await apiClient.reviewAdvertiserProfile(profileId, action, reason);
      setActionFeedback(`✅ ${action} applied successfully`);
      fetchAdvertisers();
    } catch {
      setActionFeedback('❌ Action failed. Check API connection.');
    }
  };

  const statusColor = (s: string) => {
    if (s === 'VERIFIED') return '#10b981';
    if (s === 'PENDING') return '#f59e0b';
    if (s === 'REJECTED') return '#ef4444';
    if (s === 'SUSPENDED') return '#6b7280';
    return '#94a3b8';
  };

  if (loading || !profile) return <div style={{ color: '#fff', padding: 40, textAlign: 'center' }}>Loading...</div>;

  return (
    <DashboardLayout appName="Admin Console" userRole={profile.role} userEmail={profile.email} navItems={navItems} onLogout={() => { apiClient.clearTokens(); router.push('/login'); }}>
      <div style={{ marginBottom: 24 }}>
        <h1 style={{ fontSize: 24, fontWeight: 700, color: '#f8fafc', margin: 0 }}>Advertiser Management</h1>
        <p style={{ color: '#94a3b8', marginTop: 4 }}>Verify business identity and approve advertisers for live campaign delivery.</p>
      </div>

      {actionFeedback && (
        <div style={{ padding: '10px 16px', borderRadius: 8, background: '#1e293b', color: '#94a3b8', marginBottom: 16 }}>
          {actionFeedback}
        </div>
      )}

      {/* Filter Bar */}
      <div style={{ display: 'flex', gap: 8, marginBottom: 20 }}>
        {['', 'PENDING', 'VERIFIED', 'REJECTED', 'SUSPENDED'].map(s => (
          <button
            key={s}
            onClick={() => setFilterStatus(s)}
            style={{
              padding: '6px 14px', borderRadius: 6, border: 'none', cursor: 'pointer',
              background: filterStatus === s ? '#3b82f6' : '#1e293b',
              color: filterStatus === s ? '#fff' : '#94a3b8', fontSize: 13,
            }}
          >
            {s || 'All'}
          </button>
        ))}
      </div>

      {/* Advertiser Table */}
      <Card title={`Advertiser Profiles (${advertisers.length})`}>
        {advertisers.length === 0 ? (
          <p style={{ color: '#64748b', textAlign: 'center', padding: 24 }}>
            No advertiser profiles found. They appear here after sign-up and profile creation.
          </p>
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
                {advertisers.map(adv => (
                  <tr key={adv.id} style={{ borderBottom: '1px solid #1e293b' }}>
                    <td style={{ padding: '10px 12px', color: '#f8fafc', fontWeight: 600 }}>{adv.companyName}</td>
                    <td style={{ padding: '10px 12px', color: '#38bdf8' }}>
                      <a href={adv.companyWebsite} target="_blank" rel="noreferrer" style={{ color: '#38bdf8', textDecoration: 'none' }}>{adv.companyWebsite}</a>
                    </td>
                    <td style={{ padding: '10px 12px', color: '#94a3b8' }}>{adv.businessType}</td>
                    <td style={{ padding: '10px 12px', color: '#94a3b8' }}>{adv.contactEmail}</td>
                    <td style={{ padding: '10px 12px' }}>
                      <span style={{ color: statusColor(adv.verificationStatus), fontWeight: 600 }}>
                        {adv.verificationStatus}
                      </span>
                    </td>
                    <td style={{ padding: '10px 12px', color: '#64748b' }}>{new Date(adv.createdAt).toLocaleDateString()}</td>
                    <td style={{ padding: '10px 12px' }}>
                      {adv.verificationStatus === 'PENDING' && (
                        <div style={{ display: 'flex', gap: 6 }}>
                          <Button size="sm" variant="primary" onClick={() => handleAction(adv.id, 'APPROVE')}>Approve</Button>
                          <Button size="sm" variant="danger" onClick={() => {
                            const reason = window.prompt('Rejection reason:') || 'Policy violation';
                            handleAction(adv.id, 'REJECT', reason);
                          }}>Reject</Button>
                        </div>
                      )}
                      {adv.verificationStatus === 'VERIFIED' && (
                        <Button size="sm" variant="outline" onClick={() => handleAction(adv.id, 'SUSPEND', 'Suspended by admin')}>Suspend</Button>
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
