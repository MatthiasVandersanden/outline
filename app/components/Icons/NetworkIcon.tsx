interface Props {
  /** The size of the icon, 24px is default to match standard icons. */
  size?: number;
  /** The color of the icon, defaults to the current text color. */
  color?: string;
}

/**
 * An icon of connected dots, for the graph of documents.
 *
 * @param props the size and the color.
 * @returns the icon.
 */
export function NetworkIcon({ size = 24, color = "currentColor" }: Props) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={color}
      aria-hidden="true"
    >
      <path
        d="M8.5 9.5 15 7M8.6 12.6l5.9 3.3M16.5 9v5.5"
        fill="none"
        stroke={color}
        strokeWidth="1.5"
        strokeLinecap="round"
      />
      <circle cx="7" cy="11" r="2.5" />
      <circle cx="16.5" cy="6.5" r="2.5" />
      <circle cx="16.5" cy="17" r="2.5" />
    </svg>
  );
}
