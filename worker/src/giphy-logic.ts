// GIPHY response → our GifRef shapes (pure). Shared by the Worker (giphy.ts) and the GitHub Pages demo.
import type { GifRef, GifSearchRes } from '../../shared/protocol.ts';

export const GIPHY_API = 'https://api.giphy.com/v1/gifs';

export interface GiphyImage { url?: string; mp4?: string; webp?: string; width?: string | number; height?: string | number }
export interface GiphyGif { id?: string; title?: string; images?: { fixed_width?: GiphyImage } }
export interface GiphyRes { data?: GiphyGif[]; pagination?: { offset?: number; count?: number; total_count?: number } }

/** GIPHY result → our GifRef (null when it has no usable rendition) */
export function mapGif(g: GiphyGif): GifRef | null {
  const fw = g.images?.fixed_width;
  const url = fw?.mp4 || fw?.webp;
  const w = Number(fw?.width);
  const h = Number(fw?.height);
  if (!g.id || !url || !(w > 0) || !(h > 0)) return null;
  return { id: String(g.id), title: String(g.title || '').slice(0, 140), url, w, h };
}

export function mapGiphy(res: GiphyRes, offset: number): GifSearchRes {
  const gifs = (res.data || []).map(mapGif).filter((g): g is GifRef => !!g);
  const p = res.pagination || {};
  const nextOff = offset + (p.count ?? (res.data || []).length);
  const more = (p.count ?? 0) > 0 && (p.total_count == null || nextOff < p.total_count);
  return more ? { gifs, next: String(nextOff) } : { gifs };
}
