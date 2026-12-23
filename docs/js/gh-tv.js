(() => {
  const { escapeHtml, peerIdForRoom, PEER_CONFIG, searchSongs, renderQrInto, getRemoteUrl, getSavedYtApiKey, setSavedYtApiKey } = window.KBusCore;
  const params = new URLSearchParams(location.search);
  const roomId = (params.get('room') || '1600').replace(/[^0-9a-zA-Z]/g, '') || '1600';
  const initPin = /^\d{4}$/.test(params.get('pin') || '') ? params.get('pin') : '1234';
  const initName = params.get('name') || `ห้องคาราโอเกะ ${roomId}`;

  const STORAGE_KEY = `kbus_tv_room_${roomId}`;

  function loadInitialRoom() {
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null'); } catch {}
    return {
      id: roomId,
      name: params.get('name') || saved?.name || initName,
      passcode: params.get('pin') && /^\d{4}$/.test(params.get('pin')) ? params.get('pin') : (saved?.passcode || initPin),
      queue: Array.isArray(saved?.queue) ? saved.queue : [],
      history: Array.isArray(saved?.history) ? saved.history : [],
      localLibrary: [],
      playback: {
        state: saved?.playback?.currentSong ? 'playing' : 'idle',
        currentSong: saved?.playback?.currentSong || null,
        currentTime: 0,
        duration: 0,
        volume: typeof saved?.playback?.volume === 'number' ? saved.playback.volume : 85,
        muted: Boolean(saved?.playback?.muted),
        vocalCut: false,
        showQr: saved?.playback?.showQr !== false,
        sceneMode: saved?.playback?.sceneMode || 'day',
      },
      settings: {
        allowGuestControls: saved?.settings?.allowGuestControls !== false,
        allowGuestSkip: saved?.settings?.allowGuestSkip !== false,
        allowGuestReorder: saved?.settings?.allowGuestReorder !== false,
      },
    };
  }

  const room = loadInitialRoom();
  function saveRoom() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        name: room.name,
        passcode: room.passcode,
        queue: room.queue,
        history: room.history.slice(0, 15),
        playback: {
          currentSong: room.playback.currentSong,
          volume: room.playback.volume,
          muted: room.playback.muted,
          showQr: room.playback.showQr,
          sceneMode: room.playback.sceneMode,
        },
        settings: room.settings,
      }));
    } catch {}
  }

  const els = {
    idleScreen: document.getElementById('tvIdleScreen'),
    idleBus: document.getElementById('tvIdleBus'),
    idleRoomName: document.getElementById('tvIdleRoomName'),
    idleQrBox: document.getElementById('idleQrBox'),
    idleRoomCode: document.getElementById('idleRoomCode'),
    idlePinCode: document.getElementById('idlePinCode'),
    idleP2pStatus: document.getElementById('idleP2pStatus'),
    cornerQr: document.getElementById('tvCornerQr'),
    cornerQrBox: document.getElementById('cornerQrBox'),
    cornerRoomCode: document.getElementById('cornerRoomCode'),
    cornerPinCode: document.getElementById('cornerPinCode'),
    openRemoteTabBtn: document.getElementById('openRemoteTabBtn'),
    topRoomLabel: document.getElementById('tvTopRoomLabel'),
    topGuests: document.getElementById('tvTopGuests'),
    vocalBadge: document.getElementById('tvVocalBadge'),
    toastStack: document.getElementById('tvToastStack'),
    reactionsLayer: document.getElementById('tvReactionsLayer'),
    nowTitle: document.getElementById('tvNowTitle'),
    nowMeta: document.getElementById('tvNowMeta'),
    nextBadge: document.getElementById('tvNextBadge'),
    progressBar: document.getElementById('tvProgressBar'),
    progressFill: document.getElementById('tvProgressFill'),
    btnPlayPause: document.getElementById('btnPlayPause'),
    btnNext: document.getElementById('btnNext'),
    btnReplay: document.getElementById('btnReplay'),
    btnMute: document.getElementById('btnMute'),
    volumeRange: document.getElementById('tvVolumeRange'),
    btnVocalCut: document.getElementById('btnVocalCut'),
    btnToggleScene: document.getElementById('btnToggleScene'),
    btnToggleQr: document.getElementById('btnToggleQr'),
    btnToggleDrawer: document.getElementById('btnToggleDrawer'),
    btnFullscreen: document.getElementById('btnFullscreen'),
    tvQueueCount: document.getElementById('tvQueueCount'),
    drawerQueueCount: document.getElementById('drawerQueueCount'),
    drawer: document.getElementById('tvDrawer'),
    queueList: document.getElementById('tvQueueList'),
    searchForm: document.getElementById('tvSearchForm'),
    searchInput: document.getElementById('tvSearchInput'),
    searchResults: document.getElementById('tvSearchResults'),
    autoplayGate: document.getElementById('tvAutoplayGate'),
    btnUnlockPlay: document.getElementById('btnUnlockPlay'),
    localVideo: document.getElementById('local-video'),
    localAudioView: document.getElementById('localAudioView'),
    localAudioTitle: document.getElementById('localAudioTitle'),
    localAudioArtist: document.getElementById('localAudioArtist'),
    localLyricsBox: document.getElementById('localLyricsBox'),
    localFilesInput: document.getElementById('localFilesInput'),
    localLibraryList: document.getElementById('localLibraryList'),
    setRoomName: document.getElementById('setRoomName'),
    setPasscode: document.getElementById('setPasscode'),
    setYtApiKey: document.getElementById('setYtApiKey'),
    optGuestControls: document.getElementById('optGuestControls'),
    optGuestSkip: document.getElementById('optGuestSkip'),
    optGuestReorder: document.getElementById('optGuestReorder'),
  };

  const remoteUrl = getRemoteUrl(roomId);
  els.openRemoteTabBtn.href = remoteUrl;
  renderQrInto(els.idleQrBox, remoteUrl);
  renderQrInto(els.cornerQrBox, remoteUrl);
  els.setYtApiKey.value = getSavedYtApiKey();

  let activeSongQueueId = null;
  let ytPlayer = null;
  let ytReady = false;
  let pendingVideoId = null;
  let autoplayCheckTimer = null;
  let lastSceneMode = null;

  const localFiles = new Map();
  let localAudioNode = null;
  let localVoiceWorklet = null;

  // ---- Dual Hub: PeerJS WebRTC (cross-device) + BroadcastChannel (same-device) ----
  const authedPeers = new Map(); // conn -> { nickname }
  const localRemotes = new Set();
  const bc = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel(`kbus_room_${roomId}`) : null;
  let peer = null;

  function connectedRemoteCount() {
    return authedPeers.size + localRemotes.size;
  }

  function serializeState() {
    return {
      id: room.id,
      name: room.name,
      queue: room.queue,
      history: room.history.slice(0, 12),
      localLibrary: room.localLibrary,
      playback: room.playback,
      settings: room.settings,
      connectedRemotes: connectedRemoteCount(),
      tvOnline: true,
    };
  }

  function broadcastAll(msg) {
    for (const conn of authedPeers.keys()) {
      if (conn.open) {
        try { conn.send(msg); } catch {}
      }
    }
    if (bc) {
      try { bc.postMessage({ from: 'tv', msg }); } catch {}
    }
  }

  function broadcastState() {
    saveRoom();
    renderUI();
    broadcastAll({ type: 'room_state', room: serializeState() });
  }

  function initPeerHost() {
    if (typeof window.Peer !== 'function') {
      els.idleP2pStatus.textContent = 'พร้อมใช้งานรีโมต (โหมดเครื่องเดียวกัน)';
      return;
    }
    const myPeerId = peerIdForRoom(roomId);
    peer = new window.Peer(myPeerId, PEER_CONFIG);

    peer.on('open', () => {
      els.idleP2pStatus.innerHTML = `🟢 พร้อมรับรีโมตข้ามเครื่องทุกเครือข่าย · สแกน QR ได้เลย`;
    });

    peer.on('error', (err) => {
      if (err.type === 'unavailable-id') {
        els.idleP2pStatus.innerHTML = `⚠️ เลขห้อง ${roomId} ถูกเปิดอยู่อีกจอ — <a href="./tv.html?room=${Math.floor(1000 + Math.random() * 9000)}&pin=${room.passcode}">สุ่มเลขห้องใหม่</a>`;
      } else {
        els.idleP2pStatus.textContent = '🟡 กำลังเชื่อมต่อสัญญาณรีโมตข้ามเครื่อง...';
      }
    });

    peer.on('disconnected', () => {
      try { peer.reconnect(); } catch {}
    });

    peer.on('connection', (conn) => {
      conn.on('data', (data) => handleRemoteMessage(data, {
        isPeer: true,
        reply: (m) => { if (conn.open) try { conn.send(m); } catch {} },
        setAuthed: (nick) => { authedPeers.set(conn, { nickname: nick }); },
        getAuthed: () => authedPeers.get(conn),
      }));
      conn.on('close', () => {
        if (authedPeers.delete(conn)) broadcastState();
      });
    });
  }

  if (bc) {
    bc.onmessage = (ev) => {
      const payload = ev.data;
      if (!payload || payload.from !== 'remote') return;
      const clientId = payload.clientId || 'local';
      handleRemoteMessage(payload.msg, {
        isPeer: false,
        reply: (m) => bc.postMessage({ from: 'tv', targetClientId: clientId, msg: m }),
        setAuthed: () => { localRemotes.add(clientId); },
        getAuthed: () => localRemotes.has(clientId) ? { nickname: payload.nickname || 'นักร้อง' } : null,
      });
    };
  }

  function handleRemoteMessage(msg, ctx) {
    if (!msg || typeof msg !== 'object') return;

    if (msg.type === 'auth') {
      if (String(msg.passcode || '').trim() !== room.passcode) {
        ctx.reply({ type: 'auth_failed', message: 'รหัสเข้าห้อง 4 ตัวไม่ถูกต้อง กรุณาดูรหัสที่หน้าจอ TV' });
        return;
      }
      const nick = String(msg.nickname || '').trim().slice(0, 18) || 'นักร้อง';
      ctx.setAuthed(nick);
      ctx.reply({ type: 'auth_ok', nickname: nick, room: serializeState() });
      showToast(`${nick} เชื่อมต่อรีโมตเข้าห้องแล้ว 🎤`);
      broadcastState();
      return;
    }

    if (msg.type === 'ping') {
      ctx.reply({ type: 'pong', room: serializeState() });
      return;
    }

    const authed = ctx.getAuthed();
    if (!authed) {
      ctx.reply({ type: 'auth_failed', message: 'กรุณาใส่รหัสเข้าห้องใหม่อีกครั้ง' });
      return;
    }

    const nick = msg.requestedBy || authed.nickname || 'นักร้อง';
    handleRoomAction(msg, { isHost: false, nickname: nick, reply: ctx.reply });
  }

  // ---- Core Room Logic ----
  function handleRoomAction(msg, { isHost = true, nickname = 'ผู้ดูแลจอ', reply = () => {} } = {}) {
    switch (msg.type) {
      case 'queue_add': {
        const s = msg.song || {};
        const item = {
          queueId: 'q_' + Math.random().toString(36).slice(2, 10),
          source: s.source === 'local' ? 'local' : 'youtube',
          videoId: s.videoId || null,
          localId: s.localId || null,
          title: String(s.title || 'ไม่ทราบชื่อเพลง').slice(0, 140),
          artist: String(s.artist || 'YouTube').slice(0, 80),
          duration: String(s.duration || ''),
          thumbnail: s.thumbnail || (s.videoId ? `https://i.ytimg.com/vi/${s.videoId}/mqdefault.jpg` : ''),
          lyrics: s.lyrics || '',
          requestedBy: String(msg.requestedBy || nickname).slice(0, 18),
        };
        if (!room.playback.currentSong) {
          room.playback.currentSong = item;
          room.playback.state = 'playing';
          room.playback.currentTime = 0;
        } else if (msg.playNext) {
          room.queue.unshift(item);
        } else {
          room.queue.push(item);
        }
        window.KaraokeAudio.playSfx('chime');
        showToast(`${item.requestedBy} ${msg.playNext ? 'แทรกคิว' : 'เพิ่มเพลง'} "${item.title}"`);
        broadcastState();
        reply({ type: 'toast', text: `เพิ่มเพลง "${item.title}" แล้ว!` });
        break;
      }
      case 'queue_move': {
        if (!isHost && !room.settings.allowGuestReorder) {
          reply({ type: 'error', message: 'ผู้ดูแลจอปิดสิทธิ์เลื่อนคิวชั่วคราว' });
          return;
        }
        const idx = room.queue.findIndex((q) => q.queueId === msg.queueId);
        if (idx > 0 && msg.direction === 'top') {
          const [it] = room.queue.splice(idx, 1);
          room.queue.unshift(it);
          broadcastState();
        }
        break;
      }
      case 'queue_remove': {
        if (!isHost && !room.settings.allowGuestReorder) {
          reply({ type: 'error', message: 'ผู้ดูแลจอปิดสิทธิ์ลบคิวชั่วคราว' });
          return;
        }
        const idx = room.queue.findIndex((q) => q.queueId === msg.queueId);
        if (idx !== -1) {
          room.queue.splice(idx, 1);
          broadcastState();
        }
        break;
      }
      case 'queue_play_now': {
        const idx = room.queue.findIndex((q) => q.queueId === msg.queueId);
        if (idx !== -1) {
          const [picked] = room.queue.splice(idx, 1);
          if (room.playback.currentSong) room.history.unshift(room.playback.currentSong);
          room.playback.currentSong = picked;
          room.playback.state = 'playing';
          broadcastState();
        }
        break;
      }
      case 'queue_clear': {
        if (!isHost) return;
        room.queue = [];
        broadcastState();
        break;
      }
      case 'control': {
        if (!isHost && !room.settings.allowGuestControls) {
          reply({ type: 'error', message: 'ผู้ดูแลจอปิดสิทธิ์ควบคุมจอชั่วคราว' });
          return;
        }
        const act = msg.action;
        if (act === 'next') {
          if (!isHost && !room.settings.allowGuestSkip) {
            reply({ type: 'error', message: 'ผู้ดูแลจอปิดสิทธิ์ข้ามเพลง' });
            return;
          }
          advanceSong();
        } else if (act === 'toggle_play') {
          room.playback.state = room.playback.state === 'playing' ? 'paused' : 'playing';
          executeCommand(room.playback.state === 'playing' ? 'play' : 'pause');
          broadcastState();
        } else if (act === 'replay') {
          room.playback.state = 'playing';
          executeCommand('replay');
          broadcastState();
        } else if (act === 'volume' && typeof msg.value === 'number') {
          room.playback.volume = Math.max(0, Math.min(100, Math.round(msg.value)));
          room.playback.muted = room.playback.volume === 0;
          applyVolume(room.playback.volume, room.playback.muted);
          broadcastState();
        } else if (act === 'mute_toggle') {
          room.playback.muted = !room.playback.muted;
          applyVolume(room.playback.volume, room.playback.muted);
          broadcastState();
        } else if (act === 'vocal_cut_toggle') {
          room.playback.vocalCut = !room.playback.vocalCut;
          applyVocalCut(room.playback.vocalCut);
          broadcastState();
        } else if (act === 'qr_toggle') {
          room.playback.showQr = !room.playback.showQr;
          broadcastState();
        } else if (act === 'scene_toggle') {
          room.playback.sceneMode = room.playback.sceneMode === 'day' ? 'night' : 'day';
          broadcastState();
        }
        break;
      }
      case 'sfx': {
        const s = String(msg.sound || 'applause');
        window.KaraokeAudio.playSfx(s);
        const icons = { applause: '👏 ปรบมือ!', cheer: '🎉 เสียงเชียร์!', rimshot: '🥁 ตึงโป๊ะ!', airhorn: '📯 แอร์ฮอร์น!', fanfare: '✨ ฟันแฟร์!' };
        spawnReaction({ emoji: '', text: icons[s] || '🎵', from: nickname });
        break;
      }
      case 'reaction': {
        spawnReaction({ emoji: msg.emoji || '❤️', text: msg.text || '', from: nickname });
        break;
      }
    }
  }

  function advanceSong() {
    if (room.playback.currentSong) {
      room.history.unshift(room.playback.currentSong);
      if (room.history.length > 20) room.history.length = 20;
    }
    const next = room.queue.shift() || null;
    room.playback.currentSong = next;
    room.playback.state = next ? 'playing' : 'idle';
    room.playback.currentTime = 0;
    broadcastState();
  }

  // ---- YouTube IFrame API (Real Video + Audio Playback) ----
  function setYtVisible(visible) {
    const el = document.getElementById('yt-player');
    if (!el) return;
    el.style.opacity = visible ? '1' : '0';
    el.style.pointerEvents = visible ? 'auto' : 'none';
  }

  function loadYouTubeApi() {
    if (window.YT && window.YT.Player) {
      initYouTubePlayer();
      return;
    }
    window.onYouTubeIframeAPIReady = () => initYouTubePlayer();
    const tag = document.createElement('script');
    tag.src = 'https://www.youtube.com/iframe_api';
    document.head.appendChild(tag);
  }

  function initYouTubePlayer() {
    if (ytPlayer) return;
    ytPlayer = new YT.Player('yt-player', {
      width: '100%',
      height: '100%',
      playerVars: {
        autoplay: 1,
        controls: 1,
        rel: 0,
        modestbranding: 1,
        playsinline: 1,
        enablejsapi: 1,
      },
      events: {
        onReady: () => {
          ytReady = true;
          applyVolume(room.playback.volume, room.playback.muted);
          if (pendingVideoId) {
            const vid = pendingVideoId;
            pendingVideoId = null;
            startYouTubeVideo(vid);
          }
        },
        onStateChange: (ev) => {
          if (ev.data === YT.PlayerState.PLAYING) {
            els.autoplayGate.classList.add('hidden');
            clearTimeout(autoplayCheckTimer);
            room.playback.state = 'playing';
            els.btnPlayPause.textContent = '⏸ หยุด';
          } else if (ev.data === YT.PlayerState.ENDED) {
            els.autoplayGate.classList.add('hidden');
            advanceSong();
          } else if (ev.data === YT.PlayerState.PAUSED) {
            room.playback.state = 'paused';
            els.btnPlayPause.textContent = '▶ เล่น';
          }
        },
        onError: () => {
          showToast('วิดีโอ YouTube นี้ปิดการฝังจอ กำลังข้ามไปเพลงถัดไป...');
          setTimeout(() => advanceSong(), 2200);
        },
      },
    });
  }

  function startYouTubeVideo(videoId) {
    clearTimeout(autoplayCheckTimer);
    els.autoplayGate.classList.add('hidden');
    if (ytReady && ytPlayer && typeof ytPlayer.loadVideoById === 'function') {
      setYtVisible(true);
      try {
        ytPlayer.loadVideoById({ videoId, startSeconds: 0 });
        ytPlayer.playVideo();
      } catch {}
      autoplayCheckTimer = setTimeout(() => {
        if (!room.playback.currentSong || room.playback.state !== 'playing') return;
        try {
          const st = ytPlayer.getPlayerState();
          if (st === -1 || st === 5 || st === 2) {
            els.autoplayGate.classList.remove('hidden');
          }
        } catch {}
      }, 2200);
    } else {
      pendingVideoId = videoId;
    }
  }

  els.btnUnlockPlay.addEventListener('click', () => {
    window.KaraokeAudio.getCtx();
    els.autoplayGate.classList.add('hidden');
    if (room.playback.currentSong?.source === 'local') {
      els.localVideo.play().catch(() => {});
    } else if (ytReady && ytPlayer) {
      try {
        ytPlayer.unMute();
        ytPlayer.setVolume(room.playback.volume);
        ytPlayer.playVideo();
      } catch {}
    }
  });

  // ---- AudioWorklet Vocal Cut for Local Media ----
  async function attachLocalWorklet() {
    if (localAudioNode) return;
    try {
      const ac = await window.KaraokeAudio.ensureWorklet();
      if (!ac) return;
      localAudioNode = ac.createMediaElementSource(els.localVideo);
      localVoiceWorklet = new AudioWorkletNode(ac, 'karaoke-voice-processor', {
        numberOfInputs: 1,
        numberOfOutputs: 1,
        outputChannelCount: [2],
      });
      localAudioNode.connect(localVoiceWorklet).connect(ac.destination);
      applyVocalCut(room.playback.vocalCut);
    } catch {}
  }

  function applyVocalCut(enabled) {
    els.vocalBadge.classList.toggle('hidden', !enabled);
    els.btnVocalCut.className = enabled ? 'btn btn-pink btn-sm' : 'btn btn-ghost btn-sm';
    if (localVoiceWorklet) {
      const param = localVoiceWorklet.parameters.get('vocalCut');
      if (param) param.setValueAtTime(enabled ? 1 : 0, window.KaraokeAudio.getCtx().currentTime);
    }
  }

  function applyVolume(vol, muted) {
    const v = Math.max(0, Math.min(100, Number(vol) || 0));
    els.volumeRange.value = String(v);
    els.btnMute.textContent = muted || v === 0 ? '🔇' : v < 45 ? '🔉' : '🔊';
    if (ytReady && ytPlayer) {
      try {
        ytPlayer.setVolume(v);
        if (muted) ytPlayer.mute();
        else ytPlayer.unMute();
      } catch {}
    }
    els.localVideo.volume = v / 100;
    els.localVideo.muted = Boolean(muted);
  }

  function playSong(song) {
    if (!song) {
      activeSongQueueId = null;
      pendingVideoId = null;
      clearTimeout(autoplayCheckTimer);
      els.autoplayGate.classList.add('hidden');
      if (ytReady && ytPlayer) try { ytPlayer.stopVideo(); } catch {}
      setYtVisible(false);
      els.localVideo.pause();
      els.localVideo.removeAttribute('src');
      els.localVideo.classList.add('hidden');
      els.localAudioView.classList.add('hidden');
      els.idleScreen.classList.remove('hidden');
      els.progressFill.style.width = '0%';
      return;
    }
    els.idleScreen.classList.add('hidden');
    if (activeSongQueueId === song.queueId) return;
    activeSongQueueId = song.queueId;

    if (song.source === 'local') {
      if (ytReady && ytPlayer) try { ytPlayer.stopVideo(); } catch {}
      setYtVisible(false);
      const f = localFiles.get(song.localId);
      if (!f) {
        showToast(`ไม่พบไฟล์ "${song.title}" — ข้ามไปเพลงถัดไป`);
        setTimeout(() => advanceSong(), 1800);
        return;
      }
      attachLocalWorklet();
      els.localVideo.src = f.url;
      const isVideo = f.mediaType === 'video';
      els.localVideo.classList.toggle('hidden', !isVideo);
      els.localAudioView.classList.toggle('hidden', isVideo);
      els.localAudioTitle.textContent = song.title;
      els.localAudioArtist.textContent = `${song.artist} · ขอโดย ${song.requestedBy}`;
      els.localVideo.play().catch(() => els.autoplayGate.classList.remove('hidden'));
    } else {
      els.localVideo.pause();
      els.localVideo.classList.add('hidden');
      els.localAudioView.classList.add('hidden');
      startYouTubeVideo(song.videoId);
    }
  }

  els.localVideo.addEventListener('ended', () => advanceSong());

  function executeCommand(cmd, value) {
    const isLocal = room.playback.currentSong?.source === 'local';
    if (cmd === 'play') {
      if (isLocal) els.localVideo.play().catch(() => {});
      else if (ytReady && ytPlayer) ytPlayer.playVideo();
    } else if (cmd === 'pause') {
      if (isLocal) els.localVideo.pause();
      else if (ytReady && ytPlayer) ytPlayer.pauseVideo();
    } else if (cmd === 'replay') {
      if (isLocal) { els.localVideo.currentTime = 0; els.localVideo.play().catch(() => {}); }
      else if (ytReady && ytPlayer) { ytPlayer.seekTo(0, true); ytPlayer.playVideo(); }
    } else if (cmd === 'seek' && typeof value === 'number') {
      if (isLocal) els.localVideo.currentTime = value;
      else if (ytReady && ytPlayer) ytPlayer.seekTo(value, true);
    }
  }

  setInterval(() => {
    if (!room.playback.currentSong) return;
    const isLocal = room.playback.currentSong.source === 'local';
    let cur = 0; let dur = 0;
    if (isLocal) { cur = els.localVideo.currentTime || 0; dur = els.localVideo.duration || 0; }
    else if (ytReady && ytPlayer && typeof ytPlayer.getCurrentTime === 'function') {
      cur = ytPlayer.getCurrentTime() || 0;
      dur = ytPlayer.getDuration() || 0;
    }
    room.playback.currentTime = cur;
    room.playback.duration = dur;
    if (dur > 0) els.progressFill.style.width = `${Math.min(100, (cur / dur) * 100)}%`;
  }, 1000);

  // ---- Toast & Reaction UI ----
  function showToast(text) {
    const el = document.createElement('div');
    el.className = 'toast-item';
    el.textContent = text;
    els.toastStack.appendChild(el);
    setTimeout(() => {
      el.style.transition = 'opacity 0.35s ease, transform 0.35s ease';
      el.style.opacity = '0';
      el.style.transform = 'translateX(-16px)';
      setTimeout(() => el.remove(), 380);
    }, 3600);
  }

  function spawnReaction({ emoji, text, from }) {
    const b = document.createElement('div');
    b.className = 'reaction-bubble';
    b.style.left = `${10 + Math.random() * 58}%`;
    b.innerHTML = `<span style="font-size:22px">${escapeHtml(emoji || '❤️')}</span><span>${text ? escapeHtml(text) : escapeHtml(from || 'นักร้อง')}</span>${text ? `<span class="muted" style="font-size:12px">— ${escapeHtml(from)}</span>` : ''}`;
    els.reactionsLayer.appendChild(b);
    setTimeout(() => b.remove(), 4400);
  }

  // ---- Render TV UI ----
  function renderUI() {
    document.title = `จอ TV ห้อง ${room.id} · ${room.name}`;
    els.topRoomLabel.textContent = `ห้อง ${room.id} · รหัส ${room.passcode}`;
    els.topGuests.textContent = `📱 ${connectedRemoteCount()} เครื่องเชื่อมต่อ`;
    els.idleRoomName.textContent = room.name;
    els.idleRoomCode.textContent = room.id;
    els.idlePinCode.textContent = room.passcode;
    els.cornerRoomCode.textContent = room.id;
    els.cornerPinCode.textContent = room.passcode;

    if (room.playback.sceneMode !== lastSceneMode) {
      lastSceneMode = room.playback.sceneMode;
      window.renderBusScene(els.idleBus, { mode: lastSceneMode, label: `ห้อง ${room.id}` });
      els.btnToggleScene.textContent = lastSceneMode === 'day' ? '🌙' : '☀️';
    }

    const cur = room.playback.currentSong;
    playSong(cur);
    els.cornerQr.classList.toggle('hidden', !(cur && room.playback.showQr));

    if (cur) {
      els.nowTitle.textContent = cur.title;
      els.nowMeta.textContent = `${cur.artist} · ขอโดย ${cur.requestedBy}`;
      els.btnPlayPause.textContent = room.playback.state === 'playing' ? '⏸ หยุด' : '▶ เล่น';
    } else {
      els.nowTitle.textContent = 'ยังไม่มีเพลงกำลังเล่น — สแกน QR หรือกดเลือกเพลง';
      els.nowMeta.textContent = `เลขห้อง ${room.id} · รหัสเข้าห้อง ${room.passcode}`;
      els.btnPlayPause.textContent = '▶ เล่น';
    }

    if (room.queue.length > 0) {
      els.nextBadge.textContent = `คิวถัดไป: ${room.queue[0].title} (${room.queue[0].requestedBy})`;
      els.nextBadge.classList.remove('hidden');
    } else {
      els.nextBadge.classList.add('hidden');
    }

    applyVolume(room.playback.volume, room.playback.muted);
    applyVocalCut(room.playback.vocalCut);

    els.tvQueueCount.textContent = String(room.queue.length);
    els.drawerQueueCount.textContent = String(room.queue.length);
    if (!room.queue.length) {
      els.queueList.innerHTML = `<div class="muted" style="text-align:center;padding:24px 8px;font-size:13.5px">ยังไม่มีเพลงในคิว ค้นหาด้านบนหรือสแกน QR จากมือถือได้เลย</div>`;
    } else {
      els.queueList.innerHTML = room.queue.map((q, idx) => `
        <div class="song-item">
          <span class="q-num">${idx + 1}</span>
          ${q.source === 'local' ? `<div class="song-thumb-local">♫</div>` : `<img class="song-thumb" src="${escapeHtml(q.thumbnail)}" alt="">`}
          <div class="song-info">
            <div class="song-title">${escapeHtml(q.title)}</div>
            <div class="song-sub">ขอโดย ${escapeHtml(q.requestedBy)} ${q.duration ? `· ${escapeHtml(q.duration)}` : ''}</div>
          </div>
          <div class="song-btns">
            <button class="btn btn-primary btn-xs" data-qact="play" data-qid="${q.queueId}">▶</button>
            ${idx > 0 ? `<button class="btn btn-ghost btn-xs" data-qact="top" data-qid="${q.queueId}">⬆</button>` : ''}
            <button class="btn btn-danger btn-xs" data-qact="remove" data-qid="${q.queueId}">✕</button>
          </div>
        </div>
      `).join('');
    }

    if (document.activeElement !== els.setRoomName) els.setRoomName.value = room.name;
    if (document.activeElement !== els.setPasscode) els.setPasscode.value = room.passcode;
    els.optGuestControls.checked = room.settings.allowGuestControls;
    els.optGuestSkip.checked = room.settings.allowGuestSkip;
    els.optGuestReorder.checked = room.settings.allowGuestReorder;
  }

  // ---- Controls & UI Bindings ----
  els.btnPlayPause.addEventListener('click', () => { window.KaraokeAudio.getCtx(); handleRoomAction({ type: 'control', action: 'toggle_play' }); });
  els.btnNext.addEventListener('click', () => handleRoomAction({ type: 'control', action: 'next' }));
  els.btnReplay.addEventListener('click', () => handleRoomAction({ type: 'control', action: 'replay' }));
  els.btnMute.addEventListener('click', () => handleRoomAction({ type: 'control', action: 'mute_toggle' }));
  els.volumeRange.addEventListener('input', (e) => handleRoomAction({ type: 'control', action: 'volume', value: Number(e.target.value) }));
  els.btnVocalCut.addEventListener('click', () => handleRoomAction({ type: 'control', action: 'vocal_cut_toggle' }));
  els.btnToggleScene.addEventListener('click', () => handleRoomAction({ type: 'control', action: 'scene_toggle' }));
  els.btnToggleQr.addEventListener('click', () => handleRoomAction({ type: 'control', action: 'qr_toggle' }));
  els.btnFullscreen.addEventListener('click', () => {
    if (!document.fullscreenElement) document.documentElement.requestFullscreen?.().catch(() => {});
    else document.exitFullscreen?.().catch(() => {});
  });
  els.progressBar.addEventListener('click', (e) => {
    if (!room.playback.duration) return;
    const rect = els.progressBar.getBoundingClientRect();
    executeCommand('seek', Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)) * room.playback.duration);
  });

  document.getElementById('btnSfxApplause').addEventListener('click', () => handleRoomAction({ type: 'sfx', sound: 'applause' }));
  document.getElementById('btnSfxRimshot').addEventListener('click', () => handleRoomAction({ type: 'sfx', sound: 'rimshot' }));
  document.getElementById('btnSfxAirhorn').addEventListener('click', () => handleRoomAction({ type: 'sfx', sound: 'airhorn' }));

  function toggleDrawer(forceOpen) {
    if (typeof forceOpen === 'boolean') els.drawer.classList.toggle('closed', !forceOpen);
    else els.drawer.classList.toggle('closed');
  }
  els.btnToggleDrawer.addEventListener('click', () => toggleDrawer());
  document.getElementById('btnCloseDrawer').addEventListener('click', () => toggleDrawer(false));
  document.getElementById('idleOpenQueueBtn').addEventListener('click', () => { toggleDrawer(true); els.searchInput.focus(); });

  const dtabBtns = els.drawer.querySelectorAll('.seg-tab');
  const dtabPanels = {
    queue: document.getElementById('dtabQueue'),
    local: document.getElementById('dtabLocal'),
    settings: document.getElementById('dtabSettings'),
  };
  dtabBtns.forEach((b) => b.addEventListener('click', () => {
    dtabBtns.forEach((x) => x.classList.toggle('active', x === b));
    Object.entries(dtabPanels).forEach(([k, el]) => el.classList.toggle('hidden', k !== b.dataset.dtab));
  }));

  els.queueList.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-qact]');
    if (!btn) return;
    const { qact, qid } = btn.dataset;
    if (qact === 'play') handleRoomAction({ type: 'queue_play_now', queueId: qid });
    else if (qact === 'top') handleRoomAction({ type: 'queue_move', queueId: qid, direction: 'top' });
    else if (qact === 'remove') handleRoomAction({ type: 'queue_remove', queueId: qid });
  });
  document.getElementById('btnClearQueue').addEventListener('click', () => {
    if (confirm('ล้างคิวเพลงทั้งหมดใช่ไหม?')) handleRoomAction({ type: 'queue_clear' });
  });

  // Search on TV
  async function runTvSearch(q, category = '') {
    els.searchResults.classList.remove('hidden');
    els.searchResults.innerHTML = `<div class="muted" style="padding:10px;text-align:center">กำลังค้นหา...</div>`;
    const res = await searchSongs(q, { category });
    const items = (res.items || []).slice(0, 8);
    if (!items.length) {
      els.searchResults.innerHTML = `<div class="panel-card" style="padding:12px;text-align:center;font-size:13px">
        <div class="muted" style="margin-bottom:8px">ไม่พบในคลังเริ่มต้น — ค้นหาบน YouTube แล้วคัดลอกลิงก์มาวางช่องค้นหาได้เลย</div>
        <a href="${escapeHtml(res.youtubeSearchUrl || 'https://www.youtube.com')}" target="_blank" rel="noopener" class="btn btn-primary btn-xs">เปิดค้นหาบน YouTube ↗</a>
      </div>`;
      return;
    }
    els.searchResults.innerHTML = items.map((s, i) => `
      <div class="song-item">
        <img class="song-thumb" src="${escapeHtml(s.thumbnail)}" alt="">
        <div class="song-info">
          <div class="song-title">${escapeHtml(s.title)}</div>
          <div class="song-sub">${escapeHtml(s.artist)} ${s.duration ? `· ${escapeHtml(s.duration)}` : ''}</div>
        </div>
        <button class="btn btn-primary btn-xs" data-sidx="${i}">+ คิว</button>
      </div>
    `).join('');
    els.searchResults.dataset.items = JSON.stringify(items);
  }

  els.searchForm.addEventListener('submit', (e) => { e.preventDefault(); runTvSearch(els.searchInput.value.trim()); });
  document.getElementById('tvGenreChips').addEventListener('click', (e) => {
    const chip = e.target.closest('.chip');
    if (chip) runTvSearch('', chip.dataset.cat);
  });
  els.searchResults.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-sidx]');
    if (!btn) return;
    const song = JSON.parse(els.searchResults.dataset.items || '[]')[Number(btn.dataset.sidx)];
    if (song) {
      window.KaraokeAudio.getCtx();
      handleRoomAction({ type: 'queue_add', song, requestedBy: 'ผู้ดูแลจอ' });
      btn.textContent = '✓';
      btn.disabled = true;
    }
  });

  document.getElementById('addSampleSongsBtn').addEventListener('click', () => {
    window.KaraokeAudio.getCtx();
    const picks = window.KBusCore.getCatalog().slice(0, 3);
    picks.forEach((song) => handleRoomAction({ type: 'queue_add', song, requestedBy: 'เพลงฮิตแนะนำ' }));
  });

  // Local Files
  function renderLocalLibrary() {
    const arr = Array.from(localFiles.values());
    room.localLibrary = arr.map((f) => ({ localId: f.localId, title: f.title, artist: f.artist, mediaType: f.mediaType, source: 'local' }));
    if (!arr.length) {
      els.localLibraryList.innerHTML = `<div class="muted" style="text-align:center;padding:20px;font-size:13px">ยังไม่มีไฟล์เพลงในเครื่อง</div>`;
    } else {
      els.localLibraryList.innerHTML = arr.map((f) => `
        <div class="song-item">
          <div class="song-thumb-local">${f.mediaType === 'video' ? '🎬' : '♫'}</div>
          <div class="song-info"><div class="song-title">${escapeHtml(f.title)}</div><div class="song-sub">${escapeHtml(f.artist)}</div></div>
          <button class="btn btn-primary btn-xs" data-lid="${f.localId}">+ คิว</button>
        </div>
      `).join('');
    }
    broadcastState();
  }

  els.localFilesInput.addEventListener('change', (e) => {
    const files = Array.from(e.target.files || []);
    files.forEach((file) => {
      const localId = 'loc_' + Math.random().toString(36).slice(2, 9);
      const base = file.name.replace(/\.[^.]+$/, '');
      const parts = base.split(/\s*-\s*/);
      localFiles.set(localId, {
        localId,
        title: parts.length > 1 ? parts[1] : base,
        artist: parts.length > 1 ? parts[0] : 'เพลงในเครื่อง',
        mediaType: file.type.startsWith('video/') ? 'video' : 'audio',
        url: URL.createObjectURL(file),
      });
    });
    renderLocalLibrary();
    showToast(`เพิ่มไฟล์เพลงในเครื่องแล้ว ${files.length} เพลง`);
    e.target.value = '';
  });

  els.localLibraryList.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-lid]');
    if (!btn) return;
    const f = localFiles.get(btn.dataset.lid);
    if (f) handleRoomAction({ type: 'queue_add', song: { source: 'local', localId: f.localId, title: f.title, artist: f.artist }, requestedBy: 'คลังในเครื่อง' });
  });

  document.getElementById('btnSaveSettings').addEventListener('click', () => {
    const pin = els.setPasscode.value.trim();
    if (!/^\d{4}$/.test(pin)) return showToast('รหัสเข้าห้องต้องเป็นตัวเลข 4 หลัก');
    room.name = els.setRoomName.value.trim() || room.name;
    room.passcode = pin;
    room.settings.allowGuestControls = els.optGuestControls.checked;
    room.settings.allowGuestSkip = els.optGuestSkip.checked;
    room.settings.allowGuestReorder = els.optGuestReorder.checked;
    setSavedYtApiKey(els.setYtApiKey.value);
    broadcastState();
    showToast('บันทึกการตั้งค่าห้องเรียบร้อย');
  });

  document.getElementById('btnCopyInvite').addEventListener('click', async () => {
    const text = `มาร้องคาราโอเกะกัน! ห้อง ${room.id} รหัส ${room.passcode} → ${remoteUrl}`;
    try { await navigator.clipboard.writeText(text); showToast('คัดลอกลิงก์เชิญเพื่อนแล้ว!'); }
    catch { prompt('คัดลอกลิงก์:', text); }
  });

  window.addEventListener('keydown', (e) => {
    if (['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName)) return;
    if (e.code === 'Space') { e.preventDefault(); handleRoomAction({ type: 'control', action: 'toggle_play' }); }
    else if (e.key === 'n' || e.key === 'N') handleRoomAction({ type: 'control', action: 'next' });
    else if (e.key === 'q' || e.key === 'Q') toggleDrawer();
    else if (e.key === 'r' || e.key === 'R') handleRoomAction({ type: 'control', action: 'qr_toggle' });
    else if (e.key === 'm' || e.key === 'M') handleRoomAction({ type: 'control', action: 'mute_toggle' });
  });

  // Boot
  setYtVisible(false);
  loadYouTubeApi();
  initPeerHost();
  renderUI();
})();
