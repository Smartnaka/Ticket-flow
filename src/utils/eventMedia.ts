const SEEDED_COVER_BY_ID: Record<string, string> = {
  evt_tech_summit_2026: '/images/tech-summit.jpg',
  evt_afrobeats_fest: '/images/afrobeats-night.jpg',
};

const SEEDED_COVER_BY_URL: Record<string, string> = {
  'https://images.unsplash.com/photo-1540575467063-178a50c2df87?auto=format&fit=crop&w=1200&q=80':
    '/images/tech-summit.jpg',
  'https://images.unsplash.com/photo-1470225620780-dba8ba36b745?auto=format&fit=crop&w=1200&q=80':
    '/images/afrobeats-night.jpg',
};

export function resolveEventCover(event: { id?: string; cover_image?: string | null }): string {
  const raw = (event.cover_image || '').trim();
  if (raw && SEEDED_COVER_BY_URL[raw]) {
    return SEEDED_COVER_BY_URL[raw];
  }
  if (raw) {
    return raw;
  }
  if (event.id && SEEDED_COVER_BY_ID[event.id]) {
    return SEEDED_COVER_BY_ID[event.id];
  }
  return '';
}
