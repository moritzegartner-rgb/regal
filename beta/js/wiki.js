// Geschichte zum Album: Zusammenfassung aus Wikipedia (deutsch, sonst englisch) über den Wikidata-Eintrag
const getJson = async (url) => {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), 12000);
  try {
    const res = await fetch(url, { signal: ac.signal });
    if (!res.ok) throw new Error(`Wikipedia antwortet nicht (${res.status}).`);
    return await res.json();
  } finally { clearTimeout(t); }
};

export async function summary(wikidataId) {
  if (!wikidataId) return null;
  const d = await getJson(`https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${wikidataId}&props=sitelinks&format=json&origin=*`);
  const links = d.entities?.[wikidataId]?.sitelinks || {};
  for (const lang of ['de', 'en']) {
    const title = links[`${lang}wiki`]?.title;
    if (!title) continue;
    const s = await getJson(`https://${lang}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title.replace(/ /g, '_'))}`);
    if (s?.extract) return { text: s.extract, url: s.content_urls?.mobile?.page || s.content_urls?.desktop?.page || '', lang };
  }
  return null;
}
