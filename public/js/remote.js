(() => {
  const pathParts = location.pathname.split('/').filter(Boolean);
  const roomId = pathParts[1] || '1600';
  const { apiFetch, RoomChannel } = window.KaraokeClient;

  const els = {
    gate: document.getElementById('remoteGate'),
    gateBus: document.getElementById('gateBusBanner'),
    gateTitle: document.getElementById('gateTitle'),
    gateSub: document.getElementById('gateSub'),
    gateAlert: document.getElementById('gateAlert'),
    gateForm: document.getElementById('gateForm'),
    doorPin: document.getElementById('doorPin'),
    guestNick: document.getElementById('guestNick'),
    app: document.getElementById('remoteApp'),
    roomTitle: document.getElementById('remRoomTitle'),
    statusLine: document.getElementById('remStatusLine'),
    nickBadge: document.getElementById('remNickBadge'),
    nowTitle: document.getElementById('remNowTitle'),
    nowMeta: document.getElementById('remNowMeta'),
    remToast: document.getElementById('remToast'),
    searchForm: document.getElementById('remSearchForm'),
    searchInput: document.getElementById('remSearchInput'),
    karaokeToggle: document.getElementById('remKaraokeToggle'),
    searchMode: document.getElementById('remSearchMode'),
    searchNotice: document.getElementById('remSearchNotice'),
    searchList: document.getElementById('remSearchList'),
    localCount: document.getElementById('remLocalCount'),
    queueCountTitle: document.getElementById('remQueueCountTitle'),
    navQueueBadge: document.getElementById('navQueueBadge'),
    queueList: document.getElementById('remQueueList'),
    historySection: document.getElementById('remHistorySection'),
    historyList: document.getElementById('remHistoryList'),
    controlLocked: document.getElementById('remControlLocked'),
    ctrlPlayPause: document.getElementById('ctrlPlayPause'),
    ctrlMute: document.getElementById('ctrlMute'),
    ctrlVocal: document.getElementById('ctrlVocal'),
    volSlider: document.getElementById('remVolSlider'),
    volVal: document.getElementById('remVolVal'),
    cheerForm: document.getElementById('cheerForm'),
    cheerInput: document.getElementById('cheerInput'),
  };

  let channel = null;
  let roomState = null;
  let activePin = sessionStorage.getItem(`kp_pin_${roomId}`) || '';
  let myNick = sessionStorage.getItem('kp_nick') || '';
  let lastSearchItems = [];
  let showingLocal = false;

  const FALLBACK_SONGS = [
    { source: 'youtube', videoId: 'g42bCc986zg', title: 'คาราโอเกะ พูดในใจ - bodyslam', artist: 'GMM Karaoke', duration: '4:04', thumbnail: '/api/thumb/g42bCc986zg' },
    { source: 'youtube', videoId: 'ClI__RPxuEY', title: 'คาราโอเกะ ซ่อนกลิ่น - PALMY', artist: 'GMM Karaoke', duration: '4:41', thumbnail: '/api/thumb/ClI__RPxuEY' },
    { source: 'youtube', videoId: 'rIIEND3T12o', title: 'คาราโอเกะ ลมเปลี่ยนทิศ - BIG ASS', artist: 'GMM Karaoke', duration: '4:36', thumbnail: '/api/thumb/rIIEND3T12o' },
    { source: 'youtube', videoId: 'gjb6ee6fSds', title: 'รักติดไซเรน คาราโอเกะ - ไอซ์ พาริส, แพรวา', artist: 'RAMAKIENX Karaoke', duration: '4:22', thumbnail: '/api/thumb/gjb6ee6fSds' },
    { source: 'youtube', videoId: 'FRLwtRz0MK4', title: 'คาราโอเกะ แพ้ทาง - LABANOON', artist: 'GMM Karaoke', duration: '3:52', thumbnail: '/api/thumb/FRLwtRz0MK4' },
    { source: 'youtube', videoId: 'bK799F4DCAU', title: 'คาราโอเกะ ทรงอย่างแบด (Bad Boy) - PAPER PLANES', artist: 'GMM Karaoke', duration: '4:20', thumbnail: '/api/thumb/bK799F4DCAU' },
    { source: 'youtube', videoId: 'ReF0Hol-6_I', title: 'คู่คอง Ost.นาคี คาราโอเกะ - ก้อง ห้วยไร่', artist: 'Ch3Thailand Music', duration: '4:08', thumbnail: '/api/thumb/ReF0Hol-6_I' },
    { source: 'youtube', videoId: '4ugcrJroZ3Y', title: 'คำแพง คาราโอเกะ - แซ็ค ชุมแพ', artist: 'RongKeKun Karaoke', duration: '4:15', thumbnail: '/api/thumb/4ugcrJroZ3Y' },
  ];

  window.renderBusScene(els.gateBus, { mode: 'day', label: `ห้อง ${roomId}`, compact: true });
  els.gateTitle.textContent = `ห้อง ${roomId}`;
  if (myNick) els.guestNick.value = myNick;

  function escapeHtml(s) {
    return String(s || '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function showGateError(msg) {
    els.gateAlert.textContent = msg;
    els.gateAlert.className = 'alert alert-error';
  }

  function showToast(msg, type = 'ok') {
    els.remToast.textContent = msg;
    els.remToast.className = `alert alert-${type}`;
    clearTimeout(els.remToast._t);
    els.remToast._t = setTimeout(() => els.remToast.classList.add('hidden'), 3000);
  }

  function send(payload) {
    return channel?.sendAction(payload);
  }

  function openRemoteSession(pin, nickname, initialState = null) {
    activePin = pin;
    myNick = nickname || 'นักร้อง';
    sessionStorage.setItem(`kp_pin_${roomId}`, pin);
    sessionStorage.setItem('kp_nick', myNick);
    els.gate.classList.add('hidden');
    els.app.classList.remove('hidden');
    els.nickBadge.textContent = `🎤 ${myNick}`;

    if (initialState?.room) {
      renderRoom(initialState.room, initialState.tvOnline, initialState.connectedRemotes);
    }

    if (channel) channel.stop();
    channel = new RoomChannel({
      roomId,
      role: 'remote',
      pin,
      nickname: myNick,
      onMessage: (msg) => {
        if (msg.type === 'auth_failed') {
          sessionStorage.removeItem(`kp_pin_${roomId}`);
          channel?.stop();
          els.gate.classList.remove('hidden');
          els.app.classList.add('hidden');
          showGateError(msg.message || 'รหัสเข้าห้องไม่ถูกต้อง');
          return;
        }
        if (msg.type === 'room_state') {
          renderRoom(msg.room, msg.tvOnline, msg.connectedRemotes);
        } else if (msg.type === 'toast') {
          showToast(msg.text, 'ok');
        } else if (msg.type === 'error') {
          showToast(msg.message || 'เกิดข้อผิดพลาด', 'error');
        }
      },
    });
    channel.start();
    runSearch('');
  }

  async function verifyAndEnter(pin, nick) {
    const res = await apiFetch(`/api/rooms/${encodeURIComponent(roomId)}/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ passcode: pin, nickname: nick }),
    });
    const data = await res.json();
    if (!data.ok) {
      showGateError(data.error || 'รหัสเข้าห้องไม่ถูกต้อง');
      return false;
    }
    openRemoteSession(pin, data.nickname || nick || 'นักร้อง', data.state);
    return true;
  }

  async function fetchRoomInfo() {
    try {
      const res = await apiFetch(`/api/rooms/${encodeURIComponent(roomId)}/info`);
      const data = await res.json();
      if (!data.ok) {
        showGateError(data.error || 'ไม่พบห้องนี้');
        return;
      }
      document.title = `ห้อง ${data.room.id} · K-Bus Karaoke`;
      els.gateTitle.textContent = `ห้อง ${data.room.id}`;
      if (data.room.passcodeHint) {
        els.gateSub.innerHTML = `${escapeHtml(data.room.name)} · รหัสห้องทดลอง: <strong style="color:var(--sun)">${data.room.passcodeHint}</strong>`;
        if (!els.doorPin.value) els.doorPin.value = data.room.passcodeHint;
      } else {
        els.gateSub.textContent = data.room.name;
      }
      const params = new URLSearchParams(location.search);
      const urlPin = params.get('pin');
      if (urlPin && /^\d{4}$/.test(urlPin)) {
        await verifyAndEnter(urlPin, myNick || 'นักร้องทดลอง');
      } else if (activePin) {
        await verifyAndEnter(activePin, myNick);
      }
    } catch {
      showGateError('ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ได้');
    }
  }

  els.gateForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    els.gateAlert.className = 'alert hidden';
    const pin = els.doorPin.value.trim();
    const nick = els.guestNick.value.trim();
    if (!/^\d{4}$/.test(pin)) {
      showGateError('กรุณากรอกรหัสเข้าห้อง 4 หลัก');
      return;
    }
    const submitBtn = document.getElementById('enterRoomBtn');
    submitBtn.disabled = true;
    submitBtn.textContent = 'กำลังเข้าห้อง...';
    try {
      await verifyAndEnter(pin, nick);
    } catch {
      showGateError('ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ได้ กรุณาลองใหม่');
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = 'เข้าห้องนี้';
    }
  });

  // ---- Room State Renderer ----
  function renderRoom(room, tvOnline, connectedRemotes) {
    roomState = room;
    els.roomTitle.textContent = `ห้อง ${room.id} · ${room.name}`;
    els.statusLine.textContent = `${tvOnline ? '🟢 จอ TV ออนไลน์' : '🟡 รอเปิดจอ TV'} · ${connectedRemotes} เครื่องในห้อง`;
    els.localCount.textContent = String((room.localLibrary || []).length);

    const noTvBanner = document.getElementById('remNoTvBanner');
    if (noTvBanner) {
      noTvBanner.classList.toggle('hidden', Boolean(tvOnline));
      const tvLink = document.getElementById('remOpenTvBtn');
      const spLink = document.getElementById('remOpenSplitBtn');
      if (tvLink) tvLink.href = `/tv/${encodeURIComponent(room.id)}`;
      if (spLink) spLink.href = `/split/${encodeURIComponent(room.id)}`;
    }

    const cur = room.playback.currentSong;
    if (cur) {
      els.nowTitle.textContent = cur.title;
      els.nowMeta.textContent = `${cur.artist || 'YouTube'} · ขอโดย ${cur.requestedBy}`;
    } else {
      els.nowTitle.textContent = 'ยังไม่มีเพลงกำลังเล่น';
      els.nowMeta.textContent = 'ค้นหาและกดเพิ่มเพลงได้เลย!';
    }

    const qLen = room.queue.length;
    els.queueCountTitle.textContent = String(qLen);
    els.navQueueBadge.textContent = String(qLen);
    els.navQueueBadge.classList.toggle('hidden', qLen === 0);
    renderQueue(room.queue);
    renderHistory(room.history || []);

    els.controlLocked.classList.toggle('hidden', room.settings.allowGuestControls);
    els.ctrlPlayPause.innerHTML = room.playback.state === 'playing'
      ? `<span class="big-ico">⏸</span><span>หยุดชั่วคราว</span>`
      : `<span class="big-ico">▶</span><span>เล่นต่อ</span>`;
    els.ctrlMute.innerHTML = room.playback.muted
      ? `<span class="big-ico">🔇</span><span>ปิดเสียงอยู่</span>`
      : `<span class="big-ico">🔊</span><span>เปิดเสียงอยู่</span>`;
    els.ctrlVocal.style.borderColor = room.playback.vocalCut ? 'var(--pink)' : '';
    els.volSlider.value = String(room.playback.volume ?? 85);
    els.volVal.textContent = `${room.playback.volume ?? 85}%`;

    if (showingLocal) renderLocalSongs();
  }

  function renderQueue(queue) {
    if (!queue.length) {
      els.queueList.innerHTML = `<div class="panel-card" style="text-align:center;padding:28px 16px">
        <div style="font-size:32px;margin-bottom:6px">🎤</div>
        <div class="muted">ยังไม่มีเพลงรอคิว ไปที่แท็บ "ค้นหา" เพื่อเพิ่มเพลงได้เลย!</div>
      </div>`;
      return;
    }
    els.queueList.innerHTML = queue.map((q, idx) => `
      <div class="song-item">
        <span class="q-num">${idx + 1}</span>
        ${q.source === 'local'
          ? `<div class="song-thumb-local">♫</div>`
          : `<img class="song-thumb" src="${escapeHtml(q.videoId ? '/api/thumb/' + q.videoId : q.thumbnail)}" alt="">`}
        <div class="song-info">
          <div class="song-title">${escapeHtml(q.title)}</div>
          <div class="song-sub">ขอโดย ${escapeHtml(q.requestedBy)} ${q.duration ? `· ${escapeHtml(q.duration)}` : ''}</div>
        </div>
        <div class="song-btns">
          ${idx > 0 ? `<button type="button" class="btn btn-ghost btn-xs" data-qact="top" data-qid="${q.queueId}" title="เลื่อนขึ้นคิวแรก">⬆</button>` : ''}
          <button type="button" class="btn btn-danger btn-xs" data-qact="remove" data-qid="${q.queueId}" title="ลบเพลงนี้">✕</button>
        </div>
      </div>
    `).join('');
  }

  function renderHistory(history) {
    if (!history.length) {
      els.historySection.classList.add('hidden');
      return;
    }
    els.historySection.classList.remove('hidden');
    els.historyList.innerHTML = history.slice(0, 8).map((h, idx) => `
      <div class="song-item">
        ${h.source === 'local'
          ? `<div class="song-thumb-local">♫</div>`
          : `<img class="song-thumb" src="${escapeHtml(h.videoId ? '/api/thumb/' + h.videoId : h.thumbnail)}" alt="">`}
        <div class="song-info">
          <div class="song-title">${escapeHtml(h.title)}</div>
          <div class="song-sub">เคยร้องโดย ${escapeHtml(h.requestedBy)}</div>
        </div>
        <button type="button" class="btn btn-secondary btn-xs" data-hidx="${idx}">+ ร้องซ้ำ</button>
      </div>
    `).join('');
  }

  // ---- Search ----
  async function runSearch(query) {
    showingLocal = false;
    els.searchNotice.classList.add('hidden');
    els.searchList.innerHTML = `<div class="muted" style="text-align:center;padding:24px">กำลังค้นหาเพลง...</div>`;
    try {
      const k = els.karaokeToggle.checked ? '1' : '0';
      const res = await apiFetch(`/api/search?q=${encodeURIComponent(query)}&karaoke=${k}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      lastSearchItems = data.items || [];
      els.searchMode.textContent = data.mode === 'yt-search' ? 'YouTube Live' : data.mode === 'direct' ? 'ลิงก์ตรง' : 'เพลงไทยแนะนำ';
      if (data.notice) {
        els.searchNotice.textContent = data.notice;
        els.searchNotice.classList.remove('hidden');
      }
      renderSearchResults(lastSearchItems);
    } catch {
      lastSearchItems = FALLBACK_SONGS;
      els.searchMode.textContent = 'เพลงไทยแนะนำ';
      els.searchNotice.textContent = 'แสดงเพลงคาราโอเกะไทยแนะนำ (สามารถวางลิงก์ YouTube เพื่อเพิ่มเพลงได้ทันที)';
      els.searchNotice.classList.remove('hidden');
      renderSearchResults(lastSearchItems);
    }
  }

  function renderLocalSongs() {
    showingLocal = true;
    const list = roomState?.localLibrary || [];
    lastSearchItems = list;
    els.searchMode.textContent = 'คลังเพลงในเครื่อง TV';
    els.searchNotice.classList.add('hidden');
    if (!list.length) {
      els.searchList.innerHTML = `<div class="panel-card" style="text-align:center;padding:24px">
        <div class="muted">ยังไม่มีเพลงในคลังเครื่อง TV (ผู้ดูแลจอสามารถเพิ่มไฟล์ MP3/MP4 ได้จากแผง "ในเครื่อง" บนจอ TV)</div>
      </div>`;
      return;
    }
    renderSearchResults(list);
  }

  function renderSearchResults(items) {
    if (!items.length) {
      els.searchList.innerHTML = `<div class="muted" style="text-align:center;padding:24px">ไม่พบเพลงที่ค้นหา ลองคำอื่นหรือวางลิงก์ YouTube ได้เลย</div>`;
      return;
    }
    els.searchList.innerHTML = items.map((s, idx) => `
      <div class="song-item">
        ${s.source === 'local'
          ? `<div class="song-thumb-local">♫</div>`
          : `<img class="song-thumb" src="${escapeHtml(s.thumbnail)}" alt="" loading="lazy">`}
        <div class="song-info">
          <div class="song-title">${escapeHtml(s.title)}</div>
          <div class="song-sub">${escapeHtml(s.artist || 'YouTube')} ${s.duration ? `· ${escapeHtml(s.duration)}` : ''}</div>
        </div>
        <div class="song-btns">
          <button type="button" class="btn btn-primary btn-xs" data-add="${idx}" data-next="0">+ คิว</button>
          <button type="button" class="btn btn-pink btn-xs" data-add="${idx}" data-next="1" title="แทรกเป็นเพลงถัดไป">⚡</button>
        </div>
      </div>
    `).join('');
  }

  els.searchForm.addEventListener('submit', (e) => {
    e.preventDefault();
    runSearch(els.searchInput.value.trim());
  });

  document.getElementById('genreChips').addEventListener('click', (e) => {
    const chip = e.target.closest('.chip');
    if (!chip) return;
    document.querySelectorAll('#genreChips .chip').forEach((c) => c.classList.toggle('active', c === chip));
    if (chip.dataset.local === '1') {
      renderLocalSongs();
    } else {
      els.searchInput.value = chip.dataset.q || '';
      runSearch(chip.dataset.q || '');
    }
  });

  els.searchList.addEventListener('click', async (e) => {
    const btn = e.target.closest('button[data-add]');
    if (!btn) return;
    const song = lastSearchItems[Number(btn.dataset.add)];
    if (!song) return;
    const playNext = btn.dataset.next === '1';
    const oldText = btn.textContent;
    btn.textContent = '...';
    btn.disabled = true;
    try {
      const res = await send({ type: 'queue_add', song, playNext, requestedBy: myNick });
      if (res?.ok) {
        btn.textContent = '✓';
        showToast(`${playNext ? 'แทรกคิว' : 'เพิ่มเพลง'} "${song.title}" แล้ว!`);
      } else {
        btn.textContent = oldText;
      }
    } finally {
      setTimeout(() => {
        btn.textContent = oldText;
        btn.disabled = false;
      }, 1200);
    }
  });

  els.queueList.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-qact]');
    if (!btn) return;
    const { qact, qid } = btn.dataset;
    if (qact === 'top') send({ type: 'queue_move', queueId: qid, direction: 'top' });
    else if (qact === 'remove') send({ type: 'queue_remove', queueId: qid });
  });

  els.historyList.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-hidx]');
    if (!btn) return;
    const song = (roomState?.history || [])[Number(btn.dataset.hidx)];
    if (song) send({ type: 'queue_add', song, requestedBy: myNick });
  });

  document.getElementById('remQuickNextBtn').addEventListener('click', () => {
    send({ type: 'control', action: 'next' });
  });

  document.getElementById('rtabControl').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-ctrl]');
    if (!btn) return;
    send({ type: 'control', action: btn.dataset.ctrl });
  });

  let volTimer = null;
  els.volSlider.addEventListener('input', (e) => {
    const v = Number(e.target.value);
    els.volVal.textContent = `${v}%`;
    clearTimeout(volTimer);
    volTimer = setTimeout(() => send({ type: 'control', action: 'volume', value: v }), 120);
  });

  document.getElementById('remShareBtn').addEventListener('click', async () => {
    const url = location.origin + `/r/${roomId}`;
    try {
      await navigator.clipboard.writeText(url);
      showToast(`คัดลอกลิงก์ห้อง ${roomId} แล้ว`);
    } catch {
      prompt('ลิงก์ห้องรีโมต:', url);
    }
  });

  document.getElementById('rtabParty').addEventListener('click', async (e) => {
    const sfxBtn = e.target.closest('[data-sfx]');
    if (sfxBtn) {
      window.KaraokeAudio?.playSfx?.(sfxBtn.dataset.sfx);
      await send({ type: 'sfx', sound: sfxBtn.dataset.sfx });
      showToast('ส่งเสียงเอฟเฟกต์แล้ว 🔊');
      return;
    }
    const emBtn = e.target.closest('[data-em]');
    if (emBtn) {
      await send({ type: 'reaction', emoji: emBtn.dataset.em, text: '' });
      showToast(`ส่ง ${emBtn.dataset.em} ขึ้นจอ TV แล้ว`);
    }
  });

  els.cheerForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const text = els.cheerInput.value.trim();
    if (!text) return;
    els.cheerInput.value = '';
    await send({ type: 'reaction', emoji: '🎉', text });
    showToast('ส่งข้อความเชียร์ขึ้นจอ TV แล้ว!');
  });

  const navBtns = document.querySelectorAll('.remote-nav-btn');
  const rtabs = {
    search: document.getElementById('rtabSearch'),
    queue: document.getElementById('rtabQueue'),
    control: document.getElementById('rtabControl'),
    party: document.getElementById('rtabParty'),
  };
  navBtns.forEach((b) => {
    b.addEventListener('click', () => {
      navBtns.forEach((x) => x.classList.toggle('active', x === b));
      Object.entries(rtabs).forEach(([k, el]) => el.classList.toggle('hidden', k !== b.dataset.rtab));
    });
  });

  fetchRoomInfo();
})();
