import React from 'react';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'danger' | 'outline';
  size?: 'sm' | 'md' | 'lg';
  isLoading?: boolean;
}

export const Button: React.FC<ButtonProps> = ({
  children,
  variant = 'primary',
  size = 'md',
  isLoading = false,
  disabled,
  style,
  ...props
}) => {
  const baseStyle: React.CSSProperties = {
    fontFamily: 'Inter, system-ui, sans-serif',
    fontWeight: 600,
    borderRadius: '6px',
    border: 'none',
    cursor: disabled || isLoading ? 'not-allowed' : 'pointer',
    opacity: disabled || isLoading ? 0.6 : 1,
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    transition: 'all 0.15s ease-in-out',
    outline: 'none',
    ...style
  };

  const sizeStyles: Record<string, React.CSSProperties> = {
    sm: { padding: '6px 12px', fontSize: '12px' },
    md: { padding: '9px 18px', fontSize: '14px' },
    lg: { padding: '12px 24px', fontSize: '16px' }
  };

  const variantStyles: Record<string, React.CSSProperties> = {
    primary: { backgroundColor: '#2563eb', color: '#ffffff' },
    secondary: { backgroundColor: '#334155', color: '#f8fafc' },
    danger: { backgroundColor: '#dc2626', color: '#ffffff' },
    outline: { backgroundColor: 'transparent', border: '1px solid #475569', color: '#e2e8f0' }
  };

  return (
    <button
      disabled={disabled || isLoading}
      style={{ ...baseStyle, ...sizeStyles[size], ...variantStyles[variant] }}
      {...props}
    >
      {isLoading ? (
        <span style={{ display: 'inline-block', marginRight: 8 }}>⏳ Loading...</span>
      ) : null}
      {children}
    </button>
  );
};
