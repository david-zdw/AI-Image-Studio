export const TAB_COUNT = 4;
export const TRACK_INSET = 3;
export const MIN_TARGET = 48;
export const DRAG_SLOP = 8;
export const DOCK_MAX_WIDTH = 630;
export const DOCK_HEADROOM = 8;
export const DOCK_BOTTOM_GAP = 7;

export const LABEL_SIZE = 13.5;
export const PRESS_SCALE = .97;
// Android touch feedback: reveal quickly, let intentional taps linger longer
// than interrupted gestures, and bound the illuminated area on wide surfaces.
export const PRESS_HOLD_MS = 96;
export const GLOW_IN_MS = 72;
export const GLOW_GROW_MS = 340;
export const GLOW_CONFIRM_MS = 216;
export const GLOW_CANCEL_MS = 120;
export const GLOW_MAX_RADIUS = 156;
export const STANDARD_MS = 240;

const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

// The stamp is local to the touch, but its size is a property of the control.
// Weight height more heavily so a long, shallow control doesn't light end to end.
export function androidGlowRadius(width,height) {
  return clamp(.36 * Math.max(0,width) + .72 * Math.max(0,height),32,GLOW_MAX_RADIUS);
}

export function dockFramePadding(width) {
  const cappedWidth = Math.min(width, DOCK_MAX_WIDTH);
  const preferred = Math.min(20, Math.round(cappedWidth * .05));
  return clamp(Math.floor((cappedWidth - (MIN_TARGET * TAB_COUNT + TRACK_INSET * 2)) / 2), 0, preferred);
}

export function dockRowWidth(width) {
  return Math.max(0, Math.min(width, DOCK_MAX_WIDTH) - 2 * (dockFramePadding(width) + TRACK_INSET));
}

export function dockClearance(width, fontScale = 1) {
  return DOCK_HEADROOM + dockMetrics(dockRowWidth(width), fontScale).preferredHeight + 2 * TRACK_INSET + DOCK_BOTTOM_GAP;
}

export function dockMetrics(rowWidth, fontScale = 1) {
  const step = rowWidth / TAB_COUNT;
  const glyph = step < 56 ? 18 : 21;
  const paddingV = 5;
  const gap = 3;
  const fontSize = clamp(Math.floor(Math.min(12 * fontScale, (step - 8) / 2)), 10, 23);
  const lineHeight = Math.ceil(fontSize * 1.2);
  const preferredHeight = Math.max(MIN_TARGET, glyph + gap + lineHeight + paddingV * 2);
  return {step, glyph, paddingV, gap, fontSize, lineHeight, preferredHeight};
}

export function dragIntent(dx, dy) {
  const x = Math.abs(dx), y = Math.abs(dy);
  if (x >= DRAG_SLOP && x > y * 1.25) return 'horizontal';
  if (y >= DRAG_SLOP && y > x * 1.25) return 'vertical';
  return null;
}

export const limitTravel = (x, max) => clamp(x, 0, max);
export function nearestSegment(x, step, count) {
  return step > 0 && count > 0 ? clamp(Math.round(x / step), 0, count - 1) : 0;
}

// Convert the reference period and bounce to RN's physical parameters.
export function goSpring(periodMs, bounce = 0) {
  const omega = 2 * Math.PI / (periodMs / 1000);
  return {mass:1, stiffness:omega ** 2, damping:2 * omega * (1 - bounce)};
}
