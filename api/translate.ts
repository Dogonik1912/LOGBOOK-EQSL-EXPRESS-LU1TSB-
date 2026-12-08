const SUPPORTED_LANGUAGES = new Set([
  'es', 'en', 'en-us', 'pt', 'pt-br', 'fr', 'de', 'it', 'nl', 'pl', 'ru', 'uk', 'zh', 'ja', 'ko',
  'ar', 'hi', 'tr', 'sv', 'no', 'da', 'fi', 'cs', 'el', 'ro', 'hu', 'id', 'th',
]);

const cache = new Map<string, string>();

// Amateur-radio terminology for the U.S. English interface.
const EN_US_SOURCE_TERMS: Array<[RegExp, string]> = [
  [/\blibro\s+de\s+guardia\s+digital\b/gi, 'digital logbook'],
  [/\bmi\s+libro\s+de\s+guardia\b/gi, 'my logbook'],
  [/\blibro\s+de\s+guardia\b/gi, 'logbook'],
  [/\barchivo\s+de\s+log\b/gi, 'logbook archive'],
  [/\bregistro\s+de\s+contactos\b/gi, 'QSO log'],
  [/\bindicativo\b/gi, 'callsign'],
  [/\baficionado\s+a\s+la\s+radio\b/gi, 'amateur radio operator'],
  [/\bradioafición\b/gi, 'amateur radio'],
  [/\bpropagación\b/gi, 'radio propagation'],
];
const EN_US_RESULT_TERMS: Array<[RegExp, string]> = [
  [/\b(?:guard\s*log|guard\s*book|radio\s+logbook|log\s+of\s+contacts)\b/gi, 'Logbook'],
  [/\bham\s+radio\b/gi, 'amateur radio'],
];
function normalizeEnUsTranslation(value: string): string {
  return EN_US_RESULT_TERMS.reduce((text, [pattern, replacement]) => text.replace(pattern, replacement), value);
}

export default async function handler(req: any, res: any) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
  const language = typeof req.body?.language === 'string' ? req.body.language.toLowerCase() : '';

  if (!text || text.length > 500 || !SUPPORTED_LANGUAGES.has(language)) {
    return res.status(400).json({ error: 'Invalid translation request' });
  }
  if (language === 'es') return res.status(200).json({ translated: text });

  const sourceText = language === 'en-us' ? EN_US_SOURCE_TERMS.reduce((value, [pattern, replacement]) => value.replace(pattern, replacement), text) : text;
  const cacheKey = language + '\u0000' + sourceText;
  const cached = cache.get(cacheKey);
  if (cached) return res.status(200).json({ translated: cached });

  try {
    const targetLanguage = language === 'en-us' ? 'en' : language;
    const endpoint = 'https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl='
      + encodeURIComponent(targetLanguage) + '&dt=t&q=' + encodeURIComponent(sourceText);
    const upstream = await fetch(endpoint, { headers: { Accept: 'application/json' } });
    if (!upstream.ok) {
      return res.status(502).json({ error: 'Translation provider unavailable' });
    }
    const data = await upstream.json();
    const rawTranslated = Array.isArray(data?.[0])
      ? data[0].map((part: any) => part?.[0] || '').join('')
      : '';
    const translated = language === 'en-us' ? normalizeEnUsTranslation(rawTranslated) : rawTranslated;
    if (!translated) return res.status(502).json({ error: 'Empty translation result' });

    cache.set(cacheKey, translated);
    if (cache.size > 1500) cache.delete(cache.keys().next().value as string);
    return res.status(200).json({ translated });
  } catch {
    return res.status(502).json({ error: 'Translation provider unavailable' });
  }
}
