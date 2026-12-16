import type { ChapterItem, LibraryProgress, MangaEntry } from '../types/manga';

function makePosterDataUri(
  title: string,
  subtitle: string,
  c1: string,
  c2: string,
  accent: string,
  wide = false
): string {
  const w = wide ? 1200 : 480;
  const h = wide ? 560 : 680;
  const safeTitle = title
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
  const safeSub = subtitle
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
    <defs>
      <linearGradient id="g" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="${c1}"/>
        <stop offset="55%" stop-color="${c2}"/>
        <stop offset="100%" stop-color="#090A0F"/>
      </linearGradient>
      <radialGradient id="glow" cx="72%" cy="28%" r="55%">
        <stop offset="0%" stop-color="${accent}" stop-opacity="0.55"/>
        <stop offset="100%" stop-color="${accent}" stop-opacity="0"/>
      </radialGradient>
    </defs>
    <rect width="100%" height="100%" fill="url(#g)"/>
    <rect width="100%" height="100%" fill="url(#glow)"/>
    <circle cx="${Math.round(w * 0.72)}" cy="${Math.round(h * 0.28)}" r="${Math.round(h * 0.25)}" fill="none" stroke="${accent}" stroke-opacity="0.35" stroke-width="2"/>
    <path d="M0 ${Math.round(h * 0.65)} L${w} ${Math.round(h * 0.42)} L${w} ${h} L0 ${h} Z" fill="#000000" fill-opacity="0.32"/>
    <line x1="36" y1="${h - 135}" x2="${Math.min(w - 36, 220)}" y2="${h - 135}" stroke="${accent}" stroke-width="4" stroke-linecap="round"/>
    <text x="36" y="${h - 86}" font-family="Inter, system-ui, sans-serif" font-weight="800" font-size="${wide ? 48 : 30}" fill="#FFFFFF">${safeTitle}</text>
    <text x="36" y="${h - 46}" font-family="Inter, system-ui, sans-serif" font-weight="600" font-size="${wide ? 22 : 16}" fill="${accent}">${safeSub}</text>
  </svg>`;

  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

export const CURATED_CATALOG: MangaEntry[] = [
  {
    id: 'solo-leveling',
    title: 'Solo Leveling',
    nativeTitle: '나 혼자만 레벨업',
    coverUrl: makePosterDataUri('SOLO LEVELING', 'ARISE • MANHWA', '#0B1026', '#2E1065', '#8B5CF6'),
    bannerUrl: makePosterDataUri('SOLO LEVELING', '나 혼자만 레벨업', '#090D1F', '#3B0764', '#8B5CF6', true),
    author: 'Chugong',
    artist: 'DUBU (REDICE STUDIO)',
    synopsis:
      'In a world where awakened hunters battle deadly monsters from dimensional gates, E-rank hunter Sung Jinwoo discovers a mysterious System that grants him the power to level up infinitely.',
    genres: ['Action', 'Fantasy', 'Dungeon', 'Supernatural'],
    format: 'Manhwa',
    status: 'Completed',
    sourceName: 'Asura Scans',
    sourceId: 'asura',
    rating: 8.7,
    ratingSource: 'AniList',
    totalChapters: 200,
    trendingScore: 98,
    updatedAt: '2026-12-15T18:10:00Z',
  },
  {
    id: 'sakamoto-days',
    title: 'Sakamoto Days',
    nativeTitle: 'SAKAMOTO DAYS',
    coverUrl: makePosterDataUri('SAKAMOTO DAYS', 'ACTION COMEDY • MANGA', '#111827', '#065F46', '#10B981'),
    bannerUrl: makePosterDataUri('SAKAMOTO DAYS', '伝説の殺し屋', '#0F172A', '#064E3B', '#10B981', true),
    author: 'Yuto Suzuki',
    synopsis:
      'Taro Sakamoto was once the most feared hitman in the underworld—until he fell in love, retired, and opened a neighborhood convenience store. Now old enemies keep coming to his door.',
    genres: ['Action', 'Comedy', 'Shounen', 'Slice of Life'],
    format: 'Manga',
    status: 'Ongoing',
    sourceName: 'MangaDex',
    sourceId: 'mangadex',
    rating: 8.5,
    ratingSource: 'AniList',
    totalChapters: 192,
    trendingScore: 95,
    updatedAt: '2026-12-15T19:40:00Z',
  },
  {
    id: 'omniscient-reader',
    title: "Omniscient Reader's Viewpoint",
    nativeTitle: '전지적 독자 시점',
    coverUrl: makePosterDataUri('OMNISCIENT READER', 'APOCALYPSE • MANHWA', '#081224', '#1E3A8A', '#38BDF8'),
    bannerUrl: makePosterDataUri("OMNISCIENT READER'S VIEWPOINT", '전지적 독자 시점', '#081224', '#172554', '#38BDF8', true),
    author: 'Sing Shong',
    artist: 'Sleepy-C',
    synopsis:
      'Kim Dokja was the sole reader who finished a 3,149-chapter web novel. The moment the final chapter dropped, the novel’s apocalyptic scenarios became reality—and only he knows the ending.',
    genres: ['Action', 'Adventure', 'Fantasy', 'Psychological'],
    format: 'Manhwa',
    status: 'Ongoing',
    sourceName: 'Flame Comics',
    sourceId: 'flame',
    rating: 8.9,
    ratingSource: 'AniList',
    totalChapters: 238,
    trendingScore: 97,
    updatedAt: '2026-12-15T17:25:00Z',
  },
  {
    id: 'kagurabachi',
    title: 'Kagurabachi',
    nativeTitle: 'カグラバチ',
    coverUrl: makePosterDataUri('KAGURABACHI', 'ENCHANTED BLADES • MANGA', '#1A0B10', '#7F1D1D', '#EF4444'),
    bannerUrl: makePosterDataUri('KAGURABACHI', 'カグラバチ', '#12080C', '#450A0A', '#EF4444', true),
    author: 'Takeru Hokazono',
    synopsis:
      'Chihiro Rokuhira wakes up every morning with fresh hatred in his heart. Wielding the seventh enchanted blade Enten, he hunts the sorcerers who stole his father’s masterworks.',
    genres: ['Action', 'Dark Fantasy', 'Swordplay', 'Shounen'],
    format: 'Manga',
    status: 'Ongoing',
    sourceName: 'MangaDex',
    sourceId: 'mangadex',
    rating: 8.3,
    ratingSource: 'AniList',
    totalChapters: 64,
    trendingScore: 94,
    updatedAt: '2026-12-15T20:00:00Z',
  },
  {
    id: 'frieren-beyond',
    title: "Frieren: Beyond Journey's End",
    nativeTitle: '葬送のフリーレン',
    coverUrl: makePosterDataUri('FRIEREN', 'HIGH FANTASY • MANGA', '#0C1720', '#134E4A', '#2DD4BF'),
    bannerUrl: makePosterDataUri("FRIEREN: BEYOND JOURNEY'S END", '葬送のフリーレン', '#0B141D', '#115E59', '#2DD4BF', true),
    author: 'Kanehito Yamada',
    artist: 'Tsukasa Abe',
    synopsis:
      'After a ten-year quest to defeat the Demon King, the near-immortal elf mage Frieren watches her companions grow old and embarks on a quiet journey to understand human hearts.',
    genres: ['Adventure', 'Drama', 'Fantasy', 'Slice of Life'],
    format: 'Manga',
    status: 'Ongoing',
    sourceName: 'Comick',
    sourceId: 'comick',
    rating: 9.0,
    ratingSource: 'AniList',
    totalChapters: 138,
    trendingScore: 96,
    updatedAt: '2026-12-14T22:10:00Z',
  },
  {
    id: 'vagabond',
    title: 'Vagabond',
    nativeTitle: 'バガボンド',
    coverUrl: makePosterDataUri('VAGABOND', 'SEINEN CLASSIC • MANGA', '#1C1612', '#44403C', '#F59E0B'),
    bannerUrl: makePosterDataUri('VAGABOND', 'バガボンド • 宮本武蔵', '#181411', '#292524', '#F59E0B', true),
    author: 'Takehiko Inoue',
    synopsis:
      'Striving for enlightenment by way of the sword, Shinmen Takezo leaves behind his village and takes the name Miyamoto Musashi, challenging Japan’s greatest martial masters.',
    genres: ['Action', 'Adventure', 'Drama', 'Historical', 'Seinen'],
    format: 'Manga',
    status: 'Hiatus',
    sourceName: 'MangaKatana',
    sourceId: 'mangakatana',
    rating: 9.2,
    ratingSource: 'AniList',
    totalChapters: 327,
    trendingScore: 91,
    updatedAt: '2026-12-10T11:00:00Z',
  },
  {
    id: 'nano-machine',
    title: 'Nano Machine',
    nativeTitle: '나노 마신',
    coverUrl: makePosterDataUri('NANO MACHINE', 'MURIM SCI-FI • MANHWA', '#091520', '#0E7490', '#06B6D4'),
    bannerUrl: makePosterDataUri('NANO MACHINE', '나노 마신', '#08121C', '#164E63', '#06B6D4', true),
    author: 'Han-Joong-Wueol-Ya',
    artist: 'Geum-Gang-Bul-Goe',
    synopsis:
      'Cheon Yeo-Woon, an illegitimate prince of the Demonic Cult, has his fate rewritten when a descendant from the future injects a seventh-generation nanomachine into his bloodstream.',
    genres: ['Action', 'Martial Arts', 'Sci-Fi', 'Fantasy'],
    format: 'Manhwa',
    status: 'Ongoing',
    sourceName: 'Asura Scans',
    sourceId: 'asura',
    rating: 8.4,
    ratingSource: 'MAL',
    totalChapters: 236,
    trendingScore: 89,
    updatedAt: '2026-12-15T15:00:00Z',
  },
  {
    id: 'dandadan',
    title: 'Dandadan',
    nativeTitle: 'ダンダダン',
    coverUrl: makePosterDataUri('DANDADAN', 'OCCULT ACTION • MANGA', '#1F0C1F', '#831843', '#F472B6'),
    bannerUrl: makePosterDataUri('DANDADAN', 'ダンダダン', '#17091B', '#500724', '#F472B6', true),
    author: 'Yukinobu Tatsu',
    synopsis:
      'Momo believes in ghosts but not aliens; Okarun believes in aliens but not ghosts. One reckless dare later, both discover the occult is explosively real.',
    genres: ['Action', 'Comedy', 'Sci-Fi', 'Supernatural'],
    format: 'Manga',
    status: 'Ongoing',
    sourceName: 'MangaDex',
    sourceId: 'mangadex',
    rating: 8.6,
    ratingSource: 'AniList',
    totalChapters: 178,
    trendingScore: 93,
    updatedAt: '2026-12-15T14:20:00Z',
  },
  {
    id: 'eleceed',
    title: 'Eleceed',
    nativeTitle: '일렉시드',
    coverUrl: makePosterDataUri('ELECEED', 'AWAKENED • MANHWA', '#1A1109', '#9A3412', '#F97316'),
    bannerUrl: makePosterDataUri('ELECEED', '일렉시드', '#160E08', '#7C2D12', '#F97316', true),
    author: 'Jeho Son',
    artist: 'ZHENA',
    synopsis:
      'Jiwoo is a kind-hearted high schooler with lightning reflexes who secretly shelters a talking chubby cat—actually Kayden, the world’s most wanted awakened combatant.',
    genres: ['Action', 'Comedy', 'Supernatural'],
    format: 'Manhwa',
    status: 'Ongoing',
    sourceName: 'Comick',
    sourceId: 'comick',
    rating: 8.8,
    ratingSource: 'AniList',
    totalChapters: 328,
    trendingScore: 90,
    updatedAt: '2026-12-15T12:15:00Z',
  },
  {
    id: 'tales-of-demons',
    title: 'Magic Emperor',
    nativeTitle: '魔皇大管家',
    coverUrl: makePosterDataUri('MAGIC EMPEROR', 'CULTIVATION • MANHUA', '#1B0E14', '#6B21A8', '#C084FC'),
    bannerUrl: makePosterDataUri('MAGIC EMPEROR', '魔皇大管家', '#150B11', '#581C87', '#C084FC', true),
    author: 'Wuer',
    synopsis:
      'Zhuo Yifan, once the Demon Emperor of the cultivation realm, is betrayed and reborn into the body of a humble steward—vowing to reclaim supremacy with cold calculation.',
    genres: ['Action', 'Fantasy', 'Martial Arts', 'Reincarnation'],
    format: 'Manhua',
    status: 'Ongoing',
    sourceName: 'Bato.to',
    sourceId: 'bato',
    rating: 8.1,
    ratingSource: 'Local',
    totalChapters: 635,
    trendingScore: 86,
    updatedAt: '2026-12-15T16:45:00Z',
  },
  {
    id: 'berserk',
    title: 'Berserk',
    nativeTitle: 'ベルセルク',
    coverUrl: makePosterDataUri('BERSERK', '18+ DARK FANTASY • MANGA', '#14080A', '#450A0A', '#DC2626'),
    bannerUrl: makePosterDataUri('BERSERK', 'ベルセルク • 18+ VAULT', '#0D0506', '#3F0709', '#DC2626', true),
    author: 'Kentaro Miura',
    synopsis:
      'Branded as a sacrifice to demons, Guts the Black Swordsman wanders a brutal medieval world with his massive Dragonslayer blade, defying causality itself.',
    genres: ['Action', 'Dark Fantasy', 'Horror', 'Drama', 'Seinen'],
    format: 'Manga',
    status: 'Ongoing',
    sourceName: 'MangaKatana',
    sourceId: 'mangakatana',
    rating: 9.4,
    ratingSource: 'AniList',
    totalChapters: 378,
    isNsfw: true,
    trendingScore: 92,
    updatedAt: '2026-12-12T08:30:00Z',
  },
  {
    id: 'devil-returns-vault',
    title: 'Rosen Garten Saga',
    nativeTitle: 'ローゼンガルテン・サーガ',
    coverUrl: makePosterDataUri('ROSEN GARTEN SAGA', '18+ ACTION FANTASY • MANGA', '#1B0E1D', '#86198F', '#E879F9'),
    bannerUrl: makePosterDataUri('ROSEN GARTEN SAGA', 'ローゼンガルテン・サーガ', '#140916', '#701A75', '#E879F9', true),
    author: 'Fujimori Sakuya',
    artist: 'Tonooka Yousetsu',
    synopsis:
      'In a chaotic medieval tournament brimming with legendary heroes and absurd martial arts, Lynn joins an outrageous quest with an enchanted blade.',
    genres: ['Action', 'Comedy', 'Fantasy', 'Mature'],
    format: 'Manga',
    status: 'Ongoing',
    sourceName: 'Comick',
    sourceId: 'comick',
    rating: 8.0,
    ratingSource: 'MAL',
    totalChapters: 84,
    isNsfw: true,
    trendingScore: 84,
    updatedAt: '2026-12-13T21:00:00Z',
  },
];

export const INITIAL_LIBRARY_PROGRESS: Record<string, LibraryProgress> = {
  'solo-leveling': {
    mangaId: 'solo-leveling',
    readingStatus: 'Reading',
    currentChapterNumber: 112,
    currentChapterId: 'solo-leveling-ch-112',
    currentPage: 11,
    totalPages: 18,
    lastReadAt: Date.now() - 1000 * 60 * 18,
    inLibrary: true,
  },
  'sakamoto-days': {
    mangaId: 'sakamoto-days',
    readingStatus: 'Reading',
    currentChapterNumber: 147,
    currentChapterId: 'sakamoto-days-ch-147',
    currentPage: 7,
    totalPages: 19,
    lastReadAt: Date.now() - 1000 * 60 * 95,
    inLibrary: true,
  },
  'omniscient-reader': {
    mangaId: 'omniscient-reader',
    readingStatus: 'Reading',
    currentChapterNumber: 184,
    currentChapterId: 'omniscient-reader-ch-184',
    currentPage: 4,
    totalPages: 16,
    lastReadAt: Date.now() - 1000 * 60 * 240,
    inLibrary: true,
  },
  'kagurabachi': {
    mangaId: 'kagurabachi',
    readingStatus: 'Plan to Read',
    currentChapterNumber: 1,
    currentChapterId: 'kagurabachi-ch-1',
    currentPage: 1,
    totalPages: 20,
    lastReadAt: Date.now() - 1000 * 60 * 60 * 26,
    inLibrary: true,
  },
  'frieren-beyond': {
    mangaId: 'frieren-beyond',
    readingStatus: 'Completed',
    currentChapterNumber: 138,
    currentChapterId: 'frieren-beyond-ch-138',
    currentPage: 18,
    totalPages: 18,
    lastReadAt: Date.now() - 1000 * 60 * 60 * 72,
    inLibrary: true,
  },
};

const CHAPTER_SUBTITLES = [
  'The Awakening',
  'Shadow Threshold',
  'Silent Blade',
  'Broken Seal',
  'Nightfall Clash',
  'Echoes of Steel',
  'Countermeasure',
  'Crimson Horizon',
  'Turning Tide',
  'Final Gambit',
];

export function buildMockChapters(manga: MangaEntry): ChapterItem[] {
  const total = Math.max(manga.totalChapters || 24, 12);
  const baseDate = new Date(manga.updatedAt || Date.now()).getTime();
  const chapters: ChapterItem[] = [];

  for (let num = 1; num <= total; num++) {
    const daysAgo = total - num;
    const uploadedAt = new Date(baseDate - daysAgo * 86400000).toISOString();
    const sub = CHAPTER_SUBTITLES[(num - 1) % CHAPTER_SUBTITLES.length];
    chapters.push({
      id: `${manga.id}-ch-${num}`,
      mangaId: manga.id,
      number: num,
      title: `Ch. ${num} — ${sub}`,
      uploadedAt,
      scanlator: manga.sourceName,
      pageCount: manga.format === 'Manga' ? 19 : 14,
      read: false,
      lastPageRead: 0,
    });
  }

  return chapters;
}
