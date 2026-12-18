import { QRCodeSVG } from 'qrcode.react';
import { BRICOLAGE_Q_PATH } from '@/components/Logo';
import styles from './QrCode.module.css';

export interface QrCodeProps {
  value: string;
  size?: number;
  className?: string;
  title?: string;
}

/**
 * Self-contained Meridian Ticket center badge (white halo + Terracotta Signal
 * perforated ticket-stub Q mark) embedded into QR codes via `imageSettings`.
 */
const QR_CENTER_BADGE_URI = `data:image/svg+xml,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">` +
    `<rect width="64" height="64" rx="14" fill="#FFFFFF"/>` +
    `<rect x="5" y="5" width="54" height="54" rx="11" fill="#D94826"/>` +
    `<path d="M12.5 20a3.5 3.5 0 0 1 3.5-3.5h32a3.5 3.5 0 0 1 3.5 3.5v6.2a4.3 4.3 0 0 0 0 11.6V44a3.5 3.5 0 0 1-3.5 3.5H16a3.5 3.5 0 0 1-3.5-3.5v-6.2a4.3 4.3 0 0 0 0-11.6V20Z" fill="#FFFFFF"/>` +
    `<g transform="translate(21, 21.5) scale(0.22)"><path d="${BRICOLAGE_Q_PATH}" fill="#D94826" fill-rule="evenodd"/></g>` +
    `</svg>`,
)}`;

/** High-contrast QR code on a white tile with a centered Meridian Ticket badge. */
export default function QrCode({ value, size = 160, className, title = 'QR code' }: QrCodeProps) {
  const badgeSize = Math.round(size * 0.22);

  return (
    <div
      className={[styles.tile, className].filter(Boolean).join(' ')}
      role="img"
      aria-label={title}
    >
      <QRCodeSVG
        value={value}
        size={size}
        bgColor="#FFFFFF"
        fgColor="#14171A"
        level="H"
        marginSize={1}
        imageSettings={{
          src: QR_CENTER_BADGE_URI,
          width: badgeSize,
          height: badgeSize,
          excavate: true,
        }}
      />
    </div>
  );
}
