/**
 * K-Bus Karaoke Serverless Core (GitHub Pages Edition)
 * - Dual-channel real-time sync: BroadcastChannel (0ms same-device) + PeerJS WebRTC (cross-device QR remote)
 * - Multi-tier YouTube Karaoke search:
 *   1) Direct YouTube URL / Video ID parser + oEmbed metadata
 *   2) Built-in 50+ Verified Thai Karaoke Catalog (instant 0ms)
 *   3) Optional user YouTube Data API v3 Key (saved in localStorage)
 *   4) Public Piped/Invidious CORS search fallback
 * - Client-side QR Code renderer (qrcode-generator via CDN + crisp fallback)
 */
window.KBusCore = (() => {
  const PEER_PREFIX = 'kbuskaraoke-tv-';
  const PEER_CONFIG = {
    debug: 0,
    config: {
      iceServers: [
        { urls: 'stun:stun.l.google.com:19302' },
        { urls: 'stun:stun1.l.google.com:19302' },
        { urls: 'stun:stun2.l.google.com:19302' },
      ],
    },
  };

  function peerIdForRoom(roomId) {
    const clean = String(roomId || '1600').replace(/[^a-zA-Z0-9]/g, '');
    return `${PEER_PREFIX}${clean}`;
  }

  function escapeHtml(s) {
    return String(s || '').replace(/[&<>"']/g, (c) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    }[c]));
  }

  function extractYouTubeId(input) {
    const str = String(input || '').trim();
    if (!str) return null;
    if (/^[a-zA-Z0-9_-]{11}$/.test(str)) return str;
    const patterns = [
      /(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/embed\/|youtube\.com\/shorts\/|music\.youtube\.com\/watch\?v=)([a-zA-Z0-9_-]{11})/,
      /[?&]v=([a-zA-Z0-9_-]{11})/,
    ];
    for (const re of patterns) {
      const m = str.match(re);
      if (m && m[1]) return m[1];
    }
    return null;
  }

  function ytThumb(videoId) {
    return `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg`;
  }

  async function fetchVideoMeta(videoId) {
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 3500);
      const r = await fetch(`https://noembed.com/embed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${videoId}`)}`, { signal: ctrl.signal });
      clearTimeout(t);
      if (r.ok) {
        const d = await r.json();
        if (d.title) {
          return {
            title: d.title,
            artist: d.author_name || 'YouTube',
            thumbnail: d.thumbnail_url || ytThumb(videoId),
          };
        }
      }
    } catch {}
    return {
      title: `เพลง YouTube (${videoId})`,
      artist: 'YouTube Link',
      thumbnail: ytThumb(videoId),
    };
  }

  function getCatalog() {
    return (window.THAI_KARAOKE_CATALOG || []).map((c) => ({
      source: 'youtube',
      videoId: c.videoId,
      title: c.title,
      artist: c.artist || 'Karaoke',
      duration: c.duration || '',
      category: c.category || 'เพลงฮิตไทย',
      keywords: c.keywords || '',
      thumbnail: ytThumb(c.videoId),
    }));
  }

  function getSavedYtApiKey() {
    try { return localStorage.getItem('kbus_yt_api_key') || ''; } catch { return ''; }
  }

  function setSavedYtApiKey(key) {
    try {
      if (key) localStorage.setItem('kbus_yt_api_key', key.trim());
      else localStorage.removeItem('kbus_yt_api_key');
    } catch {}
  }

  async function searchPipedLive(query) {
    const instances = [
      'https://pipedapi.kavin.rocks',
      'https://api.piped.private.coffee',
      'https://pipedapi.adminforge.de',
    ];
    for (const base of instances) {
      try {
        const ctrl = new AbortController();
        const t = setTimeout(() => ctrl.abort(), 3500);
        const resp = await fetch(`${base}/search?q=${encodeURIComponent(query)}&filter=videos`, { signal: ctrl.signal });
        clearTimeout(t);
        if (!resp.ok) continue;
        const data = await resp.json();
        const rawItems = Array.isArray(data.items) ? data.items : [];
        const mapped = [];
        for (const it of rawItems) {
          const vid = extractYouTubeId(it.url || '');
          if (!vid) continue;
          const durSec = Number(it.duration || 0);
          const dur = durSec > 0 ? `${Math.floor(durSec / 60)}:${String(durSec % 60).padStart(2, '0')}` : '';
          mapped.push({
            source: 'youtube',
            videoId: vid,
            title: it.title || 'YouTube Video',
            artist: it.uploaderName || 'YouTube',
            duration: dur,
            thumbnail: ytThumb(vid),
          });
          if (mapped.length >= 14) break;
        }
        if (mapped.length > 0) return mapped;
      } catch {}
    }
    return [];
  }

  async function searchYouTubeApi(query, apiKey) {
    const url = new URL('https://www.googleapis.com/youtube/v3/search');
    url.searchParams.set('part', 'snippet');
    url.searchParams.set('type', 'video');
    url.searchParams.set('videoEmbeddable', 'true');
    url.searchParams.set('maxResults', '15');
    url.searchParams.set('q', query);
    url.searchParams.set('key', apiKey);
    const resp = await fetch(url);
    if (!resp.ok) throw new Error('YT API ' + resp.status);
    const data = await resp.json();
    return (data.items || []).map((it) => ({
      source: 'youtube',
      videoId: it.id.videoId,
      title: it.snippet.title,
      artist: it.snippet.channelTitle,
      duration: '',
      thumbnail: ytThumb(it.id.videoId),
    }));
  }

  async function searchSongs(rawQuery, { appendKaraoke = true, category = '' } = {}) {
    const q = String(rawQuery || '').trim();
    const catalog = getCatalog();

    // Category filter click
    if (category) {
      const catMatches = catalog.filter((c) => c.category === category);
      return { items: catMatches.length ? catMatches : catalog, mode: 'catalog' };
    }

    if (!q) {
      return { items: catalog, mode: 'catalog' };
    }

    // Direct YouTube Link or Video ID
    const directId = extractYouTubeId(q);
    if (directId) {
      const meta = await fetchVideoMeta(directId);
      return {
        items: [{ source: 'youtube', videoId: directId, ...meta, duration: '' }],
        mode: 'direct',
      };
    }

    const qLower = q.toLowerCase();
    const tokens = qLower.split(/\s+/).filter(Boolean);
    const localMatches = catalog.filter((c) => {
      const hay = `${c.title} ${c.artist} ${c.category} ${c.keywords}`.toLowerCase();
      return tokens.every((tok) => hay.includes(tok));
    });

    const hasK = /karaoke|คาราโอเกะ|backing track|ดนตรีล้วน/i.test(q);
    const effectiveQ = appendKaraoke && !hasK ? `${q} คาราโอเกะ` : q;

    // Tier 1: Optional User YouTube Data API v3 Key
    const apiKey = getSavedYtApiKey();
    if (apiKey) {
      try {
        const live = await searchYouTubeApi(effectiveQ, apiKey);
        if (live.length) return { items: live, mode: 'youtube-api', query: effectiveQ };
      } catch {}
    }

    // Tier 2: Live Piped YouTube search (merged with instant catalog hits)
    const liveItems = await searchPipedLive(effectiveQ);
    if (liveItems.length) {
      const seen = new Set(localMatches.map((x) => x.videoId));
      const merged = [...localMatches, ...liveItems.filter((x) => !seen.has(x.videoId))];
      return { items: merged, mode: 'live', query: effectiveQ };
    }

    // Tier 3: Instant built-in Thai catalog matches
    if (localMatches.length) {
      return { items: localMatches, mode: 'catalog', query: effectiveQ };
    }

    return {
      items: [],
      mode: 'empty',
      query: effectiveQ,
      youtubeSearchUrl: `https://www.youtube.com/results?search_query=${encodeURIComponent(effectiveQ)}`,
    };
  }

  function renderQrInto(container, url) {
    if (!container) return;
    if (typeof window.qrcode === 'function') {
      try {
        const qr = window.qrcode(0, 'M');
        qr.addData(url);
        qr.make();
        container.innerHTML = qr.createSvgTag({ cellSize: 5, margin: 2, scalable: true });
        return;
      } catch {}
    }
    // Clean fallback QR image API
    container.innerHTML = `<img src="https://api.qrserver.com/v1/create-qr-code/?size=220x220&margin=6&color=04282d&bgcolor=f2fbf8&data=${encodeURIComponent(url)}" alt="QR Code" style="width:100%;height:auto;display:block;border-radius:8px">`;
  }

  function getRemoteUrl(roomId) {
    return new URL(`remote.html?room=${encodeURIComponent(roomId)}`, location.href).href;
  }

  return {
    PEER_CONFIG,
    peerIdForRoom,
    escapeHtml,
    extractYouTubeId,
    ytThumb,
    getCatalog,
    getSavedYtApiKey,
    setSavedYtApiKey,
    searchSongs,
    renderQrInto,
    getRemoteUrl,
  };
})();
