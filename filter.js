// Message filter. Add more words to the lists below whenever you spot new ones.
//
// STRONG: long, unambiguous words. Blocked even inside a longer word ("fuckyou").
// WORDS:  short words. Blocked only as a whole word, so normal words are safe.

const STRONG_LATIN = [
  'fuck', 'motherfucker', 'bitch', 'pussy', 'porn', 'blowjob', 'handjob', 'nudes',
  'madarchod', 'bhenchod', 'behenchod', 'bainchod', 'bhosdi', 'bhosda', 'bokachoda',
  'khanki', 'magir', 'haramjada', 'haramzada', 'harami', 'kuttarbacha', 'shuorer',
  'gandu', 'gaandu', 'chudi', 'chudbo', 'chudmu', 'chodbo',
];

const WORDS_LATIN = [
  'sex', 'sexy', 'nude', 'dick', 'cock', 'cum', 'slut', 'whore', 'horny', 'xxx',
  'boob', 'boobs', 'tit', 'tits', 'ass', 'asshole', 'arsehole', 'shit', 'bastard',
  'mc', 'bc', 'bal', 'baal', 'lora', 'lawra', 'lund', 'magi', 'chod', 'choda', 'chuda',
  'kutta', 'kuttar', 'shuor', 'suor', 'randi', 'beshya', 'fck', 'fuk', 'fuking',
];

const STRONG_BN = [
  'চুদ', 'মাগি', 'মাগী', 'খানকি', 'খানকী', 'হারামি', 'হারামজাদা', 'গান্ডু', 'গাণ্ডু',
  'শুয়োর', 'মাদারচোদ', 'বাইনচোদ', 'ভোদা', 'বেশ্যা', 'রান্ডি',
];

const WORDS_BN = ['বাল', 'সেক্স', 'পর্ন', 'চোদা', 'চোদে', 'চোদি', 'কুত্তা', 'কুত্তার'];

const norm = (s) =>
  s
    .normalize('NFKD')
    .replace(/[\u0300-\u036f\u200b-\u200f\u2060\ufeff\u00ad]/g, '')
    .normalize('NFC')
    .toLowerCase();

const STRONG = [...STRONG_LATIN, ...STRONG_BN].map(norm);
const WORDS = new Set([...WORDS_LATIN, ...WORDS_BN].map(norm));
const LEET = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', '@': 'a', $: 's' };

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

// Catches "f u c k", "f.u.c.k", "f*u*c*k"
function spacedOut(s) {
  const out = [];
  const re = /(?:^|[^a-z])((?:[a-z][\s._*\-]+){2,}[a-z])(?=$|[^a-z])/g;
  let m;
  while ((m = re.exec(s))) out.push(m[1].replace(/[^a-z]/g, ''));
  return out;
}

function hasBadWord(text) {
  const n = norm(text);
  const leet = n.replace(/[013457@$]/g, (c) => LEET[c]);
  const bases = [n, leet];
  const variants = [];
  for (const b of bases) {
    variants.push(b, b.replace(/(.)\1{2,}/g, '$1'), ...spacedOut(b));
  }
  for (const v of variants) {
    const words = v.split(/[^a-z\u0980-\u09ff]+/).filter(Boolean);
    if (words.some((w) => WORDS.has(w))) return true;
    if (STRONG.some((x) => v.includes(x))) return true;
  }
  return false;
}

function checkMessage(text) {
  if (hasLink(text)) return "Links aren't allowed here.";
  if (hasBadWord(text)) return "Message not sent. Abusive or sexual words aren't allowed.";
  return null;
}

module.exports = { checkMessage };
