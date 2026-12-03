'use client';

import React, { FormEvent, useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Badge, Button, Card, DashboardLayout } from '@admost/shared-ui';
import { AdFormat, AdUnitEntity, AppEntity, AppPlatform, AppStatus, CreateAppRequest, OwnershipVerificationMethod, UserProfile, UserRole, WebsiteRegistrationRequest } from '@admost/shared-types';
import { apiClient } from '../../lib/api-client';

type PublisherAnalytics = Awaited<ReturnType<typeof apiClient.getAnalytics>>;
type AppWithUnits = AppEntity & { adUnits: AdUnitEntity[] };
type PublisherWebsite = Awaited<ReturnType<typeof apiClient.getWebsites>>[number];
const fieldStyle: React.CSSProperties = { width: '100%', boxSizing: 'border-box', padding: '10px 12px', borderRadius: 6, border: '1px solid #475569', background: '#0f172a', color: '#f8fafc', fontSize: 14 };
const labelStyle: React.CSSProperties = { display: 'grid', gap: 6, color: '#cbd5e1', fontSize: 13 };
const money = (value = 0) => `$${Number(value || 0).toFixed(2)}`;
const appStatusVariant = (status: AppStatus) => status === AppStatus.APPROVED ? 'success' : status === AppStatus.REJECTED ? 'danger' : 'warning';

export default function PublisherDashboardPage() {
  const router = useRouter();
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [apps, setApps] = useState<AppWithUnits[]>([]);
  const [websites, setWebsites] = useState<PublisherWebsite[]>([]);
  const [analytics, setAnalytics] = useState<PublisherAnalytics | null>(null);
  const [loading, setLoading] = useState(true);
  const [showAppForm, setShowAppForm] = useState(false);
  const [showWebsiteForm, setShowWebsiteForm] = useState(false);
  const [unitForApp, setUnitForApp] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [appDraft, setAppDraft] = useState({ name: '', bundleId: '', platform: AppPlatform.ANDROID, storeUrl: '' });
  const [websiteDraft, setWebsiteDraft] = useState({ name: '', domain: '' });
  const [websiteChallenge, setWebsiteChallenge] = useState<{ domain: string; host: string; value: string; instructions: string } | null>(null);
  const [unitDraft, setUnitDraft] = useState({ name: '', format: AdFormat.BANNER, floorCpm: '0.20' });

  const refreshData = useCallback(async () => {
    const [nextApps, nextAnalytics, nextWebsites] = await Promise.all([apiClient.getApps(), apiClient.getAnalytics(), apiClient.getWebsites()]);
    const appsWithUnits = await Promise.all(nextApps.map(async app => ({
      ...app,
      adUnits: await apiClient.getAdUnits(app.id)
    })));
    setApps(appsWithUnits);
    setAnalytics(nextAnalytics);
    setWebsites(nextWebsites);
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
      if (current.role !== UserRole.PUBLISHER) {
        apiClient.clearTokens();
        router.replace('/login');
        return;
      }
      setProfile(current);
      try {
        await refreshData();
      } catch (reason) {
        if (mounted) setError(reason instanceof Error ? reason.message : 'Could not load publisher data.');
      } finally {
        if (mounted) setLoading(false);
      }
    };
    void load();
    return () => { mounted = false; };
  }, [refreshData, router]);

  const registerApp = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError('');
    setSubmitting(true);
    const payload: CreateAppRequest = {
      name: appDraft.name.trim(), bundleId: appDraft.bundleId.trim(), platform: appDraft.platform,
      storeUrl: appDraft.storeUrl.trim() || undefined, isSideloaded: !appDraft.storeUrl.trim()
    };
    try {
      await apiClient.createApp(payload);
      await refreshData();
      setShowAppForm(false);
      setAppDraft({ name: '', bundleId: '', platform: AppPlatform.ANDROID, storeUrl: '' });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Application could not be registered.');
    } finally {
      setSubmitting(false);
    }
  };

  const createUnit = async (event: FormEvent<HTMLFormElement>, appId: string) => {
    event.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      await apiClient.createAdUnit(appId, { name: unitDraft.name.trim(), format: unitDraft.format, floorCpm: Number(unitDraft.floorCpm) });
      await refreshData();
      setUnitForApp(null);
      setUnitDraft({ name: '', format: AdFormat.BANNER, floorCpm: '0.20' });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Ad unit could not be created.');
    } finally {
      setSubmitting(false);
    }
  };

  const registerWebsite = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError('');
    setSubmitting(true);
    const payload: WebsiteRegistrationRequest = {
      name: websiteDraft.name.trim(), domain: websiteDraft.domain.trim(),
      ownershipVerificationMethod: OwnershipVerificationMethod.DNS_TXT
    };
    try {
      const result = await apiClient.registerWebsite(payload);
      const record = result.verificationChallenge.record;
      if (record) setWebsiteChallenge({ domain: result.domain, host: record.host, value: record.value, instructions: result.verificationChallenge.instructions });
      await refreshData();
      setShowWebsiteForm(false);
      setWebsiteDraft({ name: '', domain: '' });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Website could not be registered.');
    } finally {
      setSubmitting(false);
    }
  };

  const verifyWebsite = async (website: PublisherWebsite) => {
    setError('');
    setSubmitting(true);
    try {
      await apiClient.verifyWebsite(website.id);
      await refreshData();
      setWebsiteChallenge(null);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'DNS ownership could not be verified.');
    } finally {
      setSubmitting(false);
    }
  };

  const navItems = [
    { label: 'Publisher overview', href: '/dashboard', active: true },
    { label: 'Register app', href: '#register-app' },
    { label: 'Register website', href: '#register-website' },
    { label: 'SDK setup guide', href: 'http://localhost:4000/api/docs' }
  ];

  if (loading || !profile) return <div style={{ color: '#fff', padding: 40, textAlign: 'center' }}>Loading publisher account…</div>;

  return (
    <DashboardLayout appName="Publisher" userRole={profile.role} userEmail={profile.email} navItems={navItems}
      onLogout={() => { apiClient.clearTokens(); router.push('/login'); }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 16, marginBottom: 24 }}>
        <div><h1 style={{ fontSize: 24, margin: 0 }}>Publisher overview</h1><p style={{ color: '#94a3b8', margin: '6px 0 0' }}>{profile.companyName || profile.fullName} · verified events and ledger earnings</p></div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}><Button onClick={() => setShowAppForm(value => !value)}>{showAppForm ? 'Close app form' : 'Register app'}</Button><Button variant="outline" onClick={() => setShowWebsiteForm(value => !value)}>{showWebsiteForm ? 'Close website form' : 'Register website'}</Button></div>
      </div>

      {error && <div role="alert" style={{ marginBottom: 16, padding: 12, borderRadius: 6, color: '#fecaca', background: 'rgba(220,38,38,.16)' }}>{error}</div>}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 16, marginBottom: 24 }}>
        <Card title="Finalized balance"><strong style={{ display: 'block', fontSize: 26, marginTop: 8 }}>{money(analytics?.finalizedBalance)}</strong><small style={{ color: '#94a3b8' }}>Available in the earnings ledger</small></Card>
        <Card title="Estimated earnings"><strong style={{ display: 'block', fontSize: 26, marginTop: 8 }}>{money(analytics?.estimatedEarnings)}</strong><small style={{ color: '#94a3b8' }}>Valid, non-test events only</small></Card>
        <Card title="Valid impressions"><strong style={{ display: 'block', fontSize: 26, marginTop: 8 }}>{(analytics?.totalImpressions || 0).toLocaleString()}</strong><small style={{ color: '#94a3b8' }}>{(analytics?.totalClicks || 0).toLocaleString()} clicks · {analytics?.ctr || 0}% CTR</small></Card>
        <Card title="Network eCPM"><strong style={{ display: 'block', fontSize: 26, marginTop: 8 }}>{money(analytics?.eCpm)}</strong><small style={{ color: '#94a3b8' }}>Calculated from recorded events</small></Card>
      </div>

      {showAppForm && <div id="register-app" style={{ marginBottom: 24 }}><Card title="Register a mobile application" subtitle="New app inventory starts in review and serves test ads until approved.">
        <form onSubmit={registerApp} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 14 }}>
          <label style={labelStyle}>Display name<input required maxLength={120} style={fieldStyle} value={appDraft.name} onChange={e => setAppDraft({ ...appDraft, name: e.target.value })} /></label>
          <label style={labelStyle}>Package name or domain<input required style={fieldStyle} placeholder="com.example.game or example.com" value={appDraft.bundleId} onChange={e => setAppDraft({ ...appDraft, bundleId: e.target.value })} /></label>
          <label style={labelStyle}>Platform<select style={fieldStyle} value={appDraft.platform} onChange={e => setAppDraft({ ...appDraft, platform: e.target.value as AppPlatform })}>{[AppPlatform.ANDROID, AppPlatform.IOS].map(platform => <option key={platform} value={platform}>{platform}</option>)}</select></label>
          <label style={labelStyle}>Store URL (optional)<input type="url" style={fieldStyle} value={appDraft.storeUrl} onChange={e => setAppDraft({ ...appDraft, storeUrl: e.target.value })} /></label>
          <div style={{ gridColumn: '1 / -1' }}><Button type="submit" isLoading={submitting}>Register for review</Button></div>
        </form>
      </Card></div>}

      {showWebsiteForm && <div id="register-website" style={{ marginBottom: 24 }}><Card title="Register a website" subtitle="Ownership is checked against a DNS TXT challenge before the site can enter app review.">
        <form onSubmit={registerWebsite} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 14 }}>
          <label style={labelStyle}>Website name<input required style={fieldStyle} value={websiteDraft.name} onChange={e => setWebsiteDraft({ ...websiteDraft, name: e.target.value })} /></label>
          <label style={labelStyle}>Domain<input required style={fieldStyle} placeholder="example.com" value={websiteDraft.domain} onChange={e => setWebsiteDraft({ ...websiteDraft, domain: e.target.value })} /></label>
          <div style={{ display: 'flex', alignItems: 'end' }}><Button type="submit" isLoading={submitting}>Create DNS challenge</Button></div>
        </form>
      </Card></div>}

      {websiteChallenge && <div style={{ marginBottom: 24 }}><Card title={`Verify ${websiteChallenge.domain}`} subtitle={websiteChallenge.instructions}>
        <div style={{ display: 'grid', gap: 8, padding: 14, border: '1px solid #334155', borderRadius: 8, fontSize: 13 }}><div>Record type: <strong>TXT</strong></div><div>Host: <code style={{ color: '#7dd3fc' }}>{websiteChallenge.host}</code></div><div>Value: <code style={{ color: '#7dd3fc' }}>{websiteChallenge.value}</code></div></div>
      </Card></div>}

      <Card title={`Your inventory · ${apps.length}`} subtitle="Create ad units to receive placement IDs for SDK integration.">
        {apps.length === 0 ? <div style={{ padding: 32, textAlign: 'center', color: '#94a3b8' }}>No inventory registered yet. Add an app or website to begin.</div> : <div style={{ display: 'grid', gap: 14 }}>
          {apps.map(app => <section key={app.id} style={{ border: '1px solid #334155', borderRadius: 8, padding: 16 }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
              <div><strong>{app.name}</strong><div style={{ color: '#94a3b8', fontSize: 13, marginTop: 5 }}>{app.platform} · {app.bundleId}</div><div style={{ color: '#64748b', fontSize: 12, marginTop: 4 }}>App ID: {app.id}</div></div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}><Badge variant={appStatusVariant(app.status)}>{app.status}</Badge><Button size="sm" variant="outline" onClick={() => setUnitForApp(unitForApp === app.id ? null : app.id)}>Create ad unit</Button></div>
            </div>
            {unitForApp === app.id && <form onSubmit={event => void createUnit(event, app.id)} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12, marginTop: 16, paddingTop: 16, borderTop: '1px solid #334155' }}>
              <label style={labelStyle}>Placement name<input required style={fieldStyle} value={unitDraft.name} onChange={e => setUnitDraft({ ...unitDraft, name: e.target.value })} /></label>
              <label style={labelStyle}>Format<select style={fieldStyle} value={unitDraft.format} onChange={e => setUnitDraft({ ...unitDraft, format: e.target.value as AdFormat })}>{Object.values(AdFormat).map(format => <option key={format} value={format}>{format}</option>)}</select></label>
              <label style={labelStyle}>Floor CPM (USD)<input required type="number" min="0.01" step="0.01" style={fieldStyle} value={unitDraft.floorCpm} onChange={e => setUnitDraft({ ...unitDraft, floorCpm: e.target.value })} /></label>
              <div style={{ display: 'flex', alignItems: 'end' }}><Button type="submit" isLoading={submitting}>Create placement</Button></div>
            </form>}
            <div style={{ display: 'grid', gap: 8, marginTop: 14 }}>
              {app.adUnits.length === 0 ? <div style={{ color: '#64748b', fontSize: 13 }}>No ad placements created.</div> : app.adUnits.map(unit => <div key={unit.id} style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: 8, borderTop: '1px solid #1e293b', paddingTop: 9, fontSize: 13 }}><span>{unit.name} · {unit.format} · Floor {money(unit.floorCpm)} CPM</span><code style={{ color: '#7dd3fc' }}>{unit.id}</code></div>)}
            </div>
          </section>)}
        </div>}
      </Card>
      <div style={{ marginTop: 20 }}><Card title={`Your websites · ${websites.length}`} subtitle="Add the DNS TXT record shown at registration, then run the ownership check.">
        {websites.length === 0 ? <p style={{ color: '#94a3b8', margin: 0 }}>No websites registered yet.</p> : <div style={{ display: 'grid', gap: 10 }}>{websites.map(website => <div key={website.id} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12, border: '1px solid #334155', borderRadius: 8, padding: 14 }}><div><strong>{website.name}</strong><div style={{ color: '#94a3b8', fontSize: 13, marginTop: 5 }}>{website.domain} · DNS TXT · {website.challengeVerified ? 'ownership confirmed' : 'verification pending'}</div>{!website.challengeVerified && <div style={{ color: '#64748b', fontSize: 12, marginTop: 4 }}>TXT host <code>{`_admost-verify.${website.domain}`}</code> · value <code>{website.challengeToken}</code></div>}<div style={{ color: '#64748b', fontSize: 12, marginTop: 4 }}>Website ID: {website.id}</div></div><div style={{ display: 'flex', alignItems: 'center', gap: 10 }}><Badge variant={website.challengeVerified ? 'success' : 'warning'}>{website.status}</Badge>{!website.challengeVerified && <Button size="sm" variant="outline" isLoading={submitting} onClick={() => void verifyWebsite(website)}>Verify DNS TXT</Button>}</div></div>)}</div>}
      </Card></div>
      <p style={{ color: '#64748b', fontSize: 12, marginTop: 16 }}>Only recorded, valid production events affect earnings. Test mode events do not generate revenue.</p>
    </DashboardLayout>
  );
}
