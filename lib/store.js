const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { hashPassword, verifyPassword, createToken } = require('./auth');

const DATA_DIR = process.env.DATA_DIR
  ? path.resolve(process.env.DATA_DIR)
  : path.join(__dirname, '..', 'data');
const DATA_FILE = path.join(DATA_DIR, 'store.json');

class KaraokeStore {
  constructor() {
    this.users = new Map();      // id -> { id, username, email, orgName, passwordHash, createdAt }
    this.sessions = new Map();   // token -> { userId, createdAt }
    this.rooms = new Map();      // roomId -> room object
    this._saveTimer = null;
    this._load();
    this._ensureDefaultDemoRoom();
  }

  _load() {
    try {
      if (!fs.existsSync(DATA_FILE)) return;
      const raw = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
      for (const u of raw.users || []) this.users.set(u.id, u);
      for (const s of raw.sessions || []) this.sessions.set(s.token, s);
      for (const r of raw.rooms || []) {
        // Restore room with clean runtime state
        r.guests = r.guests || [];
        r.queue = r.queue || [];
        r.history = r.history || [];
        r.localLibrary = r.localLibrary || [];
        r.playback = {
          state: 'idle',
          currentSong: r.playback?.currentSong || null,
          currentTime: 0,
          duration: r.playback?.duration || 0,
          volume: typeof r.playback?.volume === 'number' ? r.playback.volume : 85,
          muted: Boolean(r.playback?.muted),
          vocalCut: Boolean(r.playback?.vocalCut),
          showQr: r.playback?.showQr !== false,
          sceneMode: r.playback?.sceneMode || 'day',
        };
        r.settings = {
          allowGuestControls: r.settings?.allowGuestControls !== false,
          allowGuestReorder: r.settings?.allowGuestReorder !== false,
          allowGuestSkip: r.settings?.allowGuestSkip !== false,
          autoKaraokeKeyword: r.settings?.autoKaraokeKeyword !== false,
          maxQueuePerGuest: r.settings?.maxQueuePerGuest || 10,
        };
        this.rooms.set(r.id, r);
      }
    } catch (err) {
      console.error('[store] Failed to load store.json:', err.message);
    }
  }

  _scheduleSave() {
    if (this._saveTimer) clearTimeout(this._saveTimer);
    this._saveTimer = setTimeout(() => this._saveNow(), 250);
  }

  _saveNow() {
    try {
      if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
      const payload = {
        users: Array.from(this.users.values()),
        sessions: Array.from(this.sessions.values()),
        rooms: Array.from(this.rooms.values()).map((r) => ({
          ...r,
          // Keep guests trimmed to recent 24h
          guests: (r.guests || []).filter((g) => Date.now() - g.joinedAt < 24 * 60 * 60 * 1000),
        })),
      };
      fs.writeFileSync(DATA_FILE, JSON.stringify(payload, null, 2), 'utf8');
    } catch (err) {
      console.error('[store] Failed to save store.json:', err.message);
    }
  }

  _ensureDefaultDemoRoom() {
    if (!this.rooms.has('1600')) {
      this.createRoom({
        roomId: '1600',
        name: 'ห้องคาราโอเกะ 1600 (ทดลองใช้งาน)',
        passcode: '1234',
        ownerId: null,
        ownerDeviceId: null,
        isDemo: true,
      });
    }
  }

  // ---- Users & Sessions ----
  registerUser({ orgName, username, password }) {
    const cleanUser = String(username || '').trim().toLowerCase();
    const cleanOrg = String(orgName || '').trim() || 'ห้องคาราโอเกะของฉัน';
    if (!cleanUser || cleanUser.length < 3) {
      throw new Error('กรุณากรอกชื่อผู้ใช้หรืออีเมลอย่างน้อย 3 ตัวอักษร');
    }
    if (!password || String(password).length < 6) {
      throw new Error('กรุณากรอกรหัสผ่านอย่างน้อย 6 ตัวอักษร');
    }
    for (const u of this.users.values()) {
      if (u.username === cleanUser) {
        throw new Error('ชื่อผู้ใช้หรืออีเมลนี้มีอยู่ในระบบแล้ว');
      }
    }
    const id = 'u_' + crypto.randomBytes(6).toString('hex');
    const user = {
      id,
      username: cleanUser,
      orgName: cleanOrg,
      passwordHash: hashPassword(password),
      createdAt: Date.now(),
    };
    this.users.set(id, user);
    const token = createToken();
    this.sessions.set(token, { token, userId: id, createdAt: Date.now() });
    this._scheduleSave();
    return { user: this.publicUser(user), token };
  }

  loginUser({ username, password }) {
    const cleanUser = String(username || '').trim().toLowerCase();
    let found = null;
    for (const u of this.users.values()) {
      if (u.username === cleanUser) {
        found = u;
        break;
      }
    }
    if (!found || !verifyPassword(password, found.passwordHash)) {
      throw new Error('ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง');
    }
    const token = createToken();
    this.sessions.set(token, { token, userId: found.id, createdAt: Date.now() });
    this._scheduleSave();
    return { user: this.publicUser(found), token };
  }

  getUserByToken(token) {
    if (!token) return null;
    const sess = this.sessions.get(token);
    if (!sess) return null;
    const user = this.users.get(sess.userId);
    return user ? this.publicUser(user) : null;
  }

  logout(token) {
    if (token && this.sessions.delete(token)) {
      this._scheduleSave();
    }
  }

  publicUser(u) {
    return {
      id: u.id,
      username: u.username,
      orgName: u.orgName,
      createdAt: u.createdAt,
    };
  }

  // ---- Rooms ----
  generateRoomId() {
    for (let i = 0; i < 50; i++) {
      const code = String(Math.floor(1000 + Math.random() * 9000));
      if (!this.rooms.has(code)) return code;
    }
    return String(Math.floor(10000 + Math.random() * 90000));
  }

  generatePasscode() {
    return String(Math.floor(1000 + Math.random() * 9000));
  }

  createRoom({ roomId, name, passcode, ownerId = null, ownerDeviceId = null, isDemo = false }) {
    const id = roomId && /^\d{4,6}$/.test(String(roomId)) && !this.rooms.has(String(roomId))
      ? String(roomId)
      : this.generateRoomId();
    const cleanPass = passcode && /^\d{4}$/.test(String(passcode))
      ? String(passcode)
      : this.generatePasscode();
    const room = {
      id,
      name: String(name || `ห้องคาราโอเกะ ${id}`).trim().slice(0, 60),
      passcode: cleanPass,
      ownerId,
      ownerDeviceId,
      activeTvDeviceId: ownerDeviceId,
      isDemo: Boolean(isDemo),
      createdAt: Date.now(),
      updatedAt: Date.now(),
      queue: [],
      history: [],
      localLibrary: [], // { id, title, artist, duration, lyrics, source: 'local' }
      guests: [],
      playback: {
        state: 'idle', // idle | playing | paused
        currentSong: null,
        currentTime: 0,
        duration: 0,
        volume: 85,
        muted: false,
        vocalCut: false,
        showQr: true,
        sceneMode: 'day',
      },
      settings: {
        allowGuestControls: true,
        allowGuestReorder: true,
        allowGuestSkip: true,
        autoKaraokeKeyword: true,
        maxQueuePerGuest: 10,
      },
    };
    this.rooms.set(id, room);
    this._scheduleSave();
    return room;
  }

  getRoom(roomId) {
    return this.rooms.get(String(roomId || '').trim()) || null;
  }

  listRoomsForOwner({ userId, deviceId }) {
    const out = [];
    for (const r of this.rooms.values()) {
      const matchUser = userId && r.ownerId === userId;
      const matchDevice = deviceId && (r.ownerDeviceId === deviceId || r.activeTvDeviceId === deviceId);
      if (matchUser || matchDevice || r.isDemo) {
        out.push(this.serializeRoomSummary(r, deviceId));
      }
    }
    return out.sort((a, b) => (b.isDemo ? -1 : 0) - (a.isDemo ? -1 : 0) || b.updatedAt - a.updatedAt);
  }

  deleteRoom(roomId, { userId, deviceId }) {
    const r = this.getRoom(roomId);
    if (!r) return false;
    if (r.isDemo) throw new Error('ไม่สามารถลบห้องทดลองเริ่มต้นได้');
    const isOwner = (userId && r.ownerId === userId) || (deviceId && r.ownerDeviceId === deviceId);
    if (!isOwner) throw new Error('ไม่มีสิทธิ์ลบห้องนี้');
    this.rooms.delete(r.id);
    this._scheduleSave();
    return true;
  }

  transferTvDevice(roomId, deviceId, { userId } = {}) {
    const r = this.getRoom(roomId);
    if (!r) throw new Error('ไม่พบห้องนี้');
    // Allow owner, demo room, or unclaimed room to transfer TV screen
    const canClaim = r.isDemo || !r.ownerId || (userId && r.ownerId === userId) || !r.activeTvDeviceId || r.ownerDeviceId === deviceId;
    if (!canClaim) {
      throw new Error('เฉพาะเจ้าของห้องเท่านั้นที่ย้ายจอมาเครื่องนี้ได้');
    }
    r.activeTvDeviceId = deviceId;
    if (!r.ownerDeviceId && !r.isDemo) r.ownerDeviceId = deviceId;
    r.updatedAt = Date.now();
    this._scheduleSave();
    return r;
  }

  updateRoomSettings(roomId, updates) {
    const r = this.getRoom(roomId);
    if (!r) throw new Error('ไม่พบห้องนี้');
    if (updates.name !== undefined) {
      r.name = String(updates.name).trim().slice(0, 60) || r.name;
    }
    if (updates.passcode !== undefined && /^\d{4}$/.test(String(updates.passcode))) {
      r.passcode = String(updates.passcode);
    }
    if (updates.settings && typeof updates.settings === 'object') {
      r.settings = { ...r.settings, ...updates.settings };
    }
    r.updatedAt = Date.now();
    this._scheduleSave();
    return r;
  }

  // ---- Guests ----
  verifyGuestPasscode(roomId, passcode) {
    const r = this.getRoom(roomId);
    if (!r) return { ok: false, error: 'ไม่พบเลขห้องนี้ กรุณาตรวจสอบเลขห้องบนจอ TV' };
    if (String(passcode || '').trim() !== r.passcode) {
      return { ok: false, error: 'รหัสเข้าห้อง 4 ตัวไม่ถูกต้อง กรุณาถามคนดูแลจอ' };
    }
    return { ok: true, room: r };
  }

  recordGuest(roomId, { deviceId, nickname }) {
    const r = this.getRoom(roomId);
    if (!r) return;
    const cleanNick = String(nickname || '').trim().slice(0, 18) || 'นักร้องปริศนา';
    const existing = r.guests.find((g) => g.deviceId === deviceId);
    if (existing) {
      existing.nickname = cleanNick;
      existing.joinedAt = Date.now();
    } else {
      r.guests.push({ deviceId, nickname: cleanNick, joinedAt: Date.now() });
    }
    r.updatedAt = Date.now();
    this._scheduleSave();
    return cleanNick;
  }

  // ---- Queue & Playback ----
  addSong(roomId, songData, { playNext = false, requestedBy = 'นักร้อง', requesterDeviceId = null } = {}) {
    const r = this.getRoom(roomId);
    if (!r) throw new Error('ไม่พบห้องนี้');

    const item = {
      queueId: 'q_' + crypto.randomBytes(5).toString('hex'),
      source: songData.source === 'local' ? 'local' : 'youtube',
      videoId: songData.videoId || null,
      localId: songData.localId || null,
      title: String(songData.title || 'ไม่ทราบชื่อเพลง').trim().slice(0, 140),
      artist: String(songData.artist || '').trim().slice(0, 80),
      duration: String(songData.duration || ''),
      thumbnail: songData.thumbnail || (songData.videoId ? `/api/thumb/${songData.videoId}` : ''),
      lyrics: songData.lyrics || '',
      requestedBy: String(requestedBy || 'นักร้อง').trim().slice(0, 18),
      requesterDeviceId,
      addedAt: Date.now(),
    };

    // If nothing is playing, start immediately!
    if (!r.playback.currentSong) {
      r.playback.currentSong = item;
      r.playback.state = 'playing';
      r.playback.currentTime = 0;
    } else if (playNext) {
      r.queue.unshift(item);
    } else {
      r.queue.push(item);
    }
    r.updatedAt = Date.now();
    this._scheduleSave();
    return item;
  }

  advanceSong(roomId) {
    const r = this.getRoom(roomId);
    if (!r) return null;
    if (r.playback.currentSong) {
      r.history.unshift({ ...r.playback.currentSong, playedAt: Date.now() });
      if (r.history.length > 30) r.history.length = 30;
    }
    const next = r.queue.shift() || null;
    r.playback.currentSong = next;
    r.playback.currentTime = 0;
    r.playback.state = next ? 'playing' : 'idle';
    r.updatedAt = Date.now();
    this._scheduleSave();
    return next;
  }

  playQueueItemNow(roomId, queueId) {
    const r = this.getRoom(roomId);
    if (!r) return null;
    const idx = r.queue.findIndex((q) => q.queueId === queueId);
    if (idx === -1) return null;
    const [picked] = r.queue.splice(idx, 1);
    if (r.playback.currentSong) {
      r.history.unshift({ ...r.playback.currentSong, playedAt: Date.now() });
      if (r.history.length > 30) r.history.length = 30;
    }
    r.playback.currentSong = picked;
    r.playback.currentTime = 0;
    r.playback.state = 'playing';
    r.updatedAt = Date.now();
    this._scheduleSave();
    return picked;
  }

  moveQueueItem(roomId, queueId, direction) {
    const r = this.getRoom(roomId);
    if (!r) return false;
    const idx = r.queue.findIndex((q) => q.queueId === queueId);
    if (idx === -1) return false;
    if (direction === 'top') {
      if (idx === 0) return false;
      const [item] = r.queue.splice(idx, 1);
      r.queue.unshift(item);
    } else if (direction === 'up' && idx > 0) {
      [r.queue[idx - 1], r.queue[idx]] = [r.queue[idx], r.queue[idx - 1]];
    } else if (direction === 'down' && idx < r.queue.length - 1) {
      [r.queue[idx + 1], r.queue[idx]] = [r.queue[idx], r.queue[idx + 1]];
    } else {
      return false;
    }
    r.updatedAt = Date.now();
    this._scheduleSave();
    return true;
  }

  removeQueueItem(roomId, queueId, { isHost = false, deviceId = null } = {}) {
    const r = this.getRoom(roomId);
    if (!r) return false;
    const idx = r.queue.findIndex((q) => q.queueId === queueId);
    if (idx === -1) return false;
    const item = r.queue[idx];
    const canRemove = isHost || r.settings.allowGuestReorder || (deviceId && item.requesterDeviceId === deviceId);
    if (!canRemove) throw new Error('สามารถลบได้เฉพาะเพลงที่คุณขอเท่านั้น');
    r.queue.splice(idx, 1);
    r.updatedAt = Date.now();
    this._scheduleSave();
    return true;
  }

  clearQueue(roomId) {
    const r = this.getRoom(roomId);
    if (!r) return;
    r.queue = [];
    r.updatedAt = Date.now();
    this._scheduleSave();
  }

  setLocalLibrary(roomId, items) {
    const r = this.getRoom(roomId);
    if (!r) return;
    r.localLibrary = (Array.isArray(items) ? items : []).slice(0, 500).map((it) => ({
      localId: String(it.localId || ''),
      title: String(it.title || 'เพลงในเครื่อง').slice(0, 120),
      artist: String(it.artist || 'คลังเพลงในเครื่อง').slice(0, 80),
      duration: String(it.duration || ''),
      lyrics: String(it.lyrics || '').slice(0, 10000),
      mediaType: it.mediaType === 'video' ? 'video' : 'audio',
      source: 'local',
    }));
    r.updatedAt = Date.now();
    this._scheduleSave();
  }

  updatePlayback(roomId, patch) {
    const r = this.getRoom(roomId);
    if (!r) return null;
    if (patch.state && ['idle', 'playing', 'paused'].includes(patch.state)) {
      r.playback.state = patch.state;
    }
    if (typeof patch.currentTime === 'number' && !Number.isNaN(patch.currentTime)) {
      r.playback.currentTime = Math.max(0, patch.currentTime);
    }
    if (typeof patch.duration === 'number' && !Number.isNaN(patch.duration)) {
      r.playback.duration = Math.max(0, patch.duration);
    }
    if (typeof patch.volume === 'number' && !Number.isNaN(patch.volume)) {
      r.playback.volume = Math.max(0, Math.min(100, Math.round(patch.volume)));
    }
    if (typeof patch.muted === 'boolean') {
      r.playback.muted = patch.muted;
    }
    if (typeof patch.vocalCut === 'boolean') {
      r.playback.vocalCut = patch.vocalCut;
    }
    if (typeof patch.showQr === 'boolean') {
      r.playback.showQr = patch.showQr;
    }
    if (patch.sceneMode && ['day', 'night'].includes(patch.sceneMode)) {
      r.playback.sceneMode = patch.sceneMode;
    }
    r.updatedAt = Date.now();
    this._scheduleSave();
    return r.playback;
  }

  serializeRoomSummary(r, deviceId = null) {
    return {
      id: r.id,
      name: r.name,
      passcode: r.passcode,
      isDemo: r.isDemo,
      queueCount: r.queue.length,
      currentSongTitle: r.playback.currentSong?.title || null,
      isActiveOnThisDevice: Boolean(deviceId && r.activeTvDeviceId === deviceId),
      hasActiveTv: Boolean(r.activeTvDeviceId),
      updatedAt: r.updatedAt,
      settings: r.settings,
    };
  }

  serializeRoomState(r, { includePasscode = false } = {}) {
    return {
      id: r.id,
      name: r.name,
      passcode: includePasscode ? r.passcode : undefined,
      isDemo: r.isDemo,
      queue: r.queue,
      history: r.history.slice(0, 12),
      localLibrary: r.localLibrary,
      playback: r.playback,
      settings: r.settings,
      guestCount: r.guests.filter((g) => Date.now() - g.joinedAt < 6 * 60 * 60 * 1000).length,
    };
  }
}

module.exports = { KaraokeStore };
