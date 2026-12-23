(() => {
  const { escapeHtml, peerIdForRoom, PEER_CONFIG, searchSongs } = window.KBusCore;
  const params = new URLSearchParams(location.search);
  const roomId = (params.get('room') || '1600').replace(/[^0-9a-zA-Z]/g, '') || '1600';
  const urlPin = params.get('pin') || '';

  const els = {
    gate: document.getElementById('remoteGate'),
    gateBus: document.getElementById('gateBusBanner'),
    gateTitle: document.getElementById('gateTitle'),
    gateSub: document.getElementById('gateSub'),
    gateAlert: document.getElementById('gateAlert'),
    gateForm: document.getElementById('gateForm'),
    doorPin: document.getElementById('doorPin'),
    guestNick: document.getElementById('guestNick'),
    enterBtn: document.getElementById('enterRoomBtn'),
    openTvFromGate: document.getElementById('openTvFromGate'),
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

  window.renderBusScene(els.gateBus, { mode: 'day', label: `ห้อง ${roomId}`, compact: true });
  els.gateTitle.textContent = `ห้อง ${roomId}`;
  els.openTvFromGate.href = `./tv.html?room=${encodeURIComponent(roomId)}&pin=${encodeURIComponent(urlPin || '1234')}`;
  if (roomId === '1600' && !urlPin) {
    els.gateSub.innerHTML = `ห้องทดลอง 1600 · รหัสเริ่มต้น: <strong style="color:var(--sun)">1234</strong> (ต้องเปิดหน้าจอ TV ห้อง 1600 ไว้ด้วย)`;
    els.doorPin.value = '1234';
  }

  let myNick = localStorage.getItem('kbus_nick') || '';
  if (myNick) els.guestNick.value = myNick;

  const clientId = 'rc_' + Math.random().toString(36).slice(2, 10);
  const bc = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel(`kbus_room_${roomId}`) : null;
  let peer = null;
  let peerConn = null;
  let transportMode = ''; // 'local' | 'p2p'
  let roomState = null;
  let lastSearchItems = [];
  let showingLocal = false;
  let authTimeout = null;
  let unlocked = false;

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

  function sendToTv(msg) {
    if (transportMode === 'local' && bc) {
      bc.postMessage({ from: 'remote', clientId, nickname: myNick, msg });
    } else if (peerConn && peerConn.open) {
      peerConn.send(msg);
    } else if (bc) {
      bc.postMessage({ from: 'remote', clientId, nickname: myNick, msg });
    }
  }

  function handleTvMessage(msg, via) {
    if (!msg || typeof msg !== 'object') return;
    if (msg.type === 'auth_ok') {
      clearTimeout(authTimeout);
      if (unlocked) return;
      unlocked = true;
      transportMode = via;
      myNick = msg.nickname || myNick || 'นักร้อง';
      localStorage.setItem('kbus_nick', myNick);
      els.gate.classList.add('hidden');
      els.app.classList.remove('hidden');
      els.nickBadge.textContent = `🎤 ${myNick}`;
      renderRoom(msg.room);
      runSearch('');
      return;
    }
    if (msg.type === 'auth_failed') {
      clearTimeout(authTimeout);
      els.enterBtn.disabled = false;
      els.enterBtn.textContent = 'เข้าห้องนี้';
      showGateError(msg.message || 'รหัสเข้าห้องไม่ถูกต้อง');
      return;
    }
    if (msg.type === 'room_state') {
      renderRoom(msg.room);
    } else if (msg.type === 'toast') {
      showToast(msg.text, 'ok');
    } else if (msg.type === 'error') {
      showToast(msg.message || 'เกิดข้อผิดพลาด', 'error');
    }
  }

  if (bc) {
    bc.onmessage = (ev) => {
      const p = ev.data;
      if (!p || p.from !== 'tv') return;
      if (p.targetClientId && p.targetClientId !== clientId) return;
      handleTvMessage(p.msg, 'local');
    };
  }

  function connectToTv(pin, nick) {
    unlocked = false;
    myNick = nick || 'นักร้อง';
    els.enterBtn.disabled = true;
    els.enterBtn.textContent = 'กำลังเชื่อมต่อจอ TV...';
    els.gateAlert.className = 'alert hidden';

    // 1) Try instant same-device BroadcastChannel
    if (bc) {
      bc.postMessage({ from: 'remote', clientId, nickname: myNick, msg: { type: 'auth', passcode: pin, nickname: myNick } });
    }

    // 2) Simultaneously try PeerJS WebRTC cross-device connection
    if (typeof window.Peer === 'function') {
      try { if (peer) peer.destroy(); } catch {}
      peer = new window.Peer(PEER_CONFIG);
      peer.on('open', () => {
        if (unlocked) return;
        const conn = peer.connect(peerIdForRoom(roomId), { reliable: true });
        peerConn = conn;
        conn.on('open', () => {
          conn.send({ type: 'auth', passcode: pin, nickname: myNick });
        });
        conn.on('data', (data) => handleTvMessage(data, 'p2p'));
        conn.on('close', () => {
          if (transportMode === 'p2p') {
            els.statusLine.textContent = '🔴 จอ TV ปิดการเชื่อมต่อแล้ว';
          }
        });
      });
      peer.on('error', () => {});
    }

    clearTimeout(authTimeout);
    authTimeout = setTimeout(() => {
      if (!unlocked) {
        els.enterBtn.disabled = false;
        els.enterBtn.textContent = 'เข้าห้องนี้';
        showGateError(`ยังหาจอ TV ห้อง ${roomId} ไม่เจอ — กรุณาเปิดหน้าจอ TV ห้อง ${roomId} ค้างไว้ก่อน แล้วกดเข้าห้องอีกครั้งครับ`);
      }
    }, 6500);
  }

  els.gateForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const pin = els.doorPin.value.trim();
    const nick = els.guestNick.value.trim();
    if (!/^\d{4}$/.test(pin)) return showGateError('กรุณากรอกรหัสเข้าห้อง 4 หลัก');
    connectToTv(pin, nick);
  });

  // ---- Room UI Renderer ----
  function renderRoom(room) {
    if (!room) return;
    roomState = room;
    els.roomTitle.textContent = `ห้อง ${room.id} · ${room.name}`;
    els.statusLine.textContent = `🟢 เชื่อมต่อจอ TV แล้ว (${transportMode === 'local' ? 'จอเดียวกัน' : 'ข้ามเครื่อง P2P'}) · ${room.connectedRemotes || 1} เครื่อง`;
    els.localCount.textContent = String((room.localLibrary || []).length);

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

    if (!qLen) {
      els.queueList.innerHTML = `<div class="panel-card" style="text-align:center;padding:28px 16px"><div style="font-size:32px;margin-bottom:6px">🎤</div><div class="muted">ยังไม่มีเพลงรอคิว ไปที่แท็บ "ค้นหา" เพื่อเพิ่มเพลงได้เลย!</div></div>`;
    } else {
      els.queueList.innerHTML = room.queue.map((q, idx) => `
        <div class="song-item">
          <span class="q-num">${idx + 1}</span>
          ${q.source === 'local' ? `<div class="song-thumb-local">♫</div>` : `<img class="song-thumb" src="${escapeHtml(q.thumbnail)}" alt="">`}
          <div class="song-info"><div class="song-title">${escapeHtml(q.title)}</div><div class="song-sub">ขอโดย ${escapeHtml(q.requestedBy)} ${q.duration ? `· ${escapeHtml(q.duration)}` : ''}</div></div>
          <div class="song-btns">
            ${idx > 0 ? `<button type="button" class="btn btn-ghost btn-xs" data-qact="top" data-qid="${q.queueId}">⬆</button>` : ''}
            <button type="button" class="btn btn-danger btn-xs" data-qact="remove" data-qid="${q.queueId}">✕</button>
          </div>
        </div>
      `).join('');
    }

    const hist = room.history || [];
    els.historySection.classList.toggle('hidden', !hist.length);
    if (hist.length) {
      els.historyList.innerHTML = hist.slice(0, 8).map((h, idx) => `
        <div class="song-item">
          ${h.source === 'local' ? `<div class="song-thumb-local">♫</div>` : `<img class="song-thumb" src="${escapeHtml(h.thumbnail)}" alt="">`}
          <div class="song-info"><div class="song-title">${escapeHtml(h.title)}</div><div class="song-sub">เคยร้องโดย ${escapeHtml(h.requestedBy)}</div></div>
          <button type="button" class="btn btn-secondary btn-xs" data-hidx="${idx}">+ ร้องซ้ำ</button>
        </div>
      `).join('');
    }

    els.controlLocked.classList.toggle('hidden', room.settings.allowGuestControls);
    els.ctrlPlayPause.innerHTML = room.playback.state === 'playing' ? `<span class="big-ico">⏸</span><span>หยุดชั่วคราว</span>` : `<span class="big-ico">▶</span><span>เล่นต่อ</span>`;
    els.ctrlMute.innerHTML = room.playback.muted ? `<span class="big-ico">🔇</span><span>ปิดเสียงอยู่</span>` : `<span class="big-ico">🔊</span><span>เปิดเสียงอยู่</span>`;
    els.ctrlVocal.style.borderColor = room.playback.vocalCut ? 'var(--pink)' : '';
    els.volSlider.value = String(room.playback.volume ?? 85);
    els.volVal.textContent = `${room.playback.volume ?? 85}%`;
    if (showingLocal) renderLocalSongs();
  }

  // ---- Search ----
  async function runSearch(query, category = '') {
    showingLocal = false;
    els.searchList.innerHTML = `<div class="muted" style="text-align:center;padding:24px">กำลังค้นหาเพลง...</div>`;
    const res = await searchSongs(query, { appendKaraoke: els.karaokeToggle.checked, category });
    lastSearchItems = res.items || [];
    els.searchMode.textContent = res.mode === 'live' ? 'YouTube Live' : res.mode === 'direct' ? 'ลิงก์ตรง' : `คลังเพลงไทย (${lastSearchItems.length})`;

    if (!lastSearchItems.length) {
      els.searchList.innerHTML = `<div class="panel-card" style="text-align:center;padding:20px">
        <div style="font-weight:700;margin-bottom:6px">ไม่พบเพลงในคลังเริ่มต้น</div>
        <p class="muted" style="font-size:13px;margin:0 0 12px">กดปุ่มด้านล่างเพื่อค้นหาบน YouTube แล้วคัดลอกลิงก์เพลงมาวางในช่องค้นหาได้เลยครับ!</p>
        <a href="${escapeHtml(res.youtubeSearchUrl || 'https://www.youtube.com')}" target="_blank" rel="noopener" class="btn btn-primary btn-sm">🔍 ค้นหาบน YouTube ↗</a>
      </div>`;
      return;
    }
    renderSearchResults(lastSearchItems);
  }

  function renderLocalSongs() {
    showingLocal = true;
    const list = roomState?.localLibrary || [];
    lastSearchItems = list;
    els.searchMode.textContent = 'คลังเพลงในเครื่อง TV';
    if (!list.length) {
      els.searchList.innerHTML = `<div class="panel-card" style="text-align:center;padding:24px"><div class="muted">ยังไม่มีไฟล์เพลงในเครื่อง TV</div></div>`;
      return;
    }
    renderSearchResults(list);
  }

  function renderSearchResults(items) {
    els.searchList.innerHTML = items.map((s, idx) => `
      <div class="song-item">
        ${s.source === 'local' ? `<div class="song-thumb-local">♫</div>` : `<img class="song-thumb" src="${escapeHtml(s.thumbnail)}" alt="" loading="lazy">`}
        <div class="song-info">
          <div class="song-title">${escapeHtml(s.title)}</div>
          <div class="song-sub">${escapeHtml(s.artist || 'YouTube')} ${s.duration ? `· ${escapeHtml(s.duration)}` : ''}</div>
        </div>
        <div class="song-btns">
          <button type="button" class="btn btn-primary btn-xs" data-add="${idx}" data-next="0">+ คิว</button>
          <button type="button" class="btn btn-pink btn-xs" data-add="${idx}" data-next="1" title="แทรกคิวถัดไป">⚡</button>
        </div>
      </div>
    `).join('');
  }

  els.searchForm.addEventListener('submit', (e) => { e.preventDefault(); runSearch(els.searchInput.value.trim()); });
  document.getElementById('genreChips').addEventListener('click', (e) => {
    const chip = e.target.closest('.chip');
    if (!chip) return;
    document.querySelectorAll('#genreChips .chip').forEach((c) => c.classList.toggle('active', c === chip));
    if (chip.dataset.local === '1') renderLocalSongs();
    else { els.searchInput.value = ''; runSearch('', chip.dataset.cat || ''); }
  });

  els.searchList.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-add]');
    if (!btn) return;
    const song = lastSearchItems[Number(btn.dataset.add)];
    if (!song) return;
    const playNext = btn.dataset.next === '1';
    sendToTv({ type: 'queue_add', song, playNext, requestedBy: myNick });
    const old = btn.textContent;
    btn.textContent = '✓';
    btn.disabled = true;
    setTimeout(() => { btn.textContent = old; btn.disabled = false; }, 1100);
  });

  els.queueList.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-qact]');
    if (!btn) return;
    if (btn.dataset.qact === 'top') sendToTv({ type: 'queue_move', queueId: btn.dataset.qid, direction: 'top' });
    else if (btn.dataset.qact === 'remove') sendToTv({ type: 'queue_remove', queueId: btn.dataset.qid });
  });

  els.historyList.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-hidx]');
    if (!btn) return;
    const song = (roomState?.history || [])[Number(btn.dataset.hidx)];
    if (song) sendToTv({ type: 'queue_add', song, requestedBy: myNick });
  });

  document.getElementById('remQuickNextBtn').addEventListener('click', () => sendToTv({ type: 'control', action: 'next' }));
  document.getElementById('rtabControl').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-ctrl]');
    if (btn) sendToTv({ type: 'control', action: btn.dataset.ctrl });
  });
  els.volSlider.addEventListener('input', (e) => {
    const v = Number(e.target.value);
    els.volVal.textContent = `${v}%`;
    sendToTv({ type: 'control', action: 'volume', value: v });
  });
  document.getElementById('remShareBtn').addEventListener('click', async () => {
    const u = location.origin + location.pathname + `?room=${roomId}`;
    try { await navigator.clipboard.writeText(u); showToast('คัดลอกลิงก์ห้องแล้ว!'); }
    catch { prompt('ลิงก์ห้อง:', u); }
  });

  document.getElementById('rtabParty').addEventListener('click', (e) => {
    const sfxBtn = e.target.closest('[data-sfx]');
    if (sfxBtn) {
      window.KaraokeAudio?.playSfx?.(sfxBtn.dataset.sfx);
      sendToTv({ type: 'sfx', sound: sfxBtn.dataset.sfx });
      showToast('ส่งเสียงเอฟเฟกต์ขึ้นจอ TV แล้ว 🔊');
      return;
    }
    const emBtn = e.target.closest('[data-em]');
    if (emBtn) {
      sendToTv({ type: 'reaction', emoji: emBtn.dataset.em, text: '' });
      showToast(`ส่ง ${emBtn.dataset.em} ขึ้นจอ TV แล้ว`);
    }
  });
  els.cheerForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const text = els.cheerInput.value.trim();
    if (!text) return;
    els.cheerInput.value = '';
    sendToTv({ type: 'reaction', emoji: '🎉', text });
    showToast('ส่งข้อความเชียร์ขึ้นจอ TV แล้ว!');
  });

  const navBtns = document.querySelectorAll('.remote-nav-btn');
  const rtabs = {
    search: document.getElementById('rtabSearch'),
    queue: document.getElementById('rtabQueue'),
    control: document.getElementById('rtabControl'),
    party: document.getElementById('rtabParty'),
  };
  navBtns.forEach((b) => b.addEventListener('click', () => {
    navBtns.forEach((x) => x.classList.toggle('active', x === b));
    Object.entries(rtabs).forEach(([k, el]) => el.classList.toggle('hidden', k !== b.dataset.rtab));
  }));

  // Auto-connect if PIN passed via query string (e.g. from landing page or split view)
  if (/^\d{4}$/.test(urlPin)) {
    els.doorPin.value = urlPin;
    setTimeout(() => connectToTv(urlPin, myNick || 'นักร้องทดลอง'), 350);
  }
})();
