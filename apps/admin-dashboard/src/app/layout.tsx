import React from 'react';

export const metadata = {
  title: 'QORVYNTARA ADS | Network operations',
  description: 'Review inventory and campaigns, monitor fraud alerts, and audit the ledger'
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body style={{ margin: 0, padding: 0, backgroundColor: '#0f172a', fontFamily: 'Inter, system-ui, sans-serif' }}>
        {children}
      </body>
    </html>
  );
}
