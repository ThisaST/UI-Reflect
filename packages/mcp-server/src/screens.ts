/** The screens a page can be shown on. */

export interface Screen {
  width: number;
  height: number;
  /** Touch, no hover and a mobile browser name. Without it: a desktop window. */
  device?: "phone" | "tablet";
}

/** Device pixels per CSS pixel. */
export const PIXELS = { phone: 3, tablet: 2 } as const;

/** What `check_ui { mobile: true }` looks at: a small and a common phone, that phone on its side, a tablet. */
export const MOBILE: readonly Screen[] = [
  { width: 360, height: 740, device: "phone" },
  { width: 390, height: 844, device: "phone" },
  { width: 844, height: 390, device: "phone" },
  { width: 768, height: 1024, device: "tablet" },
];

export const DESKTOP: Screen = { width: 1280, height: 900 };

/**
 * The screen meant by a size. Narrow is a phone, and so is a phone's shape on
 * its side; a tablet is only meant when its height is given too, since 768
 * alone is as often a narrow window.
 */
export function screenOf(width: number, height?: number): Screen {
  if (width < 768) return { width, height: height ?? 812, device: "phone" };
  if (height === undefined) return { width, height: 900 };
  if (height < 500 && width < 1000) return { width, height, device: "phone" };
  if (height >= width && width <= 1024) return { width, height, device: "tablet" };
  return { width, height };
}

/** How a screen is called in an answer. The height only matters on its side. */
export const screenName = (s: Screen): string => (s.device && s.width > s.height ? `${s.width}×${s.height}` : String(s.width));
