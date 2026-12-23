const yts = require('yt-search');

// Curated Thai karaoke catalog (real Thai karaoke tracks ready to sing immediately)
const CURATED_CATALOG = [
  {
    videoId: 'g42bCc986zg',
    title: 'คาราโอเกะ พูดในใจ - bodyslam',
    artist: 'GMM Karaoke',
    duration: '4:04',
    category: 'เพลงฮิตไทย',
  },
  {
    videoId: 'ClI__RPxuEY',
    title: 'คาราโอเกะ ซ่อนกลิ่น - PALMY',
    artist: 'GMM Karaoke',
    duration: '4:41',
    category: 'เพลงฮิตไทย',
  },
  {
    videoId: 'rIIEND3T12o',
    title: 'คาราโอเกะ ลมเปลี่ยนทิศ - BIG ASS',
    artist: 'GMM Karaoke',
    duration: '4:36',
    category: 'ร็อกไทย',
  },
  {
    videoId: 'gjb6ee6fSds',
    title: 'รักติดไซเรน คาราโอเกะ - ไอซ์ พาริส, แพรวา',
    artist: 'RAMAKIENX Karaoke',
    duration: '4:22',
    category: 'ปาร์ตี้',
  },
  {
    videoId: 'FRLwtRz0MK4',
    title: 'คาราโอเกะ แพ้ทาง - LABANOON',
    artist: 'GMM Karaoke',
    duration: '3:52',
    category: 'เพลงฮิตไทย',
  },
  {
    videoId: 'bK799F4DCAU',
    title: 'คาราโอเกะ ทรงอย่างแบด (Bad Boy) - PAPER PLANES',
    artist: 'GMM Karaoke',
    duration: '4:20',
    category: 'ปาร์ตี้',
  },
  {
    videoId: 'ReF0Hol-6_I',
    title: 'คู่คอง Ost.นาคี คาราโอเกะ - ก้อง ห้วยไร่',
    artist: 'Ch3Thailand Music',
    duration: '4:08',
    category: 'ลูกทุ่ง',
  },
  {
    videoId: '4ugcrJroZ3Y',
    title: 'คำแพง คาราโอเกะ - แซ็ค ชุมแพ',
    artist: 'RongKeKun Karaoke',
    duration: '4:15',
    category: 'ลูกทุ่ง',
  },
];

// Simple in-memory cache (10 minutes) to make searches snappy
const searchCache = new Map();
const CACHE_TTL = 10 * 60 * 1000;

function extractYouTubeId(input) {
  const str = String(input || '').trim();
  if (!str) return null;
  // Direct 11-char video ID
  if (/^[a-zA-Z0-9_-]{11}$/.test(str)) return str;
  const patterns = [
    /(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/embed\/|youtube\.com\/shorts\/)([a-zA-Z0-9_-]{11})/,
    /[?&]v=([a-zA-Z0-9_-]{11})/,
  ];
  for (const re of patterns) {
    const m = str.match(re);
    if (m && m[1]) return m[1];
  }
  return null;
}

async function fetchOEmbedTitle(videoId) {
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 3000);
    const resp = await fetch(
      `https://www.youtube.com/oembed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${videoId}`)}&format=json`,
      { signal: ctrl.signal }
    );
    clearTimeout(timer);
    if (!resp.ok) return null;
    const data = await resp.json();
    return {
      title: data.title || `YouTube Video (${videoId})`,
      artist: data.author_name || 'YouTube',
      thumbnail: data.thumbnail_url || `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg`,
    };
  } catch {
    return null;
  }
}

async function searchWithDataApi(query, apiKey) {
  const url = new URL('https://www.googleapis.com/youtube/v3/search');
  url.searchParams.set('part', 'snippet');
  url.searchParams.set('type', 'video');
  url.searchParams.set('videoEmbeddable', 'true');
  url.searchParams.set('maxResults', '15');
  url.searchParams.set('q', query);
  url.searchParams.set('key', apiKey);
  const resp = await fetch(url);
  if (!resp.ok) throw new Error(`YouTube API HTTP ${resp.status}`);
  const data = await resp.json();
  return (data.items || []).map((item) => ({
    source: 'youtube',
    videoId: item.id.videoId,
    title: item.snippet.title,
    artist: item.snippet.channelTitle,
    duration: '',
    thumbnail: item.snippet.thumbnails?.medium?.url || `https://i.ytimg.com/vi/${item.id.videoId}/mqdefault.jpg`,
  }));
}

async function searchYouTube(rawQuery, { appendKaraoke = true } = {}) {
  const query = String(rawQuery || '').trim();
  if (!query) {
    return {
      items: CURATED_CATALOG.map((c) => ({
        ...c,
        source: 'youtube',
        thumbnail: `https://i.ytimg.com/vi/${c.videoId}/mqdefault.jpg`,
      })),
      mode: 'curated',
    };
  }

  // Check if the user pasted a direct YouTube link or video ID
  const directId = extractYouTubeId(query);
  if (directId) {
    const meta = await fetchOEmbedTitle(directId);
    return {
      items: [
        {
          source: 'youtube',
          videoId: directId,
          title: meta?.title || `เพลงจากลิงก์ YouTube (${directId})`,
          artist: meta?.artist || 'YouTube Link',
          duration: '',
          thumbnail: meta?.thumbnail || `https://i.ytimg.com/vi/${directId}/mqdefault.jpg`,
        },
      ],
      mode: 'direct',
    };
  }

  const hasKaraokeWord = /karaoke|คาราโอเกะ|backing track|instrumental|ดนตรีล้วน/i.test(query);
  const effectiveQuery = appendKaraoke && !hasKaraokeWord ? `${query} คาราโอเกะ` : query;
  const cacheKey = effectiveQuery.toLowerCase();
  const cached = searchCache.get(cacheKey);
  if (cached && Date.now() - cached.ts < CACHE_TTL) {
    return cached.value;
  }

  // Tier 1: Official YouTube Data API v3 if key is provided
  if (process.env.YOUTUBE_API_KEY) {
    try {
      const items = await searchWithDataApi(effectiveQuery, process.env.YOUTUBE_API_KEY);
      const value = { items, mode: 'youtube-api', query: effectiveQuery };
      searchCache.set(cacheKey, { ts: Date.now(), value });
      return value;
    } catch (err) {
      console.warn('[youtube] Data API error, falling back to yt-search:', err.message);
    }
  }

  // Tier 2: yt-search (no API key needed)
  try {
    const res = await Promise.race([
      yts(effectiveQuery),
      new Promise((_, reject) => setTimeout(() => reject(new Error('Search timeout')), 7000)),
    ]);
    const items = (res.videos || []).slice(0, 18).map((v) => ({
      source: 'youtube',
      videoId: v.videoId,
      title: v.title,
      artist: v.author?.name || 'YouTube',
      duration: v.timestamp || '',
      views: v.views || 0,
      thumbnail: v.thumbnail || `https://i.ytimg.com/vi/${v.videoId}/mqdefault.jpg`,
    }));
    if (items.length > 0) {
      const value = { items, mode: 'yt-search', query: effectiveQuery };
      searchCache.set(cacheKey, { ts: Date.now(), value });
      return value;
    }
  } catch (err) {
    console.warn('[youtube] yt-search failed, falling back to curated catalog:', err.message);
  }

  // Tier 3: Curated catalog filter fallback
  const qLower = query.toLowerCase();
  const filtered = CURATED_CATALOG.filter(
    (c) =>
      c.title.toLowerCase().includes(qLower) ||
      c.artist.toLowerCase().includes(qLower) ||
      c.category.toLowerCase().includes(qLower)
  );
  const list = filtered.length > 0 ? filtered : CURATED_CATALOG;
  return {
    items: list.map((c) => ({
      ...c,
      source: 'youtube',
      thumbnail: `https://i.ytimg.com/vi/${c.videoId}/mqdefault.jpg`,
    })),
    mode: 'fallback',
    query: effectiveQuery,
    notice: 'เชื่อมต่อค้นหา YouTube โดยตรงไม่ได้ชั่วคราว — แสดงเพลงแนะนำ หรือวางลิงก์ YouTube ได้เลย',
  };
}

module.exports = {
  searchYouTube,
  extractYouTubeId,
  CURATED_CATALOG,
};
