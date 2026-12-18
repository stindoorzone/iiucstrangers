'use strict';
// Message filter. Add more words to the lists below whenever you spot new ones.
//
// How it works (in order):
//  1. Text is cleaned: accents, full-width and look-alike letters (Cyrillic/Greek),
//     zero-width characters, leetspeak (sh1t, $hit, @ss), symbols inside a word (f.u.c.k, f-u-c-k).
//  2. Masked words are expanded: "f*ck", "b!tch", "s**t" are tried with every likely letter.
//  3. Stretched words are squeezed: "fuuuuck", "shiit".
//  4. Split words are glued back: "f u c k", "fu ck", "bi tch".
//  5. Common respellings are caught by patterns (RULES): fuk, fvck, phuck, fcuk, biatch, cunt...
//  6. A few respellings that are also normal words (puck, fack) are blocked only when aimed
//     at someone: "puck you", "fack off".
//
// SUBSTR: long, unambiguous words. Blocked even inside a longer word ("fuckyou").
// WORDS:  short words. Blocked only as a whole word, so normal words stay safe.
// ALLOW:  innocent words that contain a blocked pattern (Scunthorpe problem).

const SUBSTR_LATIN = [
  'fuck', 'motherfucker', 'bitch', 'pussy', 'porn', 'blowjob', 'handjob', 'nudes',
  'madarchod', 'bhenchod', 'behenchod', 'bainchod', 'bhosdi', 'bhosda', 'bhosdike', 'bokachoda',
  'khanki', 'magir', 'haramjada', 'haramzada', 'harami', 'haramkhor', 'kuttarbacha',
  'kuttarbaccha', 'kuttarbachha', 'shuorer', 'suorer', 'shuarer', 'suarer', 'gandu', 'gaandu',
  'gandmar', 'chudi', 'chudbo', 'chudmu', 'chodbo', 'chutiya', 'chutia', 'chutiye', 'faggot',
];

const WORDS_LATIN = [
  'sex', 'sexy', 'nude', 'dick', 'cock', 'cum', 'slut', 'whore', 'horny', 'xxx',
  'boob', 'boobs', 'tit', 'tits', 'ass', 'asshole', 'arsehole', 'shit', 'bastard',
  'mc', 'bc', 'bal', 'baal', 'lora', 'lawra', 'lund', 'magi', 'chod', 'choda', 'chuda',
  'kutta', 'kuttar', 'shuor', 'suor', 'shuar', 'suar', 'shuyor', 'randi', 'beshya',
  'fck', 'fuk', 'fuking', 'fag', 'retard', 'retarded', 'stfu', 'kys', 'bich', 'dik', 'dikk',
  'cok', 'gand', 'gaand', 'chut', 'lauda', 'laude', 'lavda', 'loda', 'lodu', 'bsdk', 'mkc',
  'bkl', 'hagu', 'hagis', 'pukki', 'pukir', 'nigga', 'nigger', 'cunt',
];

const SUBSTR_BN = [
  'চুদ', 'মাগি', 'মাগী', 'খানকি', 'খানকী', 'হারামি', 'হারামজাদা', 'গান্ডু', 'গাণ্ডু',
  'শুয়োর', 'মাদারচোদ', 'বাইনচোদ', 'ভোদা', 'বেশ্যা', 'রান্ডি', 'বোকাচোদা', 'বোকাচুদা',
  'চুতমারানি', 'চুতিয়া', 'ফাকিং',
];

const WORDS_BN = [
  'বাল', 'বালের', 'বালটা', 'সেক্স', 'পর্ন', 'চোদা', 'চোদে', 'চোদি', 'কুত্তা', 'কুত্তার',
  'হাগু', 'হাগিস',
];

// Patterns for respellings. Each one is tested inside a word.
const RULES = [
  /(?:f|ph)(?:[uv]+c*k+|c+[uv]*k+|[uv]+cc+)/, // fuck fuk fvck fck fcuk phuck fucc
  /sh[iy]+t/, //                                 shit shyt shiit
  /b[ie]a?tch/, //                               bitch biatch betch
  /pus{1,2}y/, //                                pussy pusy
  /c[uv]nt/, //                                  cunt cvnt
  /nigg(?:er|a|ah|uh|az)/, //                    n-word
  /fagg?ot/, //                                  faggot
  /b[ae]st[ae]?rd/, //                           bastard bastrd basterd
  /bl[o]+w?jo?b/, //                             blowjob blojob
  /m[ao]d[ae]?h?rch?[ou]d/, //                   madarchod maderchod madharchud
  /b[a-z]{0,5}n+ch[ou]d/, //                     bhenchod behenchod banchod bainchod
  /bok[ao]ch[ou]d/, //                           bokachoda bokachuda
  /kh+a+nk[iey]/, //                             khanki khankir
  /^ch[ou]+d(?:[a-z]{0,4})$/, //                 chod chuda chodbo chudish
  /ch[ou]t[iy]+[ay]/, //                         chutiya chutia
];

// Respellings that are also normal words ("puck", "fak"). Blocked only when aimed at someone.
const AIMED = /(?:^| )(?:p[uo]c?k+|f[ao]c?k+|fak|fuc|fvc)\s+(?:you|yu|ya|u|zou|zu|ur|off|them|him|her|this)(?: |$)/;
const PHRASES = [/(?:^| )kill\s+(?:yo)?u?r\s*self(?: |$)/, /(?:^| )go\s+kill\s+yourself/];

const ALLOW = [
  'scunthorpe', 'pussycat', 'pussyfoot', 'pussywillow', 'shitake', 'shiitake', 'fukushima',
  'fukuoka', 'fukui', 'fukuchi', 'phukan', 'fukuyama', 'retardant', 'niggardly', 'niggard', 'cuntry',
];

// ---------------------------------------------------------------------------

const LEET = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't' };
const CONFUSABLES = {
  'ƒ': 'f', 'ß': 'ss', 'ø': 'o', 'đ': 'd', 'ł': 'l', 'ı': 'i',
  'а': 'a', 'е': 'e', 'о': 'o', 'р': 'p', 'с': 'c', 'у': 'y', 'х': 'x', 'і': 'i', 'ѕ': 's', 'к': 'k',
  'α': 'a', 'ε': 'e', 'ο': 'o', 'ρ': 'p', 'ι': 'i', 'κ': 'k', 'υ': 'u', 'ν': 'v', 'τ': 't',
};
const LATIN_ALPHA = ['', ...'aeiouyckrnstdhlm'];
const BN_ALPHA = ['', ...'অআইঈউঊএঐওঔকখগঘঙচছজঝঞটঠডঢণতথদধনপফবভমযরলশষসহািীুূেৈোৌ্ংড়ঢ়য়'];

const L = '[a-z\\u0980-\\u09ff]';
const BN = /[\u0980-\u09ff]/;
const cp = (s) => [...s].length;

const norm = (s) =>
  s
    .normalize('NFKD')
    .replace(/[\u0300-\u036f\u200b-\u200f\u2060\ufeff\u00ad]/g, '')
    .normalize('NFC')
    .toLowerCase()
    .replace(/[^\x00-\x7f\u0980-\u09ff]/g, (c) => CONFUSABLES[c] || c);

const ALLOW_RE = new RegExp(ALLOW.join('|'), 'g');
const SUBSTR = [...SUBSTR_LATIN, ...SUBSTR_BN].map(norm);
const WORDS = new Set([...WORDS_LATIN, ...WORDS_BN].map(norm));

function hasLink(text) {
  const s = norm(text);
  return (
    /(https?:|ftp:|www\.|www\s*\.)/.test(s) ||
    /\b(t\.me|wa\.me|m\.me|fb\.me|bit\.ly|tinyurl|discord\.gg|youtu\.be)\b/.test(s) ||
    /[a-z0-9-]{2,}(\s*\.|\s*\(dot\)|\s*\[dot\]|\s+dot\s+)(com|net|org|bd|edu|io|xyz|info|app|link|ly|gg|site|online|shop|store|live|page|dev|ai|fm)\b/.test(
      s
    )
  );
}

// One whitespace-free chunk -> cleaned token ('*' marks a masked letter).
function prep(raw) {
  let t = raw.replace(/@/g, 'a').replace(/\$/g, 's');
  if (new RegExp(L).test(t)) t = t.replace(/[013457]/g, (d) => LEET[d]);
  t = t.replace(new RegExp(`(?<=${L})[._\\-'’\`·•]+(?=${L})`, 'g'), ''); // f.u.c.k -> fuck
  t = t.replace(new RegExp(`(?<=${L})[*#%?!|^~+]+(?=${L})`, 'g'), '*'); // f*ck, b!tch
  t = t.replace(new RegExp(`(?<=${L})[*#%]+$`), '*'); // f***
  t = t.replace(/^[^a-z0-9\u0980-\u09ff]+/, '').replace(/[^a-z0-9\u0980-\u09ff*]+$/, '');
  return t.replace(/\*{2,}/g, (m) => '*'.repeat(Math.min(m.length, 3)));
}

const squeeze3 = (s) => s.replace(/(.)\1{2,}/gu, '$1'); // fuuuck -> fuck
const squeeze2 = (s) => s.replace(/(.)\1+/gu, '$1'); //    shiit  -> shit
const forms = (t) => {
  t = t.replace(ALLOW_RE, '');
  return [...new Set([t, squeeze3(t), squeeze2(t)])];
};

function ruleHit(f, anchored) {
  f = f.replace(ALLOW_RE, '');
  if (!f) return false;
  for (const re of RULES) {
    const m = re.exec(f);
    if (m && (!anchored || m.index === 0)) return true;
  }
  for (const s of SUBSTR) {
    const i = f.indexOf(s);
    if (i !== -1 && (!anchored || i === 0)) return true;
  }
  return false;
}

function wordHit(f) {
  f = f.replace(ALLOW_RE, '');
  if (WORDS.has(f)) return true;
  if (f.length >= 4 && f.endsWith('s') && WORDS.has(f.slice(0, -1))) return true;
  if (f.length >= 5 && f.endsWith('es') && WORDS.has(f.slice(0, -2))) return true;
  return false;
}

function expand(t) {
  const n = (t.match(/\*/g) || []).length;
  if (!n || n > 3 || t.length > 25 || t.replace(/\*/g, '').length < 1) return [];
  const alpha = BN.test(t) ? BN_ALPHA : LATIN_ALPHA;
  let out = [t];
  while (out.some((x) => x.includes('*')))
    out = out.flatMap((x) => (x.includes('*') ? alpha.map((a) => x.replace('*', a)) : [x]));
  return out;
}

function hasBadWord(text) {
  const tokens = norm(text).split(/\s+/).map(prep).filter(Boolean);
  let wild = 0;

  // single tokens
  for (const t of tokens) {
    if (t.includes('*')) {
      if (++wild > 3) continue;
      if (expand(t).some((e) => ruleHit(e, false) || wordHit(e))) return true;
      continue;
    }
    const fs = forms(t);
    if (fs.some((f) => ruleHit(f, false))) return true;
    if (wordHit(t) || wordHit(squeeze3(t))) return true;
  }

  // split words: "f u c k", "fu ck", "bi tch", "d ick"
  for (let i = 0; i < tokens.length; i++) {
    const first = tokens[i];
    const bn = BN.test(first);
    if (first.includes('*') || cp(first) > (bn ? 2 : 3)) continue;
    let acc = first;
    let singles = cp(first) === 1;
    for (let j = i + 1; j < Math.min(tokens.length, i + 5); j++) {
      const tok = tokens[j];
      if (tok.includes('*') || cp(tok) > (bn ? 2 : 4)) break;
      acc += tok;
      singles = singles && cp(tok) === 1;
      if (forms(acc).some((f) => ruleHit(f, true))) return true;
      if (acc.length >= 4 && !bn && forms(acc).some((f) => WORDS.has(f))) return true;
      if (singles && j - i >= 2 && WORDS.has(acc)) return true;
    }
  }

  // respellings that are also normal words, blocked only when aimed at someone
  const flat = tokens.map(squeeze3).join(' ');
  return AIMED.test(flat) || PHRASES.some((re) => re.test(flat));
}

// Returns null if fine, or { kind, message }.
function checkMessage(text) {
  if (hasLink(text)) return { kind: 'link', message: "Links aren't allowed here." };
  if (hasBadWord(text))
    return { kind: 'abuse', message: "Message not sent. Abusive or sexual words aren't allowed." };
  return null;
}

module.exports = { checkMessage };
