// Discogs: wie viele Leute eine CD-Ausgabe haben oder suchen, Bewertung und günstigstes Angebot (in Euro).
// Ohne Anmeldung erlaubt Discogs etwa 25 Anfragen pro Minute – darum eine Warteschlange.
// Mit einem persönlichen Token (Einstellungen) sind es 60 pro Minute.
import { getSetting } from './db.js';
import { sleep } from './util.js';

const API = 'https://api.discogs.com';
let last = 0;
let chain = Promise.resolve();

async function call(path) {
  const token = (await getSetting('discogsToken', '')).trim();
  const gap = token ? 1100 : 2500;
  const job = async () => {
    for (let attempt = 0; attempt < 3; attempt++) {
      const wait = Math.max(0, last + gap - Date.now());
      if (wait) await sleep(wait);
      last = Date.now();
      let res;
      try {
        res = await fetch(`${API}${path}`, token ? { headers: { Authorization: `Discogs token=${token}` } } : undefined);
      } catch {
        throw new Error('Discogs ist gerade nicht erreichbar.');
      }
      if (res.status === 429) { await sleep(8000 * (attempt + 1)); continue; }
      if (res.status === 404) return null;
      if (!res.ok) throw new Error(`Discogs antwortet nicht (${res.status}).`);
      return res.json();
    }
    throw new Error('Discogs bremst gerade – später nochmal versuchen.');
  };
  const p = chain.then(job, job);
  chain = p.catch(() => {});
  return p;
}

export async function release(id) {
  const d = await call(`/releases/${id}?curr_abbr=EUR`);
  if (!d) return null;
  const c = d.community || {};
  return {
    id: String(id),
    have: c.have || 0,
    want: c.want || 0,
    rating: c.rating?.average || 0,
    ratings: c.rating?.count || 0,
    lowest: typeof d.lowest_price === 'number' ? d.lowest_price : null,
    forSale: d.num_for_sale || 0,
    url: d.uri || `https://www.discogs.com/release/${id}`,
    styles: d.styles || [],
    notes: '',
  };
}

export const releaseUrl = (id) => `https://www.discogs.com/release/${id}`;
