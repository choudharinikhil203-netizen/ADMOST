'use client';

import React, { ChangeEvent, FormEvent, useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Badge, Button, Card, DashboardLayout } from '@admost/shared-ui';
import {
  AdFormat, Campaign, CampaignStatus, CreateCampaignRequest, PacingStrategy, PricingModel,
  UserProfile, UserRole
} from '@admost/shared-types';
import { apiClient } from '../../lib/api-client';

type Analytics = Awaited<ReturnType<typeof apiClient.getAnalytics>>;

const fieldStyle: React.CSSProperties = {
  width: '100%', boxSizing: 'border-box', padding: '10px 12px', borderRadius: 6,
  border: '1px solid #475569', background: '#0f172a', color: '#f8fafc', fontSize: 14
};
const labelStyle: React.CSSProperties = { display: 'grid', gap: 6, color: '#cbd5e1', fontSize: 13 };
const money = (value = 0) => `$${Number(value || 0).toFixed(2)}`;

const statusVariant = (status: CampaignStatus) => {
  if (status === CampaignStatus.ACTIVE) return 'success';
  if (status === CampaignStatus.REJECTED) return 'danger';
  if (status === CampaignStatus.PENDING_APPROVAL) return 'warning';
  return 'neutral';
};

export default function AdvertiserDashboardPage() {
  const router = useRouter();
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [analytics, setAnalytics] = useState<Analytics | null>(null);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [uploadingAsset, setUploadingAsset] = useState(false);
  const [busyCampaign, setBusyCampaign] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [draft, setDraft] = useState({
    name: '', format: AdFormat.BANNER, pricingModel: PricingModel.CPM,
    bidAmount: '1.00', dailyBudget: '10.00', totalBudget: '100.00', country: '', videoDuration: '15',
    frequencyCapImpressions: '', frequencyCapWindowHours: '24',
    title: '', assetUrl: '', landingUrl: '', callToAction: 'Learn More', mimeType: 'image/png'
  });

  const refreshData = useCallback(async () => {
    const [nextCampaigns, nextAnalytics] = await Promise.all([
      apiClient.getCampaigns(), apiClient.getAnalytics()
    ]);
    setCampaigns(nextCampaigns);
    setAnalytics(nextAnalytics);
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
      if (current.role !== UserRole.ADVERTISER) {
        apiClient.clearTokens();
        router.replace('/login');
        return;
      }
      setProfile(current);
      try {
        await refreshData();
      } catch (reason) {
        if (mounted) setError(reason instanceof Error ? reason.message : 'Could not load campaign data.');
      } finally {
        if (mounted) setLoading(false);
      }
    };
    void load();
    return () => { mounted = false; };
  }, [refreshData, router]);

  const submitCampaign = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError('');
    setSubmitting(true);
    const payload: CreateCampaignRequest = {
      name: draft.name.trim(),
      format: draft.format,
      pricingModel: draft.pricingModel,
      bidAmount: Number(draft.bidAmount),
      dailyBudget: Number(draft.dailyBudget),
      totalBudget: Number(draft.totalBudget),
      pacing: PacingStrategy.EVEN,
      targeting: { countries: draft.country.split(',').map(code => code.trim().toUpperCase()).filter(Boolean), devices: ['MOBILE', 'TABLET'] },
      ...(Number(draft.frequencyCapImpressions) > 0 ? {
        frequencyCap: {
          impressions: Number(draft.frequencyCapImpressions),
          windowSeconds: Number(draft.frequencyCapWindowHours) * 60 * 60,
        }
      } : {}),
      startDate: new Date().toISOString(),
      creative: {
        title: draft.title.trim(), assetUrl: draft.assetUrl.trim(), landingUrl: draft.landingUrl.trim(),
        ...(draft.format === AdFormat.REWARDED ? { videoDuration: Number(draft.videoDuration) } : {}),
        callToAction: draft.callToAction.trim(), mimeType: draft.mimeType.trim()
      }
    };
    try {
      await apiClient.createCampaign(payload);
      await refreshData();
      setShowForm(false);
      setDraft(current => ({ ...current, name: '', title: '', assetUrl: '', landingUrl: '', frequencyCapImpressions: '' }));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Campaign could not be created.');
    } finally {
      setSubmitting(false);
    }
  };

  const uploadCreative = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    const allowedTypes = draft.format === AdFormat.REWARDED
      ? ['video/mp4']
      : ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];
    if (!allowedTypes.includes(file.type)) {
      setError(draft.format === AdFormat.REWARDED
        ? 'Rewarded campaigns need an MP4 video.'
        : 'Choose a PNG, JPEG, WebP, or GIF image.');
      return;
    }
    if (file.size > 20 * 1024 * 1024) {
      setError('Creative files must be 20 MB or smaller.');
      return;
    }

    setError('');
    setUploadingAsset(true);
    try {
      const uploaded = await apiClient.uploadCreative(file);
      setDraft(current => ({ ...current, assetUrl: uploaded.assetUrl, mimeType: uploaded.mimeType }));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Creative upload failed.');
    } finally {
      setUploadingAsset(false);
    }
  };

  const changeCampaignStatus = async (campaign: Campaign) => {
    setError('');
    setBusyCampaign(campaign.id);
    try {
      const status = campaign.status === CampaignStatus.ACTIVE ? CampaignStatus.PAUSED : CampaignStatus.ACTIVE;
      await apiClient.setCampaignStatus(campaign.id, status);
      await refreshData();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Campaign status could not be changed.');
    } finally {
      setBusyCampaign(null);
    }
  };

  const navItems = [
    { label: 'Campaign overview', href: '/dashboard', active: true },
    { label: 'Create campaign', href: '#create-campaign' },
    { label: 'API documentation', href: 'http://localhost:4000/api/docs' }
  ];

  if (loading || !profile) return <div style={{ color: '#fff', padding: 40, textAlign: 'center' }}>Loading advertiser account…</div>;

  return (
    <DashboardLayout appName="Advertiser" userRole={profile.role} userEmail={profile.email} navItems={navItems}
      onLogout={() => { apiClient.clearTokens(); router.push('/login'); }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 16, marginBottom: 24 }}>
        <div>
          <h1 style={{ fontSize: 24, margin: 0 }}>Campaigns</h1>
          <p style={{ color: '#94a3b8', margin: '6px 0 0' }}>{profile.companyName || profile.fullName} · performance from recorded ad events</p>
        </div>
        <Button onClick={() => setShowForm(value => !value)}>{showForm ? 'Close form' : 'Create campaign'}</Button>
      </div>

      {error && <div role="alert" style={{ marginBottom: 16, padding: 12, borderRadius: 6, color: '#fecaca', background: 'rgba(220,38,38,.16)' }}>{error}</div>}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 16, marginBottom: 24 }}>
        <Card title="Available balance"><strong style={{ display: 'block', fontSize: 26, marginTop: 8 }}>{money(analytics?.availableBalance)}</strong><small style={{ color: '#94a3b8' }}>USD account balance</small></Card>
        <Card title="Recorded spend"><strong style={{ display: 'block', fontSize: 26, marginTop: 8 }}>{money(analytics?.totalSpend)}</strong><small style={{ color: '#94a3b8' }}>From campaign delivery ledger</small></Card>
        <Card title="Impressions"><strong style={{ display: 'block', fontSize: 26, marginTop: 8 }}>{(analytics?.impressions || 0).toLocaleString()}</strong><small style={{ color: '#94a3b8' }}>{(analytics?.clicks || 0).toLocaleString()} clicks · {analytics?.ctr || 0}% CTR</small></Card>
        <Card title="Campaigns"><strong style={{ display: 'block', fontSize: 26, marginTop: 8 }}>{analytics?.campaignsCount ?? campaigns.length}</strong><small style={{ color: '#94a3b8' }}>Created under this account</small></Card>
      </div>

      {showForm && <Card title="New campaign" subtitle="Campaigns and creatives enter review before they can serve live ads.">
        <form id="create-campaign" onSubmit={submitCampaign} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 14 }}>
          <label style={labelStyle}>Campaign name<input required maxLength={120} style={fieldStyle} value={draft.name} onChange={e => setDraft({ ...draft, name: e.target.value })} /></label>
          <label style={labelStyle}>Ad format<select style={fieldStyle} value={draft.format} onChange={e => { const format = e.target.value as AdFormat; setDraft({ ...draft, format, pricingModel: format === AdFormat.REWARDED ? draft.pricingModel : draft.pricingModel === PricingModel.CPV ? PricingModel.CPM : draft.pricingModel, mimeType: format === AdFormat.REWARDED ? 'video/mp4' : draft.mimeType.startsWith('video/') ? 'image/png' : draft.mimeType }); }}>{Object.values(AdFormat).map(format => <option key={format} value={format}>{format}</option>)}</select></label>
          <label style={labelStyle}>Pricing model<select style={fieldStyle} value={draft.pricingModel} onChange={e => setDraft({ ...draft, pricingModel: e.target.value as PricingModel })}>{Object.values(PricingModel).map(model => <option key={model} value={model} disabled={model === PricingModel.CPV && draft.format !== AdFormat.REWARDED}>{model}</option>)}</select></label>
          <label style={labelStyle}>Bid (USD)<input required type="number" min="0.01" step="0.01" style={fieldStyle} value={draft.bidAmount} onChange={e => setDraft({ ...draft, bidAmount: e.target.value })} /></label>
          <label style={labelStyle}>Daily budget (USD)<input required type="number" min="5" step="0.01" style={fieldStyle} value={draft.dailyBudget} onChange={e => setDraft({ ...draft, dailyBudget: e.target.value })} /></label>
          <label style={labelStyle}>Total budget (USD)<input required type="number" min="10" step="0.01" style={fieldStyle} value={draft.totalBudget} onChange={e => setDraft({ ...draft, totalBudget: e.target.value })} /></label>
          <label style={labelStyle}>Target countries (optional ISO codes)<input placeholder="Leave blank for all countries" style={fieldStyle} value={draft.country} onChange={e => setDraft({ ...draft, country: e.target.value })} /><small style={{ color: '#94a3b8' }}>This deployment has no trusted geolocation provider yet, so country-targeted campaigns will not serve.</small></label>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <label style={labelStyle}>Frequency cap (optional)<input type="number" min="1" max="100" step="1" placeholder="No cap" style={fieldStyle} value={draft.frequencyCapImpressions} onChange={e => setDraft({ ...draft, frequencyCapImpressions: e.target.value })} /><small style={{ color: '#94a3b8' }}>Max impressions per network</small></label>
            <label style={labelStyle}>Cap window (hours)<input required={Boolean(draft.frequencyCapImpressions)} type="number" min="1" max="8760" step="1" style={fieldStyle} value={draft.frequencyCapWindowHours} onChange={e => setDraft({ ...draft, frequencyCapWindowHours: e.target.value })} /><small style={{ color: '#94a3b8' }}>People sharing a network share this cap</small></label>
          </div>
          <label style={labelStyle}>Creative title<input required style={fieldStyle} value={draft.title} onChange={e => setDraft({ ...draft, title: e.target.value })} /></label>
          <label style={labelStyle}>Upload creative file<input type="file" accept={draft.format === AdFormat.REWARDED ? 'video/mp4' : 'image/png,image/jpeg,image/webp,image/gif'} style={fieldStyle} onChange={uploadCreative} disabled={uploadingAsset} /><small style={{ color: '#94a3b8' }}>{uploadingAsset ? 'Uploading…' : 'PNG, JPEG, WebP, GIF, or MP4 · up to 20 MB. You can also use a hosted asset URL.'}</small></label>
          <label style={labelStyle}>Creative asset URL<input required type="url" style={fieldStyle} value={draft.assetUrl} onChange={e => setDraft({ ...draft, assetUrl: e.target.value })} /></label>
          <label style={labelStyle}>Landing page URL<input required type="url" style={fieldStyle} value={draft.landingUrl} onChange={e => setDraft({ ...draft, landingUrl: e.target.value })} /></label>
          <label style={labelStyle}>Call to action<input required style={fieldStyle} value={draft.callToAction} onChange={e => setDraft({ ...draft, callToAction: e.target.value })} /></label>
          <label style={labelStyle}>Asset MIME type<input required style={fieldStyle} value={draft.mimeType} onChange={e => setDraft({ ...draft, mimeType: e.target.value })} /></label>
          {draft.format === AdFormat.REWARDED && <label style={labelStyle}>Video duration (seconds)<input required type="number" min="1" step="1" style={fieldStyle} value={draft.videoDuration} onChange={e => setDraft({ ...draft, videoDuration: e.target.value })} /></label>}
          <div style={{ gridColumn: '1 / -1', display: 'flex', gap: 10, alignItems: 'center' }}><Button type="submit" isLoading={submitting} disabled={uploadingAsset}>Submit for review</Button><span style={{ color: '#94a3b8', fontSize: 12 }}>Budget and billing are enforced by the API.</span></div>
        </form>
      </Card>}

      <div style={{ marginTop: 24 }}>
        <Card title="Your campaigns" subtitle="Live metrics appear after verified delivery events are recorded.">
          {campaigns.length === 0 ? <div style={{ padding: 32, textAlign: 'center', color: '#94a3b8' }}>No campaigns yet. Create one to submit a creative for review.</div> : (
            <div style={{ display: 'grid', gap: 12 }}>
              {campaigns.map(campaign => <div key={campaign.id} style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 14, border: '1px solid #334155', borderRadius: 8, padding: 16 }}>
                <div style={{ minWidth: 220 }}><strong>{campaign.name}</strong><div style={{ marginTop: 6, color: '#94a3b8', fontSize: 13 }}>{campaign.format} · {campaign.pricingModel} · Bid {money(campaign.bidAmount)}</div><div style={{ marginTop: 6, color: '#94a3b8', fontSize: 12 }}>Spend {money(campaign.spentTotal)} / {money(campaign.totalBudget)} · Creative {campaign.creative?.status || 'not attached'}</div></div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}><Badge variant={statusVariant(campaign.status)}>{campaign.status.replace('_', ' ')}</Badge>{[CampaignStatus.ACTIVE, CampaignStatus.PAUSED].includes(campaign.status) && <Button size="sm" variant="outline" isLoading={busyCampaign === campaign.id} onClick={() => void changeCampaignStatus(campaign)}>{campaign.status === CampaignStatus.ACTIVE ? 'Pause' : 'Resume'}</Button>}</div>
              </div>)}
            </div>
          )}
        </Card>
      </div>
      <p style={{ color: '#64748b', fontSize: 12, marginTop: 16 }}>Live card and bank funding are not configured yet. Balances and spend shown here come from the account ledger.</p>
    </DashboardLayout>
  );
}
