// AuthorSend — personalized message engine (CSV data only, no AI key needed)

// ---------- helpers ----------
export function hashStr(s) {
  let h = 2166136261;
  for (const ch of String(s)) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();

export function firstNameOf(lead) {
  const given = clean(lead.firstName);
  if (given && !/^([A-Za-z]\.)+$/.test(given) && given.length > 1) return given;
  const full = clean(lead.name);
  const f = full.split(' ')[0] || '';
  if (!f || /^([A-Za-z]\.)+$/.test(f) || f.length === 1) return full || 'there';
  return f;
}
export function shortTitle(t) {
  const s = clean(String(t || '').split(/[:(]/)[0]);
  return s || clean(t);
}
function cleanGenre(g) {
  const s = clean(String(g || '').split(/,|&|›|>|\//)[0]).toLowerCase();
  if (!s || /^(fiction|nonfiction|non-fiction|books|kindle|ebooks?|literature)$/.test(s)) return '';
  return s;
}
const PLATFORMS = { goodreads: 'Goodreads', amazon: 'Amazon', bn: 'Barnes & Noble', 'barnes & noble': 'Barnes & Noble' };
function platformName(p) {
  const k = clean(p).toLowerCase();
  return PLATFORMS[k] || (k ? clean(p) : 'Goodreads');
}
function reviewInfo(lead) {
  const plat = platformName(lead.platform);
  const amz = lead.ratings !== '' && lead.ratings != null && !isNaN(Number(lead.ratings)) ? Number(lead.ratings) : null;
  const gr = lead.reviews !== '' && lead.reviews != null && !isNaN(Number(lead.reviews)) ? Number(lead.reviews) : null;
  if (plat === 'Amazon' && amz != null) return { n: amz, label: 'ratings on Amazon' };
  if (gr != null) return { n: gr, label: 'reviews on Goodreads' };
  if (amz != null) return { n: amz, label: 'ratings on Amazon' };
  return { n: null, label: '' };
}

// ---------- services ----------
export const SERVICES = {
  aplus: {
    label: 'Amazon A+ Content',
    short: 'I design Amazon A+ Content, the image banners under your book description that turn browsers into buyers.',
    long: 'the visual banners, character art and comparison panels that sit under your Amazon description. Shoppers who scroll that far are deciding, and A+ Content is what makes the page feel like a bestseller\'s.',
    sample: 'A+ banner',
  },
  quotecards: {
    label: 'Quote Cards',
    short: 'I create quote cards from your best lines and reviews, ready to post on Instagram, Facebook and TikTok.',
    long: 'scroll-stopping graphics built from your strongest lines and reader reactions. They give you weeks of ready-made posts and show new readers the voice of the book in seconds.',
    sample: 'set of quote cards',
  },
  reviews: {
    label: 'Goodreads Reader Reviews',
    short: 'I put books in front of real readers in their genre through ARC outreach, so honest reviews come in naturally.',
    long: 'genuine reader outreach that gets your book into the hands of people who already love your genre. Honest reviews are the social proof that makes a stranger take a chance on you.',
    sample: 'reader outreach plan',
  },
  listopia: {
    label: 'Goodreads Listopia Placement',
    short: 'I get books onto the right Goodreads Listopia lists, one of the few places where readers actively hunt for new authors.',
    long: 'getting your book onto the Goodreads lists your ideal readers browse. Listopia is one of the few places on Goodreads where readers actively hunt for new authors.',
    sample: 'Listopia shortlist',
  },
  description: {
    label: 'Amazon Book Description Rewrite',
    short: 'I rewrite Amazon book descriptions with a hook-first structure that turns visitors into buyers.',
    long: 'a hook-first rewrite of your Amazon blurb. The description does most of the selling on your page, and a sharper first line alone can change how many visitors buy.',
    sample: 'description rewrite',
  },
  website: {
    label: 'Author Website',
    short: 'I build author websites: a clean home for your books, a newsletter signup and links to every store.',
    long: 'a professional home for your books with a newsletter signup and links to every store, so readers who search your name have somewhere to land.',
    sample: 'homepage mockup',
  },
  trailer: {
    label: 'Book Trailer Video',
    short: 'I make short book trailers built for TikTok, Instagram Reels and YouTube Shorts.',
    long: 'a short, cinematic trailer made for TikTok, Reels and Shorts, where a large share of readers now discover their next book.',
    sample: '15-second trailer',
  },
  mockups: {
    label: '3D Book Mockups',
    short: 'I create 3D book mockups and banners for your posts, ads and website.',
    long: 'professional 3D mockups and banners that make every post, ad and newsletter about the book look polished.',
    sample: '3D mockup',
  },
  social: {
    label: 'Social Media Marketing',
    short: 'I run book-focused social media: content, posting and growing an audience around your story.',
    long: 'a steady stream of content built around your book, posted where your readers spend their time, so your audience grows between releases.',
    sample: 'two-week content plan',
  },
  editing: {
    label: 'Editing & Proofreading',
    short: 'I edit and proofread books so every page reads as polished as the cover looks.',
    long: 'careful editing and proofreading so typos and rough patches don\'t cost you reviews.',
    sample: 'edited first page',
  },
  cover: {
    label: 'Book Cover Design',
    short: 'I design book covers that fit the genre and stand out on a crowded Amazon page.',
    long: 'a genre-perfect cover that stands out in a thumbnail-sized search result.',
    sample: 'cover concept',
  },
};
export const DEFAULT_SERVICES = ['aplus', 'quotecards', 'reviews', 'listopia', 'description'];

// ---------- seasons ----------
// auto picks by date; ranges are [month, day] inclusive starts
export const SEASONS = {
  evergreen: {
    label: 'No season (evergreen)',
    hook: () => '',
    long: () => '',
    urgency: '',
    subject: [],
    closing: '',
  },
  newyear: {
    label: 'New Year',
    hook: (c) => `A new year is when readers set reading goals and go looking for new ${c.g}books, so January is a great time to get "${c.book}" in front of them.`,
    long: (c) => `Timing matters too. January is when readers set their reading goals for the year and fill their want-to-read shelves. Authors who show up in those first weeks get added to lists that readers work through all year.`,
    urgency: ' so we can catch readers while they set their reading goals',
    subject: ['New year, new readers for "{book}"', 'A New Year idea for "{book}"'],
    closing: ' and a wonderful year ahead',
  },
  valentines: {
    label: "Valentine's Day",
    hook: (c) => `With Valentine's Day coming, readers are buying books as gifts and looking for stories to fall into${c.genre === 'romance' || /romance|romantasy/.test(c.genre) ? ', and romance is the top seller of the season' : ''}.`,
    long: (c) => `Valentine's season is also a real opportunity. Book sales jump as readers shop for gifts and for themselves, and ${c.g || 'genre '}readers are actively searching for what to read next.`,
    urgency: ' before the Valentine\'s rush',
    subject: ['A Valentine\'s idea for "{book}"', '"{book}" this Valentine\'s'],
    closing: ' and a lovely Valentine\'s season',
  },
  spring: {
    label: 'Spring',
    hook: (c) => `Spring is when a lot of readers reset their TBR piles, and it's a good moment to put "${c.book}" in front of new ${c.g}readers.`,
    long: () => `Spring is a great window too. Readers come out of the winter slump, refresh their TBR piles and start looking for new authors to try.`,
    urgency: ' while readers are refreshing their spring reading lists',
    subject: ['A spring idea for "{book}"'],
    closing: ' and a bright spring',
  },
  mothersday: {
    label: "Mother's Day",
    hook: () => `With Mother's Day coming up, books are one of the most popular gifts, and readers are looking for ones that feel personal.`,
    long: () => `Mother's Day is also a strong gifting moment for books. Shoppers want something thoughtful, and a well-presented book page makes that choice easy.`,
    urgency: ' ahead of Mother\'s Day',
    subject: ['A Mother\'s Day idea for "{book}"'],
    closing: '',
  },
  summer: {
    label: 'Summer reading',
    hook: (c) => `Summer reading season is starting, and readers are filling their beach bags and Kindles with new ${c.g}books.`,
    long: (c) => `Summer is one of the busiest reading seasons of the year. Readers build vacation reading lists, and ${c.g || ''}books with strong pages and social proof get picked first.`,
    urgency: ' in time for summer reading lists',
    subject: ['Summer reading idea for "{book}"', '"{book}" for summer readers'],
    closing: ' and a great summer',
  },
  backtoschool: {
    label: 'Back to school / autumn',
    hook: () => `As autumn starts and routines settle back in, readers return to their reading habits and look for their next book.`,
    long: () => `Autumn is a strong reset point for readers. As routines return, reading picks back up and people go looking for new authors to follow.`,
    urgency: ' while readers settle into their autumn reading',
    subject: ['An autumn idea for "{book}"'],
    closing: ' and a cozy autumn',
  },
  halloween: {
    label: 'Halloween / spooky season',
    hook: (c) => /horror|thriller|paranormal|mystery|gothic|dark/.test(c.genre)
      ? `Spooky season is here, and ${c.genre} is exactly what readers are searching for right now.`
      : `Spooky season is here, and readers are in the mood for atmospheric reads, which is a great hook for "${c.book}".`,
    long: (c) => `October is also one of the best months for ${/horror|thriller|paranormal|mystery|gothic|dark/.test(c.genre) ? c.genre : 'atmospheric'} books. Readers actively search for seasonal reads, and books with strong pages get swept into their October lists.`,
    urgency: ' while readers are hunting for spooky-season reads',
    subject: ['A spooky-season idea for "{book}"'],
    closing: ' and a happy Halloween',
  },
  blackfriday: {
    label: 'Black Friday & Cyber Monday',
    hook: () => `Black Friday and Cyber Monday are coming, and it's the biggest buying week of the year for books, especially gifts and Kindle deals.`,
    long: () => `The timing is important as well. Black Friday and Cyber Monday are the biggest shopping days of the year, and readers stock up on books and Kindle deals for themselves and as gifts.`,
    urgency: ' before Black Friday',
    subject: ['Black Friday idea for "{book}"', 'Getting "{book}" ready for Black Friday'],
    closing: ' and a great holiday season',
  },
  christmas: {
    label: 'Christmas & holidays',
    hook: (c) => `With Christmas coming, readers are buying books as gifts and loading up new Kindles, and ${c.g || ''}books are high on those lists.`,
    long: () => `Christmas is also the biggest gifting season for books. Shoppers are looking for gifts, new Kindle owners are filling their libraries, and books that look ready to gift get chosen first.`,
    urgency: ' before the Christmas rush',
    subject: ['A Christmas idea for "{book}"', 'Getting "{book}" ready for Christmas', '"{book}" this Christmas'],
    closing: ' and a very merry Christmas',
  },
};

const AUTO_RANGES = [
  [[1, 1], 'newyear'], [[1, 21], 'valentines'], [[2, 15], 'spring'], [[5, 1], 'mothersday'],
  [[5, 16], 'summer'], [[8, 11], 'backtoschool'], [[9, 21], 'halloween'], [[11, 1], 'blackfriday'], [[12, 1], 'christmas'],
];
export function autoSeason(date = new Date()) {
  const m = date.getMonth() + 1, d = date.getDate();
  let pick = 'newyear';
  for (const [[sm, sd], id] of AUTO_RANGES) if (m > sm || (m === sm && d >= sd)) pick = id;
  return pick;
}
export function resolveSeason(id) {
  return id === 'auto' || !SEASONS[id] ? autoSeason() : id;
}

// ---------- gap detection ----------
function detectGaps(lead) {
  const gaps = [];
  const { n } = reviewInfo(lead);
  const plat = platformName(lead.platform);
  if (!clean(lead.website)) gaps.push('website');
  if (n != null && n < 50) gaps.push('reviews');
  if (plat === 'Amazon') gaps.push('aplus');
  gaps.push('listopia', 'quotecards', 'description', 'trailer', 'mockups', 'social', 'aplus', 'reviews', 'editing', 'cover');
  return [...new Set(gaps)];
}

function pickServices(lead, enabled) {
  const on = (enabled && enabled.length ? enabled : DEFAULT_SERVICES).filter((s) => SERVICES[s]);
  const ordered = detectGaps(lead).filter((g) => on.includes(g));
  for (const s of on) if (!ordered.includes(s)) ordered.push(s);
  return ordered;
}

function context(lead, settings) {
  const genre = cleanGenre(lead.genre);
  return {
    fn: firstNameOf(lead),
    name: clean(lead.name),
    book: shortTitle(lead.book) || 'your book',
    hasBook: !!shortTitle(lead.book),
    genre,
    g: genre ? `${genre} ` : '',
    plat: platformName(lead.platform),
    website: clean(lead.website),
    type: clean(lead.type).toLowerCase(),
    ...reviewInfo(lead),
    sender: clean(settings.senderName),
    brand: clean(settings.brand),
  };
}

function signature(settings, rnd, pick) {
  return [pick(rnd, ['Best,', 'Warm regards,', 'Cheers,', 'All the best,']), clean(settings.senderName), clean(settings.brand), String(settings.signature || '').trim()]
    .filter(Boolean)
    .join('\n');
}

const pick = (rnd, arr) => arr[Math.floor(rnd() * arr.length)];

// ---------- SHORT ----------
function shortMessage(c, lead, settings, season, rnd) {
  const services = pickServices(lead, settings.services);
  const primary = services[0];
  const S = SERVICES[primary];

  const opener = pick(rnd, [
    `I came across "${c.book}" on ${c.plat} while looking through ${c.g}books, and it caught my eye.`,
    `I found "${c.book}" while browsing ${c.g}titles on ${c.plat} and wanted to reach out.`,
    `I was going through new ${c.g}releases on ${c.plat} and "${c.book}" stood out.`,
  ]);

  const OBS = {
    website: `I couldn't find an author website for you, and that's usually where new readers go right after finishing a book.`,
    reviews: c.n === 0
      ? `I noticed it doesn't have any ${c.label} yet, which usually means the right readers just haven't found it.`
      : `I noticed it has ${c.n} ${c.label} so far, which usually means the right readers just haven't found it yet.`,
    aplus: `Your Amazon page doesn't seem to be using A+ Content yet, the visual section that helps browsers decide to buy.`,
    listopia: `It deserves a spot on the Goodreads lists that ${c.g}readers browse every day.`,
    quotecards: `It has the kind of lines that would make great scroll-stopping posts.`,
    description: `A sharper, hook-first description could help more of the readers who land on your page actually buy.`,
    trailer: `A short trailer could put it in front of the readers who discover books on TikTok and Reels.`,
    mockups: `Professional visuals would make every post and ad about it stop the scroll.`,
    social: `A steady stream of content could keep it in front of new readers every week.`,
    editing: `A final polish pass could help it earn the reviews it deserves.`,
    cover: `A cover refresh could help it stand out in crowded search results.`,
  };

  const seasonHook = SEASONS[season].hook(c);
  const cta = `${pick(rnd, ["If you're open to it, I'd be happy to make", "I'd love to put together", "Happy to create"])} a free ${S.sample} for "${c.book}"${SEASONS[season].urgency}. ${pick(rnd, ['Want me to send it over?', 'Should I go ahead?', 'Would that be helpful?'])}`;

  const body = [
    pick(rnd, [`Hi ${c.fn},`, `Hello ${c.fn},`, `Hey ${c.fn},`]),
    [opener, seasonHook].filter(Boolean).join(' '),
    `${OBS[primary]} ${S.short}`,
    cta,
    signature(settings, rnd, pick),
  ].join('\n\n');

  const subjects = [
    ...SEASONS[season].subject,
    'Quick idea for "{book}"',
    '{first}, a thought on "{book}"',
    'About "{book}" on {plat}',
  ];
  const subject = pick(rnd, subjects).replace(/\{book\}/g, c.book).replace(/\{first\}/g, c.fn).replace(/\{plat\}/g, c.plat);
  return { subject, body, angle: SERVICES[primary].label };
}

// ---------- LONG (standing author format) ----------
function longMessage(c, lead, settings, season, rnd) {
  const services = pickServices(lead, settings.services).slice(0, 5);
  const isTrad = c.type === 'traditional';

  // 1) hook
  const hook = pick(rnd, [
    `I came across "${c.book}" on ${c.plat} while exploring ${c.g}books, and it immediately stood out. ${c.hasBook ? `There's something about a ${c.genre || 'story'} like this that deserves a much bigger audience.` : ''}`,
    `"${c.book}" caught my attention while I was browsing ${c.g}titles on ${c.plat}, and I wanted to reach out personally.`,
    `I've been looking through ${c.g}releases on ${c.plat}, and "${c.book}" is one I kept coming back to.`,
  ]).trim();

  // 2) praise
  const praise = isTrad
    ? `Getting a book written, polished and onto shelves is a real achievement, and it shows in how "${c.book}" is presented. You've done the hardest part: you've told the story.`
    : pick(rnd, [
        `Writing, polishing and publishing a book is a huge achievement, and doing it as an independent author means you've carried every part of it yourself. That takes real commitment, and it shows.`,
        `Bringing a book from idea to published is something most people only talk about doing. You've actually done it, and "${c.book}" is proof of the work and heart you've put in.`,
      ]);

  // 3) gaps
  const gaps = [];
  if (c.n != null) {
    gaps.push(c.n === 0
      ? `Right now "${c.book}" doesn't have any ${c.label} yet. That's not a reflection of the story. It usually means the book simply hasn't been put in front of enough of the right readers, and without early reviews, new readers hesitate to take a chance.`
      : `Right now "${c.book}" has ${c.n} ${c.label}. That's a start, but it usually means the book hasn't reached enough of the right readers yet, and many shoppers won't commit to a book until they see more social proof.`);
  } else {
    gaps.push(`Discoverability is the biggest challenge for most books today. Thousands of new titles appear every week, and even great stories get buried if they're not put in front of the right readers.`);
  }
  gaps.push(`When a reader does land on your book page, you have a few seconds to win them over. The cover, the description and the visuals under it decide whether they click "buy" or keep scrolling, and small improvements there can make a big difference.`);
  gaps.push(c.website
    ? `You already have a website, which is great. The next step is making sure every reader who finds you there, or on ${c.plat}, sees the book presented at its best and has a reason to share it.`
    : `I also couldn't find an author website for you. Readers who enjoy a book often search for the author next, and right now there isn't a place for them to land, join your list or find your other work.`);
  const seasonPara = SEASONS[season].long(c);
  if (seasonPara) gaps.push(seasonPara);

  // 4) services
  const svcLines = services.map((s) => `• ${SERVICES[s].label}: ${SERVICES[s].long}`);
  const svcIntro = pick(rnd, ["Here's how I'd help:", 'This is where I can help:', "Here's what I'd suggest for \"" + c.book + '":']);

  // 5) intro
  const intro = String(settings.intro || '').trim() ||
    `I'm ${c.sender || 'a professional book marketer'}${c.sender ? ', a professional book marketer' : ''}${c.brand ? ` at ${c.brand}` : ''}. I work with authors to get their books discovered, reviewed and bought, using the same strategies that help bestselling titles stand out.`;

  // 6) CTA
  const cta = `If you'd like to get started, just reply "I'm interested to get started" and I'll send over the next steps${SEASONS[season].urgency}.`;

  // 7) closing
  const closing = `Congratulations again on "${c.book}". Wishing you many new readers${SEASONS[season].closing}.`;

  const body = [
    `Hi ${c.fn},`,
    hook,
    praise,
    ...gaps,
    `${svcIntro}\n${svcLines.join('\n')}`,
    intro,
    cta,
    closing,
    signature(settings, rnd, pick),
  ].join('\n\n');

  const subjects = [
    ...SEASONS[season].subject,
    `Helping "{book}" reach more readers`,
    `{first}, an idea to grow "{book}"`,
    `More readers for "{book}"`,
  ];
  const subject = pick(rnd, subjects).replace(/\{book\}/g, c.book).replace(/\{first\}/g, c.fn);
  return { subject, body, angle: services.map((s) => SERVICES[s].label).slice(0, 2).join(' + ') };
}

/**
 * Build the message for one lead.
 * settings: { senderName, brand, signature, intro, services[], length:'short'|'long', season:'auto'|id }
 * regen: extra seed so "Regenerate" gives a new variation
 */
export function buildMessage(lead, settings, regen = 0) {
  if (lead.override && lead.override.subject != null) {
    return { subject: lead.override.subject, body: lead.override.body, angle: 'Edited by you', edited: true };
  }
  const season = resolveSeason(settings.season);
  const rnd = mulberry32(hashStr(`${lead.id}|${lead.email}`) + (lead.seed || 0) * 7919 + regen * 104729);
  const c = context(lead, settings);
  return settings.length === 'long'
    ? longMessage(c, lead, settings, season, rnd)
    : shortMessage(c, lead, settings, season, rnd);
}
