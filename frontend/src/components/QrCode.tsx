import { QRCodeSVG } from 'qrcode.react';
import styles from './QrCode.module.css';

export interface QrCodeProps {
  value: string;
  size?: number;
  className?: string;
  title?: string;
}

/** High-contrast QR code on a white tile so it scans in either theme. */
export default function QrCode({ value, size = 160, className, title = 'QR code' }: QrCodeProps) {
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
        fgColor="#111315"
        level="M"
        marginSize={1}
      />
    </div>
  );
}
