export function normalizeViewerEmail(email: string): string {
  return String(email || '').trim().toLowerCase().slice(0, 200);
}

/** Must match Firestore rules CEL: email.lower().replace('[^a-z0-9]', '_') */
export function emailToViewerKey(email: string): string {
  return normalizeViewerEmail(email)
    .replace(/[^a-z0-9]/g, '_')
    .slice(0, 96);
}

export function buildViewerInviteId(ownerId: string, viewerEmail: string): string {
  return `${ownerId}__${emailToViewerKey(viewerEmail)}`.slice(0, 128);
}

export function isLikelyValidEmail(email: string): boolean {
  const clean = normalizeViewerEmail(email);
  return clean.length >= 5 && clean.length <= 200 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean);
}
