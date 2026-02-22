import React from 'react';

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'outline' | 'ghost';
  size?: 'sm' | 'md' | 'lg';
  isLoading?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ variant = 'primary', size = 'md', isLoading = false, disabled, children, className = '', ...props }, ref) => {
    const baseStyles = 'font-medium rounded-lg transition-colors duration-200 flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed';
    
    const variantStyles = {
      primary: 'bg-[#2d2a26] text-[#fbfaf7] hover:bg-[#3d3a35] shadow-sm',
      secondary: 'bg-[#efeee8] text-[#2d2a26] hover:bg-[#e6e2d6]',
      outline: 'border border-[#e6e2d6] text-[#5c574f] hover:bg-[#f5f5f0] shadow-sm',
      ghost: 'text-[#8c8579] hover:bg-[#f5f5f0] hover:text-[#2d2a26]',
    };

    const sizeStyles = {
      sm: 'px-3 py-1.5 text-sm',
      md: 'px-4 py-2 text-base',
      lg: 'px-6 py-3 text-lg',
    };

    return (
      <button
        ref={ref}
        disabled={disabled || isLoading}
        className={`${baseStyles} ${variantStyles[variant]} ${sizeStyles[size]} ${className}`}
        {...props}
      >
        {isLoading && <span className="animate-spin">◌</span>}
        {children}
      </button>
    );
  }
);

Button.displayName = 'Button';
