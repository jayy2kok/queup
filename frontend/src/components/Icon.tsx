import type { CSSProperties } from 'react';

export interface IconProps {
  /** Material Symbols ligature name, e.g. `arrow_back`. */
  name: string;
  size?: number | string;
  className?: string;
  style?: CSSProperties;
}

/** Material Symbols Outlined icon. The font is loaded in index.html. */
export default function Icon({ name, size = '1.125rem', className, style }: IconProps) {
  return (
    <span
      aria-hidden="true"
      className={['material-symbols-outlined', className].filter(Boolean).join(' ')}
      style={{ fontSize: size, ...style }}
    >
      {name}
    </span>
  );
}
