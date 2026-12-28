import React from 'react';

interface MetronomeIconProps {
  active?: boolean;
  className?: string;
}

export const MetronomeIcon: React.FC<MetronomeIconProps> = ({
  active = true,
  className = 'h-4 w-4',
}) => (
  <svg
    viewBox="0 0 16 16"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.5"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
    className={className}
  >
    <path d="M5.6 2.5h4.8L13 13.5H3L5.6 2.5Z" />
    <path d="M3.8 11h8.4" />
    <path d="M8 11 11.4 4.2" />
    <circle cx="10.4" cy="6.2" r="1.2" fill="currentColor" stroke="none" />
    {!active && <path d="M2.2 2.2 13.8 13.8" strokeWidth="1.6" />}
  </svg>
);
