(() => {
  const pathParts = location.pathname.split('/').filter(Boolean);
  const roomId = pathParts[1] || '1600';
  const { apiFetch, RoomChannel } = window.KaraokeClient;
  const BuiltIn = window.BuiltInKaraokePlayer;

  const els = {
    lockOverlay: document.getElementById('tvLockOverlay'),
    transferHereBtn: document.getElementById('transferHereBtn'),
    goRemoteFromLock: document.getElementById('goRemoteFromLock'),
    idleScreen: document.getElementById('tvIdleScreen'),
    idleBus: document.getElementById('tvIdleBus'),
    idleRoomName: document.getElementById('tvIdleRoomName'),
    idleQrBox: document.getElementById('idleQrBox'),
    idleRoomCode: document.getElementById('idleRoomCode'),
    idlePinCode: document.getElementById('idlePinCode'),
    idleRemoteUrl: document.getElementById('idleRemoteUrl'),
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
    ytFallbackIframe: document.getElementById('yt-fallback-iframe'),
    builtInStage: document.getElementById('builtInStage'),
    biThumb: document.getElementById('biThumb'),
    biTitle: document.getElementById('biTitle'),
    biArtist: document.getElementById('biArtist'),
    biEqBars: document.getElementById('biEqBars'),
    biLyricLine: document.getElementById('biLyricLine'),
    biUnlockAudioBtn: document.getElementById('biUnlockAudioBtn'),
    biOpenLocalBtn: document.getElementById('biOpenLocalBtn'),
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
    optGuestControls: document.getElementById('optGuestControls'),
    optGuestSkip: document.getElementById('optGuestSkip'),
    optGuestReorder: document.getElementById('optGuestReorder'),
  };

  els.openRemoteTabBtn.href = `/r/${roomId}`;
  els.goRemoteFromLock.href = `/r/${roomId}`;

  let channel = null;
  let roomState = null;
  let activeSongQueueId = null;
  let ytPlayer = null;
  let ytReady = false;
  let ytBlocked = false;
  let usingBuiltIn = false;
  let pendingSong = null;
  let ytWaitTimer = null;
  let autoplayCheckTimer = null;
  let lastSceneMode = null;

  const localFiles = new Map();
  let localAudioNode = null;
  let localVoiceWorklet = null;

  const DEMO_LYRICS = [
    '♪ 3... 2... 1... เตรียมไมค์ให้พร้อม! ♪',
    '🎤 ร้องตามจังหวะดนตรีได้เลยครับ 🎶',
    '✨ ลองกด "ตัดเสียงร้อง" เพื่อปิดเสียงไกด์เมโลดี้ ✨',
    '🎉 ให้เพื่อนสแกน QR เพิ่มคิวหรือกดส่งเชียร์ขึ้นจอได้ทันที! 🎉',
  ];

  function escapeHtml(s) {
    return String(s || '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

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

  function send(payload) {
    return channel?.sendAction(payload);
  }

  async function loadQr() {
    try {
      const res = await apiFetch(`/api/rooms/${encodeURIComponent(roomId)}/qr`);
      const data = await res.json();
      if (data.ok) {
        els.idleQrBox.innerHTML = data.svg;
        els.cornerQrBox.innerHTML = data.svg;
        els.idleRemoteUrl.textContent = data.url;
      }
    } catch {}
  }

  // ---- YouTube IFrame API + Built-In Audio Stage Fallback ----
  function getYtDomEl() {
    return document.getElementById('yt-player');
  }

  function setYtVisible(visible) {
    const el = getYtDomEl();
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
    tag.onerror = () => {
      ytBlocked = true;
      if (pendingSong) startBuiltInStage(pendingSong);
    };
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
          ytBlocked = false;
          if (roomState?.playback) {
            applyVolume(roomState.playback.volume, roomState.playback.muted);
          }
          if (pendingSong && !usingBuiltIn) {
            const s = pendingSong;
            pendingSong = null;
            startYouTubeVideo(s);
          }
        },
        onStateChange: (ev) => {
          if (ev.data === YT.PlayerState.PLAYING) {
            els.autoplayGate.classList.add('hidden');
            clearTimeout(autoplayCheckTimer);
            reportProgress('playing');
          } else if (ev.data === YT.PlayerState.ENDED) {
            els.autoplayGate.classList.add('hidden');
            send({ type: 'song_ended', queueId: activeSongQueueId });
          } else if (ev.data === YT.PlayerState.PAUSED) {
            reportProgress('paused');
          }
        },
        onError: () => {
          if (roomState?.playback?.currentSong) {
            showToast('วิดีโอ YouTube เล่นไม่ได้ — สลับไปโหมดดนตรีคาราโอเกะในตัวให้ทันที');
            startBuiltInStage(roomState.playback.currentSong);
          }
        },
      },
    });
  }

  function startBuiltInStage(song) {
    clearTimeout(ytWaitTimer);
    clearTimeout(autoplayCheckTimer);
    usingBuiltIn = true;
    setYtVisible(false);
    els.ytFallbackIframe.classList.add('hidden');
    els.autoplayGate.classList.add('hidden');
    els.builtInStage.classList.remove('hidden');

    els.biThumb.src = song.thumbnail || (song.videoId ? `/api/thumb/${song.videoId}` : '/icon.svg');
    els.biTitle.textContent = song.title;
    els.biArtist.textContent = `${song.artist || 'Karaoke'} · ขอโดย ${song.requestedBy}`;

    const bars = Array.from(els.biEqBars.querySelectorAll('.eq-bar'));
    BuiltIn.setVolume(roomState?.playback?.volume ?? 85, roomState?.playback?.muted);
    BuiltIn.setVocalCut(Boolean(roomState?.playback?.vocalCut));

    BuiltIn.start(song, {
      onTick: (cur, dur, beat) => {
        if (dur > 0) els.progressFill.style.width = `${Math.min(100, (cur / dur) * 100)}%`;
        bars.forEach((bar, i) => {
          const h = 10 + ((Math.sin(cur * 5 + i * 0.9 + beat) + 1) * 0.5) * 32;
          bar.style.height = `${Math.round(h)}px`;
        });
        const lineIdx = Math.floor(cur / 4) % DEMO_LYRICS.length;
        els.biLyricLine.textContent = DEMO_LYRICS[lineIdx];
        els.biUnlockAudioBtn.classList.toggle('hidden', !BuiltIn.isAudioSuspended());
      },
      onEnded: () => {
        send({ type: 'song_ended', queueId: activeSongQueueId });
      },
    });

    if (roomState?.playback?.state === 'paused') {
      BuiltIn.pause();
    }
    els.biUnlockAudioBtn.classList.toggle('hidden', !BuiltIn.isAudioSuspended());
  }

  function startYouTubeVideo(song) {
    clearTimeout(autoplayCheckTimer);
    clearTimeout(ytWaitTimer);
    els.autoplayGate.classList.add('hidden');

    if (ytBlocked) {
      startBuiltInStage(song);
      return;
    }

    if (ytReady && ytPlayer && typeof ytPlayer.loadVideoById === 'function') {
      usingBuiltIn = false;
      BuiltIn.stop();
      els.builtInStage.classList.add('hidden');
      els.ytFallbackIframe.classList.add('hidden');
      setYtVisible(true);
      try {
        ytPlayer.loadVideoById({ videoId: song.videoId, startSeconds: 0 });
        ytPlayer.playVideo();
      } catch {}

      autoplayCheckTimer = setTimeout(() => {
        if (!roomState?.playback?.currentSong || roomState.playback.state !== 'playing' || usingBuiltIn) return;
        try {
          const st = ytPlayer.getPlayerState();
          if (st === -1 || st === 5 || st === 2) {
            els.autoplayGate.classList.remove('hidden');
          }
        } catch {}
      }, 2400);
    } else {
      pendingSong = song;
      // Wait up to 2.5s for YouTube API — if blocked by Preview sandbox, auto-start Built-In Karaoke Audio Stage!
      ytWaitTimer = setTimeout(() => {
        if (!ytReady && roomState?.playback?.currentSong?.queueId === song.queueId) {
          ytBlocked = true;
          startBuiltInStage(song);
        }
      }, 2500);
    }
  }

  els.biUnlockAudioBtn.addEventListener('click', () => {
    window.KaraokeAudio.getCtx();
    BuiltIn.resume();
    els.biUnlockAudioBtn.classList.add('hidden');
    showToast('เปิดเสียงดนตรีคาราโอเกะแล้ว 🔊');
  });

  els.biOpenLocalBtn.addEventListener('click', () => {
    toggleDrawer(true);
    const localTabBtn = els.drawer.querySelector('[data-dtab="local"]');
    localTabBtn?.click();
  });

  els.btnUnlockPlay.addEventListener('click', () => {
    window.KaraokeAudio.getCtx();
    els.autoplayGate.classList.add('hidden');
    if (usingBuiltIn) {
      BuiltIn.resume();
    } else if (roomState?.playback?.currentSong?.source === 'local') {
      els.localVideo.play().catch(() => {});
    } else if (ytReady && ytPlayer) {
      try {
        ytPlayer.unMute();
        ytPlayer.setVolume(roomState?.playback?.volume ?? 85);
        ytPlayer.playVideo();
      } catch {}
    }
  });

  // Unlock Web Audio on first tap anywhere on TV screen
  document.addEventListener('pointerdown', () => {
    const ac = window.KaraokeAudio.getCtx();
    if (ac && ac.state === 'suspended') ac.resume().catch(() => {});
    if (usingBuiltIn && els.biUnlockAudioBtn) {
      setTimeout(() => els.biUnlockAudioBtn.classList.toggle('hidden', !BuiltIn.isAudioSuspended()), 120);
    }
  }, { passive: true });

  // ---- AudioWorklet Setup for Local Media Vocal Cut ----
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
      applyVocalCut(Boolean(roomState?.playback?.vocalCut));
    } catch {}
  }

  function applyVocalCut(enabled) {
    els.vocalBadge.classList.toggle('hidden', !enabled);
    els.btnVocalCut.className = enabled ? 'btn btn-pink btn-sm' : 'btn btn-ghost btn-sm';
    BuiltIn.setVocalCut(Boolean(enabled));
    if (localVoiceWorklet) {
      const param = localVoiceWorklet.parameters.get('vocalCut');
      if (param) param.setValueAtTime(enabled ? 1 : 0, window.KaraokeAudio.getCtx().currentTime);
    }
  }

  function applyVolume(vol, muted) {
    const v = Math.max(0, Math.min(100, Number(vol) || 0));
    els.volumeRange.value = String(v);
    els.btnMute.textContent = muted || v === 0 ? '🔇' : v < 45 ? '🔉' : '🔊';
    BuiltIn.setVolume(v, muted);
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

  // ---- Playback Switcher ----
  function playSong(song) {
    if (!song) {
      activeSongQueueId = null;
      pendingSong = null;
      usingBuiltIn = false;
      clearTimeout(ytWaitTimer);
      clearTimeout(autoplayCheckTimer);
      BuiltIn.stop();
      els.builtInStage.classList.add('hidden');
      els.autoplayGate.classList.add('hidden');
      if (ytReady && ytPlayer) {
        try { ytPlayer.stopVideo(); } catch {}
      }
      els.ytFallbackIframe.classList.add('hidden');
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
      usingBuiltIn = false;
      BuiltIn.stop();
      els.builtInStage.classList.add('hidden');
      if (ytReady && ytPlayer) {
        try { ytPlayer.stopVideo(); } catch {}
      }
      setYtVisible(false);
      const fileEntry = localFiles.get(song.localId);
      if (!fileEntry) {
        showToast(`ไม่พบไฟล์เพลงในเครื่อง "${song.title}" — ข้ามไปเพลงถัดไป`);
        const failedId = activeSongQueueId;
        setTimeout(() => send({ type: 'song_ended', queueId: failedId }), 1800);
        return;
      }
      attachLocalWorklet();
      els.localVideo.src = fileEntry.url;
      const isVideo = fileEntry.mediaType === 'video';
      els.localVideo.classList.toggle('hidden', !isVideo);
      els.localAudioView.classList.toggle('hidden', isVideo);
      els.localAudioTitle.textContent = song.title;
      els.localAudioArtist.textContent = `${song.artist || 'เพลงในเครื่อง'} · ขอโดย ${song.requestedBy}`;
      if (fileEntry.lyrics) {
        els.localLyricsBox.textContent = fileEntry.lyrics;
        els.localLyricsBox.classList.remove('hidden');
      } else {
        els.localLyricsBox.classList.add('hidden');
      }
      els.localVideo.play().catch(() => {
        els.autoplayGate.classList.remove('hidden');
      });
    } else {
      els.localVideo.pause();
      els.localVideo.classList.add('hidden');
      els.localAudioView.classList.add('hidden');
      startYouTubeVideo(song);
    }
  }

  els.localVideo.addEventListener('ended', () => {
    send({ type: 'song_ended', queueId: activeSongQueueId });
  });

  function executeCommand(cmd, value) {
    const isLocal = roomState?.playback?.currentSong?.source === 'local';
    if (cmd === 'play') {
      if (usingBuiltIn) BuiltIn.resume();
      else if (isLocal) els.localVideo.play().catch(() => {});
      else if (ytReady && ytPlayer) ytPlayer.playVideo();
    } else if (cmd === 'pause') {
      if (usingBuiltIn) BuiltIn.pause();
      else if (isLocal) els.localVideo.pause();
      else if (ytReady && ytPlayer) ytPlayer.pauseVideo();
    } else if (cmd === 'replay') {
      if (usingBuiltIn) { BuiltIn.seek(0); BuiltIn.resume(); }
      else if (isLocal) { els.localVideo.currentTime = 0; els.localVideo.play().catch(() => {}); }
      else if (ytReady && ytPlayer) { ytPlayer.seekTo(0, true); ytPlayer.playVideo(); }
    } else if (cmd === 'seek' && typeof value === 'number') {
      if (usingBuiltIn) BuiltIn.seek(value);
      else if (isLocal) els.localVideo.currentTime = value;
      else if (ytReady && ytPlayer) ytPlayer.seekTo(value, true);
    } else if (cmd === 'volume') {
      applyVolume(value, roomState?.playback?.muted);
    } else if (cmd === 'mute') {
      applyVolume(roomState?.playback?.volume ?? 85, value);
    } else if (cmd === 'vocal_cut') {
      applyVocalCut(Boolean(value));
    } else if (cmd === 'fullscreen') {
      toggleFullscreen();
    }
  }

  function toggleFullscreen() {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  }

  function reportProgress(overrideState) {
    if (!roomState?.playback?.currentSong) return;
    const isLocal = roomState.playback.currentSong.source === 'local';
    let cur = 0;
    let dur = 0;
    if (usingBuiltIn) {
      const st = BuiltIn.getState();
      cur = st.elapsedSec;
      dur = st.totalSec;
    } else if (isLocal) {
      cur = els.localVideo.currentTime || 0;
      dur = els.localVideo.duration || 0;
    } else if (ytReady && ytPlayer && typeof ytPlayer.getCurrentTime === 'function') {
      cur = ytPlayer.getCurrentTime() || 0;
      dur = ytPlayer.getDuration() || 0;
    }
    if (dur > 0) {
      els.progressFill.style.width = `${Math.min(100, (cur / dur) * 100)}%`;
    }
    if (overrideState) {
      send({ type: 'tv_progress', currentTime: cur, duration: dur, state: overrideState });
    }
  }

  setInterval(() => {
    if (roomState?.playback?.currentSong) reportProgress();
  }, 1500);

  // ---- UI Rendering ----
  function renderRoomState(room, connectedRemotes = 0) {
    roomState = room;
    document.title = `จอ TV ห้อง ${room.id} · ${room.name}`;
    els.topRoomLabel.textContent = `ห้อง ${room.id} · รหัส ${room.passcode || '----'}`;
    els.topGuests.textContent = `📱 ${connectedRemotes} เครื่องเชื่อมต่อ`;
    els.idleRoomName.textContent = room.name;
    els.idleRoomCode.textContent = room.id;
    els.idlePinCode.textContent = room.passcode || '----';
    els.cornerRoomCode.textContent = room.id;
    els.cornerPinCode.textContent = room.passcode || '----';

    const mode = room.playback.sceneMode || 'day';
    if (mode !== lastSceneMode) {
      lastSceneMode = mode;
      window.renderBusScene(els.idleBus, { mode, label: `ห้อง ${room.id}` });
      els.btnToggleScene.textContent = mode === 'day' ? '🌙' : '☀️';
    }

    const cur = room.playback.currentSong;
    playSong(cur);

    // Sync paused/playing state for built-in player when remote toggles play/pause
    if (usingBuiltIn && cur) {
      if (room.playback.state === 'paused') BuiltIn.pause();
      else if (room.playback.state === 'playing') BuiltIn.resume();
    }

    const showCornerQr = Boolean(cur && room.playback.showQr);
    els.cornerQr.classList.toggle('hidden', !showCornerQr);

    if (cur) {
      els.nowTitle.textContent = cur.title;
      els.nowMeta.textContent = `${cur.artist || 'YouTube'} · ขอโดย ${cur.requestedBy}`;
      els.btnPlayPause.textContent = room.playback.state === 'playing' ? '⏸ หยุด' : '▶ เล่น';
    } else {
      els.nowTitle.textContent = 'ยังไม่มีเพลงกำลังเล่น — สแกน QR เพื่อขอเพลง';
      els.nowMeta.textContent = `เลขห้อง ${room.id} · รหัสเข้าห้อง ${room.passcode || '----'}`;
      els.btnPlayPause.textContent = '▶ เล่น';
    }

    if (room.queue.length > 0) {
      const nxt = room.queue[0];
      els.nextBadge.textContent = `คิวถัดไป: ${nxt.title} (${nxt.requestedBy})`;
      els.nextBadge.classList.remove('hidden');
    } else {
      els.nextBadge.classList.add('hidden');
    }

    applyVolume(room.playback.volume, room.playback.muted);
    applyVocalCut(room.playback.vocalCut);

    els.tvQueueCount.textContent = String(room.queue.length);
    els.drawerQueueCount.textContent = String(room.queue.length);
    renderQueueList(room.queue);

    if (document.activeElement !== els.setRoomName) els.setRoomName.value = room.name;
    if (document.activeElement !== els.setPasscode && room.passcode) els.setPasscode.value = room.passcode;
    els.optGuestControls.checked = room.settings.allowGuestControls;
    els.optGuestSkip.checked = room.settings.allowGuestSkip;
    els.optGuestReorder.checked = room.settings.allowGuestReorder;
  }

  function renderQueueList(queue) {
    if (!queue.length) {
      els.queueList.innerHTML = `<div class="muted" style="text-align:center;padding:24px 8px;font-size:13.5px">ยังไม่มีเพลงในคิว ค้นหาด้านบนหรือสแกน QR จากมือถือได้เลย</div>`;
      return;
    }
    els.queueList.innerHTML = queue.map((q, idx) => `
      <div class="song-item">
        <span class="q-num">${idx + 1}</span>
        ${q.source === 'local'
          ? `<div class="song-thumb-local">♫</div>`
          : `<img class="song-thumb" src="${escapeHtml(q.thumbnail || (q.videoId ? '/api/thumb/' + q.videoId : '/icon.svg'))}" alt="">`}
        <div class="song-info">
          <div class="song-title">${escapeHtml(q.title)}</div>
          <div class="song-sub">ขอโดย ${escapeHtml(q.requestedBy)} ${q.duration ? `· ${escapeHtml(q.duration)}` : ''}</div>
        </div>
        <div class="song-btns">
          <button class="btn btn-primary btn-xs" data-qact="play" data-qid="${q.queueId}" title="ร้องเพลงนี้เลย">▶</button>
          ${idx > 0 ? `<button class="btn btn-ghost btn-xs" data-qact="top" data-qid="${q.queueId}" title="เลื่อนขึ้นคิวแรก">⬆</button>` : ''}
          <button class="btn btn-danger btn-xs" data-qact="remove" data-qid="${q.queueId}" title="ลบออกจากคิว">✕</button>
        </div>
      </div>
    `).join('');
  }

  function startChannel() {
    if (channel) channel.stop();
    channel = new RoomChannel({
      roomId,
      role: 'tv',
      onMessage: (msg) => {
        if (msg.type === 'tv_locked_elsewhere') {
          els.lockOverlay.classList.remove('hidden');
          els.transferHereBtn.classList.toggle('hidden', msg.canTransfer === false);
          return;
        }
        if (msg.type === 'error' && msg.code === 'ROOM_NOT_FOUND') {
          showToast('ไม่พบห้องนี้ กำลังพากลับหน้าแรก...');
          setTimeout(() => (location.href = '/'), 2000);
          return;
        }
        if (msg.type === 'room_state') {
          els.lockOverlay.classList.add('hidden');
          renderRoomState(msg.room, msg.connectedRemotes);
        } else if (msg.type === 'tv_command') {
          executeCommand(msg.command, msg.value);
        } else if (msg.type === 'toast') {
          showToast(msg.text);
        } else if (msg.type === 'sfx') {
          window.KaraokeAudio.playSfx(msg.sound);
          if (msg.sound !== 'chime') {
            const icons = { applause: '👏 ปรบมือ!', cheer: '🎉 เสียงเชียร์!', rimshot: '🥁 ตึงโป๊ะ!', airhorn: '📯 แอร์ฮอร์น!', fanfare: '✨ ฟันแฟร์!' };
            spawnReaction({ emoji: '', text: icons[msg.sound] || '🎵', from: msg.from || 'TV' });
          }
        } else if (msg.type === 'reaction') {
          spawnReaction(msg);
        }
      },
    });
    channel.start();
  }

  // ---- Event Listeners ----
  els.transferHereBtn.addEventListener('click', async () => {
    const res = await apiFetch(`/api/rooms/${encodeURIComponent(roomId)}/transfer`, { method: 'POST' });
    const data = await res.json();
    if (data.ok) {
      els.lockOverlay.classList.add('hidden');
      startChannel();
    } else {
      alert(data.error || 'ไม่สามารถย้ายจอได้');
    }
  });

  els.btnPlayPause.addEventListener('click', () => {
    window.KaraokeAudio.getCtx();
    send({ type: 'control', action: 'toggle_play' });
  });
  els.btnNext.addEventListener('click', () => send({ type: 'control', action: 'next' }));
  els.btnReplay.addEventListener('click', () => send({ type: 'control', action: 'replay' }));
  els.btnMute.addEventListener('click', () => send({ type: 'control', action: 'mute_toggle' }));
  els.volumeRange.addEventListener('input', (e) => {
    const val = Number(e.target.value);
    applyVolume(val, val === 0);
    send({ type: 'control', action: 'volume', value: val });
  });
  els.btnVocalCut.addEventListener('click', () => send({ type: 'control', action: 'vocal_cut_toggle' }));
  els.btnToggleScene.addEventListener('click', () => send({ type: 'control', action: 'scene_toggle' }));
  els.btnToggleQr.addEventListener('click', () => send({ type: 'control', action: 'qr_toggle' }));
  els.btnFullscreen.addEventListener('click', toggleFullscreen);

  els.progressBar.addEventListener('click', (e) => {
    const dur = usingBuiltIn ? BuiltIn.getState().totalSec : (roomState?.playback?.duration || 0);
    if (!dur) return;
    const rect = els.progressBar.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    executeCommand('seek', ratio * dur);
  });

  document.getElementById('btnSfxApplause').addEventListener('click', () => {
    window.KaraokeAudio.playSfx('applause');
    spawnReaction({ emoji: '👏', text: 'ปรบมือ!', from: 'TV' });
  });
  document.getElementById('btnSfxRimshot').addEventListener('click', () => {
    window.KaraokeAudio.playSfx('rimshot');
    spawnReaction({ emoji: '🥁', text: 'ตึงโป๊ะ!', from: 'TV' });
  });
  document.getElementById('btnSfxAirhorn').addEventListener('click', () => {
    window.KaraokeAudio.playSfx('airhorn');
    spawnReaction({ emoji: '📯', text: 'ปู๊นนน!', from: 'TV' });
  });

  function toggleDrawer(forceOpen) {
    if (typeof forceOpen === 'boolean') els.drawer.classList.toggle('closed', !forceOpen);
    else els.drawer.classList.toggle('closed');
  }
  els.btnToggleDrawer.addEventListener('click', () => toggleDrawer());
  document.getElementById('btnCloseDrawer').addEventListener('click', () => toggleDrawer(false));
  document.getElementById('idleOpenQueueBtn').addEventListener('click', () => {
    toggleDrawer(true);
    els.searchInput.focus();
  });

  const dtabBtns = els.drawer.querySelectorAll('.seg-tab');
  const dtabPanels = {
    queue: document.getElementById('dtabQueue'),
    local: document.getElementById('dtabLocal'),
    settings: document.getElementById('dtabSettings'),
  };
  dtabBtns.forEach((b) => {
    b.addEventListener('click', () => {
      dtabBtns.forEach((x) => x.classList.toggle('active', x === b));
      Object.entries(dtabPanels).forEach(([k, el]) => el.classList.toggle('hidden', k !== b.dataset.dtab));
    });
  });

  els.queueList.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-qact]');
    if (!btn) return;
    const { qact, qid } = btn.dataset;
    if (qact === 'play') send({ type: 'queue_play_now', queueId: qid });
    else if (qact === 'top') send({ type: 'queue_move', queueId: qid, direction: 'top' });
    else if (qact === 'remove') send({ type: 'queue_remove', queueId: qid });
  });

  document.getElementById('btnClearQueue').addEventListener('click', () => {
    if (confirm('ล้างคิวเพลงทั้งหมดใช่ไหม?')) send({ type: 'queue_clear' });
  });

  els.searchForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const q = els.searchInput.value.trim();
    if (!q) return;
    els.searchResults.classList.remove('hidden');
    els.searchResults.innerHTML = `<div class="muted" style="padding:10px;text-align:center">กำลังค้นหา...</div>`;
    try {
      const res = await apiFetch(`/api/search?q=${encodeURIComponent(q)}`);
      const data = await res.json();
      const items = data.items || [];
      if (!items.length) {
        els.searchResults.innerHTML = `<div class="muted" style="padding:10px;text-align:center">ไม่พบเพลงที่ค้นหา</div>`;
        return;
      }
      els.searchResults.innerHTML = items.slice(0, 6).map((s, i) => `
        <div class="song-item">
          <img class="song-thumb" src="${escapeHtml(s.thumbnail)}" alt="">
          <div class="song-info">
            <div class="song-title">${escapeHtml(s.title)}</div>
            <div class="song-sub">${escapeHtml(s.artist)} ${s.duration ? `· ${escapeHtml(s.duration)}` : ''}</div>
          </div>
          <button class="btn btn-primary btn-xs" data-sidx="${i}">+ คิว</button>
        </div>
      `).join('');
      els.searchResults.dataset.items = JSON.stringify(items.slice(0, 6));
    } catch {
      els.searchResults.innerHTML = `<div class="alert alert-error">ค้นหาไม่สำเร็จ</div>`;
    }
  });

  els.searchResults.addEventListener('click', async (e) => {
    const btn = e.target.closest('button[data-sidx]');
    if (!btn) return;
    const items = JSON.parse(els.searchResults.dataset.items || '[]');
    const song = items[Number(btn.dataset.sidx)];
    if (song) {
      window.KaraokeAudio.getCtx();
      btn.disabled = true;
      btn.textContent = '...';
      const r = await send({ type: 'queue_add', song, requestedBy: 'ผู้ดูแลจอ' });
      btn.textContent = r?.ok ? '✓ เพิ่มแล้ว' : 'ลองใหม่';
      if (!r?.ok) btn.disabled = false;
    }
  });

  document.getElementById('addSampleSongsBtn').addEventListener('click', async () => {
    window.KaraokeAudio.getCtx();
    const btn = document.getElementById('addSampleSongsBtn');
    btn.disabled = true;
    btn.textContent = 'กำลังเพิ่มเพลงไทย...';
    try {
      const res = await apiFetch('/api/search?q=');
      const data = await res.json();
      const picks = (data.items || []).slice(0, 3);
      for (const song of picks) {
        await send({ type: 'queue_add', song, requestedBy: 'เพลงแนะนำ' });
      }
    } finally {
      btn.disabled = false;
      btn.textContent = '🎵 เพิ่มเพลงตัวอย่างลงคิวเลย';
    }
  });

  function syncLocalLibraryToServer() {
    const meta = Array.from(localFiles.values()).map((f) => ({
      localId: f.localId,
      title: f.title,
      artist: f.artist,
      duration: f.duration,
      lyrics: f.lyrics,
      mediaType: f.mediaType,
    }));
    send({ type: 'local_library_sync', items: meta });
    renderLocalLibrary();
  }

  function renderLocalLibrary() {
    const arr = Array.from(localFiles.values());
    if (!arr.length) {
      els.localLibraryList.innerHTML = `<div class="muted" style="text-align:center;padding:20px;font-size:13px">ยังไม่มีไฟล์เพลงในเครื่อง</div>`;
      return;
    }
    els.localLibraryList.innerHTML = arr.map((f) => `
      <div class="song-item">
        <div class="song-thumb-local">${f.mediaType === 'video' ? '🎬' : '♫'}</div>
        <div class="song-info">
          <div class="song-title">${escapeHtml(f.title)}</div>
          <div class="song-sub">${escapeHtml(f.artist)}</div>
        </div>
        <button class="btn btn-primary btn-xs" data-lid="${f.localId}">+ คิว</button>
      </div>
    `).join('');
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
        artist: parts.length > 1 ? parts[0] : 'ไฟล์เพลงในเครื่อง',
        duration: '',
        lyrics: '',
        mediaType: file.type.startsWith('video/') ? 'video' : 'audio',
        url: URL.createObjectURL(file),
      });
    });
    syncLocalLibraryToServer();
    showToast(`เพิ่มไฟล์เพลงเข้าคลังในเครื่องแล้ว ${files.length} เพลง`);
    e.target.value = '';
  });

  els.localLibraryList.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-lid]');
    if (!btn) return;
    const f = localFiles.get(btn.dataset.lid);
    if (!f) return;
    send({
      type: 'queue_add',
      song: { source: 'local', localId: f.localId, title: f.title, artist: f.artist, lyrics: f.lyrics },
      requestedBy: 'คลังในเครื่อง',
    });
  });

  document.getElementById('btnSaveSettings').addEventListener('click', () => {
    const pin = els.setPasscode.value.trim();
    if (!/^\d{4}$/.test(pin)) {
      showToast('รหัสเข้าห้องต้องเป็นตัวเลข 4 หลัก');
      return;
    }
    send({
      type: 'update_settings',
      name: els.setRoomName.value.trim(),
      passcode: pin,
      settings: {
        allowGuestControls: els.optGuestControls.checked,
        allowGuestSkip: els.optGuestSkip.checked,
        allowGuestReorder: els.optGuestReorder.checked,
      },
    });
    showToast('บันทึกการตั้งค่าห้องเรียบร้อย');
  });

  window.addEventListener('keydown', (e) => {
    if (['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName)) return;
    if (e.code === 'Space') { e.preventDefault(); send({ type: 'control', action: 'toggle_play' }); }
    else if (e.key === 'n' || e.key === 'N') send({ type: 'control', action: 'next' });
    else if (e.key === 'q' || e.key === 'Q') toggleDrawer();
    else if (e.key === 'r' || e.key === 'R') send({ type: 'control', action: 'qr_toggle' });
    else if (e.key === 'm' || e.key === 'M') send({ type: 'control', action: 'mute_toggle' });
    else if (e.key === 'f' || e.key === 'F') toggleFullscreen();
  });

  // Boot
  setYtVisible(false);
  loadQr();
  loadYouTubeApi();
  renderLocalLibrary();
  startChannel();
})();
