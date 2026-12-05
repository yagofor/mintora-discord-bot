/**
 * Language-agnostic text helpers for the assistant: accent folding, tokens,
 * a small multilingual stop-word list and a cheap language guess.
 */

const FOLD = { ı: 'i', İ: 'i', ß: 'ss', ё: 'е', œ: 'oe', æ: 'ae' };

/** Lower-cases and strips accents ("Buğday" → "bugday", "ÇİFTÇİ" → "ciftci"). */
export function fold(text) {
  return String(text ?? '')
    .replace(/[ıİßёœæ]/g, (char) => FOLD[char])
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '');
}

const STOP = new Set(
  `
  a an the is are was be to of in on at for and or how what which who where when why does do can i my me you it this that
  much many get make with from about price cost costs worth there any
  bir ve ile ne nasil nedir neden niye nerede nereden kac kaci mi mu mudur midir bu su o icin gibi da de ki ben benim sen
  var yok olur olabilir yapilir yaparim yapabilirim fiyati fiyat kadar hangi kim
  der die das ist sind wie was wo wer warum ein eine und oder fur mit von kann ich mein
  el la los las es son como que donde quien por para un una y o mi puedo cuanto
  le les est sont comment quoi ou qui pourquoi un une et pour avec de du je mon peut combien
  o os as e sao como que onde quem por para um uma meu posso quanto
  и в на что как где кто почему это я мой можно сколько ли
  mintora bot
`
    .split(/\s+/)
    .filter(Boolean),
);

/** Tokens worth matching: folded, no stop words, at least two characters. */
export function tokens(text) {
  return fold(text)
    .replace(/<[@#&!:a-z_0-9]+>/g, ' ')
    .split(/[^\p{L}\p{N}]+/u)
    .filter((token) => token.length >= 2 && !STOP.has(token));
}

/** Damerau-free Levenshtein distance, bounded (returns max + 1 when larger). */
export function distance(a, b, max = 2) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let previous = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i++) {
    const current = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      current[j] = Math.min(
        previous[j] + 1,
        current[j - 1] + 1,
        previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
      if (current[j] < best) best = current[j];
    }
    if (best > max) return max + 1;
    previous = current;
  }
  return previous[b.length];
}

const HINTS = {
  tr: /[ğşı]|\b(nasil|nedir|nerede|kac|neden|hangi|fiyati|nereden|mi|mı)\b/i,
  de: /[äöüß]|\b(wie|was|wo|warum|kann|ich)\b/i,
  es: /[ñ¿¡]|\b(como|cómo|que|qué|donde|dónde|cuanto|cuánto|puedo)\b/i,
  fr: /[àâçèêëîïôœùû]|\b(comment|quoi|où|pourquoi|combien|je)\b/i,
  'pt-BR': /[ãõ]|\b(onde|quanto|posso|voce|você)\b/i,
  ru: /[Ѐ-ӿ]/,
};

/** Best guess of the question's language, or null when it is not clear. */
export function guessLocale(text) {
  const value = String(text ?? '');
  if (HINTS.ru.test(value)) return 'ru';
  for (const locale of ['tr', 'de', 'pt-BR', 'es', 'fr']) if (HINTS[locale].test(value)) return locale;
  return /[^\p{ASCII}]/u.test(value) || !/[a-z]{3,}/i.test(value) ? null : 'en';
}
