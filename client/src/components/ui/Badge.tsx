import React from 'react';

interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  variant?: 'default' | 'success' | 'warning' | 'error' | 'info';
  size?: 'sm' | 'md';
}

export const Badge = React.forwardRef<HTMLSpanElement, BadgeProps>(
  ({ variant = 'default', size = 'sm', className = '', ...props }, ref) => {
    const variantStyles = {
      default: 'bg-[#efeee8] text-[#2d2a26] border border-[#e6e2d6]',
      success: 'bg-[#dcfce7] text-[#166534] border border-[#bbf7d0]',
      warning: 'bg-[#fef9c3] text-[#854d0e] border border-[#fef08a]',
      error: 'bg-[#fee2e2] text-[#991b1b] border border-[#fecaca]',
      info: 'bg-[#efeee8] text-[#5c574f] border border-[#e6e2d6]',
    };

    const sizeStyles = {
      sm: 'px-2 py-1 text-xs',
      md: 'px-3 py-1.5 text-sm',
    };

    return (
      <span
        ref={ref}
        className={`inline-flex items-center font-medium rounded-full ${variantStyles[variant]} ${sizeStyles[size]} ${className}`}
        {...props}
      />
    );
  }
);

Badge.displayName = 'Badge';
