// Sample library: Blender Foundation open movies (CC BY), streamed from Wikimedia Commons.
// Used by the GitHub Pages / Vercel demo, and by the real back end until Google Drive is set up.
import type { LibraryItem, TitleMeta } from './protocol.ts'

export interface DemoFilm {
  id: string
  title: string
  year: number
  durationSec: number
  synopsis: string
  /** Wikimedia Commons transcode path (after /transcoded/) without the size suffix */
  path: string
}

const C = 'https://upload.wikimedia.org/wikipedia/commons/transcoded/'

export const FILMS: DemoFilm[] = [
  {
    id: 'demo-big-buck-bunny', title: 'Big Buck Bunny', year: 2008, durationSec: 634,
    synopsis: 'A giant, gentle rabbit takes comic revenge on three bullying rodents in a sunny forest.',
    path: 'c/c0/Big_Buck_Bunny_4K.webm/Big_Buck_Bunny_4K.webm',
  },
  {
    id: 'demo-sintel', title: 'Sintel', year: 2010, durationSec: 888,
    synopsis: 'A lonely young woman searches the wild lands for the baby dragon she raised and lost.',
    path: 'f/f1/Sintel_movie_4K.webm/Sintel_movie_4K.webm',
  },
  {
    id: 'demo-tears-of-steel', title: 'Tears of Steel', year: 2012, durationSec: 734,
    synopsis: 'In a future Amsterdam, scientists replay a painful breakup to save the world from robots.',
    path: '1/10/Tears_of_Steel_in_4k_-_Official_Blender_Foundation_release.webm/Tears_of_Steel_in_4k_-_Official_Blender_Foundation_release.webm',
  },
  {
    id: 'demo-elephants-dream', title: 'Elephants Dream', year: 2006, durationSec: 654,
    synopsis: 'Two men explore a vast, surreal machine, and disagree about what it really is.',
    path: 'a/a2/Elephants_Dream_%282006%29.webm/Elephants_Dream_%282006%29.webm',
  },
  {
    id: 'demo-spring', title: 'Spring', year: 2019, durationSec: 464,
    synopsis: 'A shepherd girl and her dog face ancient spirits to bring back the spring.',
    path: 'a/a5/Spring_-_Blender_Open_Movie.webm/Spring_-_Blender_Open_Movie.webm',
  },
  {
    id: 'demo-caminandes-llama-drama', title: 'Caminandes: Llama Drama', year: 2013, durationSec: 90,
    synopsis: 'Koro the llama really wants to get to the other side of a Patagonian road.',
    path: 'd/d0/Caminandes-_Llama_Drama_-_Short_Movie.ogv/Caminandes-_Llama_Drama_-_Short_Movie.ogv',
  },
]

export const filmById = (id: string) => FILMS.find((f) => f.id === id)
export const isSampleId = (id: string) => id.startsWith('demo-')

export const videoUrl = (f: DemoFilm) => `${C}${f.path}.720p.vp9.webm`

const SIZE_PER_SEC = 220_000 // ~1.7 Mbit/s, roughly the 720p transcode

export function itemOf(f: DemoFilm, i: number): LibraryItem {
  return {
    id: f.id,
    kind: 'movie',
    name: `${f.title} (${f.year}) 720p.webm`,
    title: f.title,
    year: f.year,
    size: f.durationSec * SIZE_PER_SEC,
    modified: new Date(Date.UTC(2026, 11, 1 + i)).toISOString(),
    status: 'ready',
    quality: '720p',
  }
}

export const LIBRARY: LibraryItem[] = FILMS.map(itemOf)

export function metaOf(title: string): TitleMeta {
  const f = FILMS.find((x) => x.title.toLowerCase() === title.toLowerCase())
  if (!f) return { title }
  return { title: f.title, year: f.year, synopsis: f.synopsis, runtimeMin: Math.max(1, Math.round(f.durationSec / 60)) }
}
