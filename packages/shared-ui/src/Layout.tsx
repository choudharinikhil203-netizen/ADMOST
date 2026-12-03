import React from 'react';
import { UserRole } from '@admost/shared-types';

export interface DashboardLayoutProps {
  appName: string;
  userRole: UserRole;
  userEmail: string;
  navItems: { label: string; href: string; active?: boolean }[];
  onLogout?: () => void;
  children: React.ReactNode;
}

export const DashboardLayout: React.FC<DashboardLayoutProps> = ({
  appName,
  userRole,
  userEmail,
  navItems,
  onLogout,
  children
}) => {
  return (
    <div style={{ display: 'flex', minHeight: '100vh', backgroundColor: '#0f172a', color: '#f8fafc', fontFamily: 'Inter, system-ui, sans-serif' }}>
      {/* Sidebar */}
      <aside style={{ width: '260px', backgroundColor: '#1e293b', borderRight: '1px solid #334155', display: 'flex', flexDirection: 'column' }}>
        <div style={{ padding: '24px 20px', borderBottom: '1px solid #334155' }}>
          <div style={{ fontSize: '18px', fontWeight: 800, letterSpacing: '-0.02em', color: '#38bdf8' }}>
            QORVYNTARA ADS
          </div>
          <div style={{ fontSize: '12px', color: '#94a3b8', marginTop: '2px', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
            {appName}
          </div>
        </div>

        <nav style={{ flex: 1, padding: '20px 12px' }}>
          {navItems.map((item, idx) => (
            <a
              key={idx}
              href={item.href}
              style={{
                display: 'block',
                padding: '10px 14px',
                borderRadius: '6px',
                marginBottom: '4px',
                fontSize: '14px',
                fontWeight: item.active ? 600 : 500,
                color: item.active ? '#ffffff' : '#94a3b8',
                backgroundColor: item.active ? '#2563eb' : 'transparent',
                textDecoration: 'none',
                transition: 'background-color 0.15s ease'
              }}
            >
              {item.label}
            </a>
          ))}
        </nav>

        <div style={{ padding: '16px', borderTop: '1px solid #334155', backgroundColor: '#172033' }}>
          <div style={{ fontSize: '12px', color: '#94a3b8', marginBottom: '2px' }}>Signed in as</div>
          <div style={{ fontSize: '13px', fontWeight: 600, color: '#f8fafc', wordBreak: 'break-all' }}>{userEmail}</div>
          <div style={{ fontSize: '11px', color: '#38bdf8', marginTop: '2px', fontWeight: 600 }}>ROLE: {userRole}</div>
          {onLogout && (
            <button
              onClick={onLogout}
              style={{
                marginTop: '12px',
                width: '100%',
                padding: '8px',
                fontSize: '12px',
                fontWeight: 600,
                color: '#f87171',
                backgroundColor: 'rgba(239, 68, 68, 0.1)',
                border: '1px solid rgba(239, 68, 68, 0.3)',
                borderRadius: '4px',
                cursor: 'pointer'
              }}
            >
              Sign Out
            </button>
          )}
        </div>
      </aside>

      {/* Main Content Area */}
      <main style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0 }}>
        <header style={{ height: '64px', borderBottom: '1px solid #334155', display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 32px', backgroundColor: '#1e293b' }}>
          <div style={{ fontSize: '14px', color: '#94a3b8' }}>
            QORVYNTARA ADS &middot; Advertising Network
          </div>
          <div style={{ fontSize: '13px', color: '#94a3b8' }}>Global advertising network</div>
        </header>

        <div style={{ flex: 1, padding: '32px', overflowY: 'auto' }}>
          {children}
        </div>
      </main>
    </div>
  );
};
