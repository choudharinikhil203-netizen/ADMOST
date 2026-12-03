import React from 'react';

export type BadgeVariant = 'success' | 'warning' | 'danger' | 'info' | 'neutral';

export interface BadgeProps {
  variant?: BadgeVariant;
  children: React.ReactNode;
}

export const Badge: React.FC<BadgeProps> = ({ variant = 'neutral', children }) => {
  const colorMap: Record<BadgeVariant, { bg: string; text: string; border: string }> = {
    success: { bg: 'rgba(16, 185, 129, 0.15)', text: '#34d399', border: '#059669' },
    warning: { bg: 'rgba(245, 158, 11, 0.15)', text: '#fbbf24', border: '#d97706' },
    danger: { bg: 'rgba(239, 68, 68, 0.15)', text: '#f87171', border: '#dc2626' },
    info: { bg: 'rgba(59, 130, 246, 0.15)', text: '#60a5fa', border: '#2563eb' },
    neutral: { bg: 'rgba(107, 114, 128, 0.15)', text: '#9ca3af', border: '#4b5563' }
  };

  const style = colorMap[variant];

  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        padding: '2px 8px',
        borderRadius: '9999px',
        fontSize: '11px',
        fontWeight: 600,
        textTransform: 'uppercase',
        letterSpacing: '0.05em',
        backgroundColor: style.bg,
        color: style.text,
        border: `1px solid ${style.border}`
      }}
    >
      {children}
    </span>
  );
};
