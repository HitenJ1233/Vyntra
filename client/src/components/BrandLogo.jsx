import { useId } from 'react';

export default function BrandLogo({ size = 'md', emblemOnly = false, className = '' }) {
  const uid = useId().replace(/:/g, '');
  const badgeGradId = `vyntra-badge-${uid}`;
  const armGradId = `vyntra-arm-${uid}`;

  return (
    <span className={`brand-lockup brand-lockup-${size} ${className}`.trim()}>
      <span className="brand-mark-svg" aria-hidden="true">
        <svg viewBox="0 0 36 36" fill="none" xmlns="http://www.w3.org/2000/svg">
          <defs>
            <linearGradient id={badgeGradId} x1="2" y1="2" x2="34" y2="34" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#FF1E1E" />
              <stop offset="52%" stopColor="#E50914" />
              <stop offset="100%" stopColor="#B00008" />
            </linearGradient>
            <linearGradient id={armGradId} x1="9" y1="10" x2="18" y2="27" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.92" />
              <stop offset="100%" stopColor="#FFD4D6" stopOpacity="0.72" />
            </linearGradient>
          </defs>
          <rect x="1" y="1" width="34" height="34" rx="10" fill={`url(#${badgeGradId})`} />
          <rect
            x="1.5"
            y="1.5"
            width="33"
            height="33"
            rx="9.5"
            stroke="rgba(255,255,255,0.28)"
            strokeWidth="1"
          />
          <path
            d="M5 10.5C5 6.2 7.2 4.5 11.5 4.5H24.5C28.8 4.5 31 6.2 31 10.5C24.5 12.8 11.5 12.8 5 10.5Z"
            fill="rgba(255,255,255,0.14)"
          />
          <path
            d="M8.6 10.2H13.8L18.5 22.6L15.6 26.6L8.6 10.2Z"
            fill={`url(#${armGradId})`}
          />
          <path
            d="M22.2 10.2H27.4L20.4 26.6H15.6L22.2 10.2Z"
            fill="#FFFFFF"
          />
        </svg>
      </span>
      {!emblemOnly && <span className="brand-word">VYNTRA</span>}
    </span>
  );
}
