import React from 'react';

interface SeparatorProps extends React.HTMLAttributes<HTMLDivElement> {
  orientation?: 'horizontal' | 'vertical';
}

export const Separator = React.forwardRef<HTMLDivElement, SeparatorProps>(
  ({ orientation = 'horizontal', className = '', ...props }, ref) => {
    const orientationStyles = {
      horizontal: 'h-px w-full bg-slate-200',
      vertical: 'h-full w-px bg-slate-200',
    };

    return (
      <div
        ref={ref}
        className={`${orientationStyles[orientation]} ${className}`}
        {...props}
      />
    );
  }
);

Separator.displayName = 'Separator';
