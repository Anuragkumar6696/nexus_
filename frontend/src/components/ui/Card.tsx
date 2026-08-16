import { ReactNode } from 'react';

interface CardProps {
  children: ReactNode;
  title?: string;
  subtitle?: string;
  className?: string;
}

export function Card({ children, title, subtitle, className = '' }: CardProps) {
  return (
    <div
      className={`rounded-lg border border-nexus-border bg-nexus-panel p-5 ${className}`}
    >
      {(title || subtitle) && (
        <div className="mb-4">
          {title && <h3 className="text-base font-semibold text-white">{title}</h3>}
          {subtitle && (
            <p className="mt-1 text-sm text-nexus-muted">{subtitle}</p>
          )}
        </div>
      )}
      {children}
    </div>
  );
}

interface CardSectionProps {
  children: ReactNode;
  title?: string;
  className?: string;
}

export function CardSection({ children, title, className = '' }: CardSectionProps) {
  return (
    <div
      className={`border-t border-nexus-border first:border-t-0 pt-4 first:pt-0 mt-4 first:mt-0 ${className}`}
    >
      {title && (
        <h4 className="mb-3 text-sm font-semibold text-white/90">{title}</h4>
      )}
      {children}
    </div>
  );
}

export default Card;
