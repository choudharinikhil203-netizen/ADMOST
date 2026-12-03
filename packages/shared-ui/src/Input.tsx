import React from 'react';

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
  helperText?: string;
}

export const Input: React.FC<InputProps> = ({
  label,
  error,
  helperText,
  style,
  id,
  ...props
}) => {
  const inputId = id || (label ? label.toLowerCase().replace(/\s+/g, '-') : undefined);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', marginBottom: '16px', width: '100%' }}>
      {label && (
        <label
          htmlFor={inputId}
          style={{
            fontSize: '13px',
            fontWeight: 500,
            color: '#cbd5e1',
            marginBottom: '6px'
          }}
        >
          {label}
        </label>
      )}
      <input
        id={inputId}
        style={{
          backgroundColor: '#0f172a',
          color: '#f8fafc',
          border: error ? '1px solid #ef4444' : '1px solid #334155',
          borderRadius: '6px',
          padding: '10px 14px',
          fontSize: '14px',
          outline: 'none',
          boxSizing: 'border-box',
          width: '100%',
          ...style
        }}
        {...props}
      />
      {error && (
        <span style={{ fontSize: '12px', color: '#ef4444', marginTop: '4px' }}>
          {error}
        </span>
      )}
      {!error && helperText && (
        <span style={{ fontSize: '12px', color: '#94a3b8', marginTop: '4px' }}>
          {helperText}
        </span>
      )}
    </div>
  );
};
