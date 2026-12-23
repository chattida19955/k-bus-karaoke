const http = require('http');
const os = require('os');
const path = require('path');
const express = require('express');
const { WebSocketServer } = require('ws');
const QRCode = require('qrcode');

const { KaraokeStore } = require('./lib/store');
const { searchYouTube } = require('./lib/youtube');
const {
  SESSION_COOKIE,
  parseCookies,
  setCookie,
  clearCookie,
  ensureDeviceId,
} = require('./lib/auth');

const PORT = Number(process.env.PORT) || 3000;
const app = express();
const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });
const store = new KaraokeStore();

app.set('trust proxy', 1);
app.use(express.json({ limit: '2mb' }));

// Health check endpoint for Render / Railway / Fly.io / Docker
app.get('/health', (req, res) => {
  res.json({ ok: true, uptime: Math.round(process.uptime()), rooms: store.rooms.size });
});

// Attach deviceId & user to every HTTP request (supports cookies AND X-Device-Id / X-Session-Token headers for iframe previews)
app.use((req, res, next) => {
  const hdrDev = String(req.headers['x-device-id'] || req.query.deviceId || '').trim();
  if (/^[a-zA-Z0-9_-]{8,64}$/.test(hdrDev)) {
    req.deviceId = hdrDev;
  } else {
    req.deviceId = ensureDeviceId(req, res);
  }
  const cookies = parseCookies(req);
  const hdrToken = String(req.headers['x-session-token'] || req.query.token || '').trim();
  req.sessionToken = hdrToken || cookies[SESSION_COOKIE] || null;
  req.user = store.getUserByToken(req.sessionToken);
  next();
});

// Static assets
const PUBLIC_DIR = path.join(__dirname, 'public');
app.use('/assets', express.static(PUBLIC_DIR));
app.use(express.static(PUBLIC_DIR, { index: false }));

function getLanHost(req) {
  const host = req.headers.host || `localhost:${PORT}`;
  if (!host.startsWith('localhost') && !host.startsWith('127.0.0.1')) {
    const rawProto = String(req.headers['x-forwarded-proto'] || req.protocol || 'http');
    const proto = rawProto.split(',')[0].trim() || 'https';
    return `${proto}://${host}`;
  }
  const nets = os.networkInterfaces();
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      if (net.family === 'IPv4' && !net.internal) {
        return `http://${net.address}:${PORT}`;
      }
    }
  }
  return `http://${host}`;
}

// ---- Unified Real-Time Hub (WebSocket + SSE + HTTP Presence) ----
const wsClients = new Map();    // ws -> { roomId, role, deviceId, userId, nickname }
const sseClients = new Map();   // res -> { roomId, role, deviceId, userId, nickname }
const httpPresence = new Map(); // `${roomId}:${role}:${deviceId}` -> timestamp
const roomEventLog = new Map(); // roomId -> [{ id, ts, onlyRole, msg }] (for polling fallback)
let nextEventId = 1;

function touchPresence(roomId, role, deviceId) {
  if (!roomId || !role || !deviceId) return;
  httpPresence.set(`${roomId}:${role}:${deviceId}`, Date.now());
}

function countRole(roomId, role) {
  const seen = new Set();
  for (const [ws, meta] of wsClients.entries()) {
    if (ws.readyState === 1 && meta.roomId === roomId && meta.role === role) {
      seen.add(meta.deviceId || ws);
    }
  }
  for (const [res, meta] of sseClients.entries()) {
    if (!res.writableEnded && meta.roomId === roomId && meta.role === role) {
      seen.add(meta.deviceId || res);
    }
  }
  const now = Date.now();
  const prefix = `${roomId}:${role}:`;
  for (const [key, ts] of httpPresence.entries()) {
    if (now - ts > 15000) {
      httpPresence.delete(key);
    } else if (key.startsWith(prefix)) {
      seen.add(key.slice(prefix.length));
    }
  }
  return seen.size;
}

function pushRoomEvent(roomId, msg, onlyRole = null) {
  let list = roomEventLog.get(roomId);
  if (!list) {
    list = [];
    roomEventLog.set(roomId, list);
  }
  const entry = { id: nextEventId++, ts: Date.now(), onlyRole, msg };
  list.push(entry);
  if (list.length > 60) list.splice(0, list.length - 60);
  return entry;
}

function broadcastToRoom(roomId, message, { exclude = null, onlyRole = null, record = true } = {}) {
  if (record && message.type !== 'room_state' && message.type !== 'playback_tick') {
    pushRoomEvent(roomId, message, onlyRole);
  }
  const payload = JSON.stringify(message);

  for (const [ws, meta] of wsClients.entries()) {
    if (ws.readyState !== 1) continue;
    if (meta.roomId !== roomId) continue;
    if (exclude && ws === exclude) continue;
    if (onlyRole && meta.role !== onlyRole) continue;
    ws.send(payload);
  }

  for (const [res, meta] of sseClients.entries()) {
    if (res.writableEnded) continue;
    if (meta.roomId !== roomId) continue;
    if (exclude && res === exclude) continue;
    if (onlyRole && meta.role !== onlyRole) continue;
    try {
      res.write(`data: ${payload}\n\n`);
    } catch {}
  }
}

function buildStateEnvelope(room, includePasscode) {
  return {
    type: 'room_state',
    room: store.serializeRoomState(room, { includePasscode }),
    connectedRemotes: countRole(room.id, 'remote'),
    tvOnline: countRole(room.id, 'tv') > 0,
    lastEventId: nextEventId - 1,
  };
}

function broadcastRoomState(roomId) {
  const room = store.getRoom(roomId);
  if (!room) return;
  const tvPayload = JSON.stringify(buildStateEnvelope(room, true));
  const remotePayload = JSON.stringify(buildStateEnvelope(room, false));

  for (const [ws, meta] of wsClients.entries()) {
    if (ws.readyState !== 1 || meta.roomId !== roomId) continue;
    ws.send(meta.role === 'tv' ? tvPayload : remotePayload);
  }
  for (const [res, meta] of sseClients.entries()) {
    if (res.writableEnded || meta.roomId !== roomId) continue;
    try {
      res.write(`data: ${meta.role === 'tv' ? tvPayload : remotePayload}\n\n`);
    } catch {}
  }
}

function kickOtherTvClients(roomId, activeDeviceId) {
  const payload = JSON.stringify({ type: 'tv_locked_elsewhere', roomId, canTransfer: true });
  for (const [ws, meta] of wsClients.entries()) {
    if (ws.readyState === 1 && meta.roomId === roomId && meta.role === 'tv' && meta.deviceId !== activeDeviceId) {
      ws.send(payload);
    }
  }
  for (const [res, meta] of sseClients.entries()) {
    if (!res.writableEnded && meta.roomId === roomId && meta.role === 'tv' && meta.deviceId !== activeDeviceId) {
      try { res.write(`data: ${payload}\n\n`); } catch {}
    }
  }
}

// ---- Shared Room Action Handler (used by BOTH WebSocket and HTTP POST /api/rooms/:roomId/action) ----
function executeRoomAction(room, actor, msg) {
  const isHost = actor.role === 'tv'
    || (actor.userId && room.ownerId === actor.userId)
    || room.ownerDeviceId === actor.deviceId;

  switch (msg.type) {
    case 'queue_add': {
      const item = store.addSong(room.id, msg.song || {}, {
        playNext: Boolean(msg.playNext),
        requestedBy: msg.requestedBy || actor.nickname || (actor.role === 'tv' ? 'ผู้ดูแลจอ' : 'นักร้อง'),
        requesterDeviceId: actor.deviceId,
      });
      broadcastRoomState(room.id);
      broadcastToRoom(room.id, {
        type: 'toast',
        text: `${item.requestedBy} ${msg.playNext ? 'แทรกคิว' : 'เพิ่มเพลง'} "${item.title}"`,
      });
      broadcastToRoom(room.id, { type: 'sfx', sound: 'chime' }, { onlyRole: 'tv' });
      return { ok: true, item };
    }
    case 'queue_move': {
      if (!isHost && !room.settings.allowGuestReorder) {
        return { ok: false, error: 'ผู้ดูแลจอปิดสิทธิ์เลื่อนคิวชั่วคราว' };
      }
      store.moveQueueItem(room.id, msg.queueId, msg.direction);
      broadcastRoomState(room.id);
      return { ok: true };
    }
    case 'queue_remove': {
      store.removeQueueItem(room.id, msg.queueId, { isHost, deviceId: actor.deviceId });
      broadcastRoomState(room.id);
      return { ok: true };
    }
    case 'queue_play_now': {
      if (!isHost && !room.settings.allowGuestSkip) {
        return { ok: false, error: 'ผู้ดูแลจอปิดสิทธิ์ข้ามคิวชั่วคราว' };
      }
      store.playQueueItemNow(room.id, msg.queueId);
      broadcastRoomState(room.id);
      return { ok: true };
    }
    case 'queue_clear': {
      if (!isHost) return { ok: false, error: 'เฉพาะผู้ดูแลจอเท่านั้น' };
      store.clearQueue(room.id);
      broadcastRoomState(room.id);
      return { ok: true };
    }
    case 'song_ended': {
      if (actor.role !== 'tv') return { ok: false, error: 'TV only' };
      // Prevent duplicate advance for the same queueId
      if (msg.queueId && room.playback.currentSong && room.playback.currentSong.queueId !== msg.queueId) {
        return { ok: true, skippedDuplicate: true };
      }
      store.advanceSong(room.id);
      broadcastRoomState(room.id);
      return { ok: true };
    }
    case 'control': {
      const action = msg.action;
      if (!isHost && !room.settings.allowGuestControls) {
        return { ok: false, error: 'ผู้ดูแลจอปิดสิทธิ์ควบคุมเครื่องเล่นชั่วคราว' };
      }
      if (action === 'next') {
        if (!isHost && !room.settings.allowGuestSkip) {
          return { ok: false, error: 'ผู้ดูแลจอปิดสิทธิ์ข้ามเพลง' };
        }
        store.advanceSong(room.id);
        broadcastRoomState(room.id);
        return { ok: true };
      }
      if (action === 'play') {
        store.updatePlayback(room.id, { state: 'playing' });
        broadcastToRoom(room.id, { type: 'tv_command', command: 'play' }, { onlyRole: 'tv' });
        broadcastRoomState(room.id);
      } else if (action === 'pause') {
        store.updatePlayback(room.id, { state: 'paused' });
        broadcastToRoom(room.id, { type: 'tv_command', command: 'pause' }, { onlyRole: 'tv' });
        broadcastRoomState(room.id);
      } else if (action === 'toggle_play') {
        const nextState = room.playback.state === 'playing' ? 'paused' : 'playing';
        store.updatePlayback(room.id, { state: nextState });
        broadcastToRoom(room.id, { type: 'tv_command', command: nextState === 'playing' ? 'play' : 'pause' }, { onlyRole: 'tv' });
        broadcastRoomState(room.id);
      } else if (action === 'replay') {
        store.updatePlayback(room.id, { state: 'playing', currentTime: 0 });
        broadcastToRoom(room.id, { type: 'tv_command', command: 'replay' }, { onlyRole: 'tv' });
        broadcastRoomState(room.id);
      } else if (action === 'seek' && typeof msg.value === 'number') {
        store.updatePlayback(room.id, { currentTime: msg.value });
        broadcastToRoom(room.id, { type: 'tv_command', command: 'seek', value: msg.value }, { onlyRole: 'tv' });
      } else if (action === 'volume' && typeof msg.value === 'number') {
        store.updatePlayback(room.id, { volume: msg.value, muted: msg.value === 0 });
        broadcastToRoom(room.id, { type: 'tv_command', command: 'volume', value: room.playback.volume }, { onlyRole: 'tv' });
        broadcastRoomState(room.id);
      } else if (action === 'mute_toggle') {
        store.updatePlayback(room.id, { muted: !room.playback.muted });
        broadcastToRoom(room.id, { type: 'tv_command', command: 'mute', value: room.playback.muted }, { onlyRole: 'tv' });
        broadcastRoomState(room.id);
      } else if (action === 'vocal_cut_toggle') {
        store.updatePlayback(room.id, { vocalCut: !room.playback.vocalCut });
        broadcastToRoom(room.id, { type: 'tv_command', command: 'vocal_cut', value: room.playback.vocalCut }, { onlyRole: 'tv' });
        broadcastRoomState(room.id);
      } else if (action === 'qr_toggle') {
        store.updatePlayback(room.id, { showQr: !room.playback.showQr });
        broadcastRoomState(room.id);
      } else if (action === 'scene_toggle') {
        const nextScene = room.playback.sceneMode === 'day' ? 'night' : 'day';
        store.updatePlayback(room.id, { sceneMode: nextScene });
        broadcastRoomState(room.id);
      } else if (action === 'fullscreen') {
        broadcastToRoom(room.id, { type: 'tv_command', command: 'fullscreen' }, { onlyRole: 'tv' });
      }
      return { ok: true };
    }
    case 'tv_progress': {
      if (actor.role !== 'tv') return { ok: true };
      store.updatePlayback(room.id, {
        currentTime: msg.currentTime,
        duration: msg.duration,
        state: msg.state || room.playback.state,
      });
      broadcastToRoom(room.id, {
        type: 'playback_tick',
        currentTime: room.playback.currentTime,
        duration: room.playback.duration,
        state: room.playback.state,
      }, { onlyRole: 'remote', record: false });
      return { ok: true };
    }
    case 'local_library_sync': {
      if (actor.role !== 'tv') return { ok: false, error: 'TV only' };
      store.setLocalLibrary(room.id, msg.items || []);
      broadcastRoomState(room.id);
      return { ok: true };
    }
    case 'sfx': {
      const sound = String(msg.sound || 'applause').slice(0, 24);
      broadcastToRoom(room.id, {
        type: 'sfx',
        sound,
        from: actor.nickname || 'ผู้ดูแลจอ',
      }, { onlyRole: 'tv' });
      return { ok: true };
    }
    case 'reaction': {
      const emoji = String(msg.emoji || '❤️').slice(0, 8);
      const text = String(msg.text || '').trim().slice(0, 60);
      broadcastToRoom(room.id, {
        type: 'reaction',
        emoji,
        text,
        from: actor.nickname || 'นักร้อง',
      }, { onlyRole: 'tv' });
      return { ok: true };
    }
    case 'update_settings': {
      if (!isHost) return { ok: false, error: 'เฉพาะผู้ดูแลจอเท่านั้น' };
      store.updateRoomSettings(room.id, {
        name: msg.name,
        passcode: msg.passcode,
        settings: msg.settings,
      });
      broadcastRoomState(room.id);
      return { ok: true };
    }
    default:
      return { ok: false, error: 'Unknown action' };
  }
}

// ---- WebSocket Handler ----
wss.on('connection', (ws, req) => {
  const cookies = parseCookies(req);
  const urlObj = new URL(req.url, 'http://localhost');
  const deviceId = urlObj.searchParams.get('deviceId') || cookies.kp_device || 'anon_' + Math.random().toString(36).slice(2, 10);
  const token = urlObj.searchParams.get('token') || cookies[SESSION_COOKIE];
  const user = store.getUserByToken(token);

  wsClients.set(ws, { roomId: null, role: null, deviceId, userId: user?.id || null, nickname: '' });

  ws.on('message', (raw) => {
    let msg;
    try { msg = JSON.parse(raw.toString()); } catch { return; }
    const meta = wsClients.get(ws);
    if (!meta) return;

    if (msg.type === 'join_tv') {
      const room = store.getRoom(msg.roomId);
      if (!room) {
        ws.send(JSON.stringify({ type: 'error', code: 'ROOM_NOT_FOUND', message: 'ไม่พบห้องนี้' }));
        return;
      }
      if (!room.activeTvDeviceId) {
        room.activeTvDeviceId = meta.deviceId;
        if (!room.ownerDeviceId && !room.isDemo) room.ownerDeviceId = meta.deviceId;
      }
      if (room.activeTvDeviceId !== meta.deviceId) {
        const canTransfer = room.isDemo || !room.ownerId || (meta.userId && room.ownerId === meta.userId) || room.ownerDeviceId === meta.deviceId;
        ws.send(JSON.stringify({ type: 'tv_locked_elsewhere', roomId: room.id, roomName: room.name, canTransfer }));
        return;
      }
      meta.roomId = room.id;
      meta.role = 'tv';
      touchPresence(room.id, 'tv', meta.deviceId);
      broadcastRoomState(room.id);
      return;
    }

    if (msg.type === 'join_remote') {
      const check = store.verifyGuestPasscode(msg.roomId, msg.passcode);
      if (!check.ok) {
        ws.send(JSON.stringify({ type: 'auth_failed', message: check.error }));
        return;
      }
      const nick = store.recordGuest(check.room.id, { deviceId: meta.deviceId, nickname: msg.nickname });
      meta.roomId = check.room.id;
      meta.role = 'remote';
      meta.nickname = nick;
      touchPresence(check.room.id, 'remote', meta.deviceId);
      ws.send(JSON.stringify({ type: 'remote_ready', roomId: check.room.id, nickname: nick, deviceId: meta.deviceId }));
      broadcastRoomState(check.room.id);
      broadcastToRoom(check.room.id, { type: 'toast', text: `${nick} เข้าห้องร้องเพลงแล้ว 🎤` }, { onlyRole: 'tv' });
      return;
    }

    if (!meta.roomId) return;
    const room = store.getRoom(meta.roomId);
    if (!room) return;
    touchPresence(room.id, meta.role, meta.deviceId);

    try {
      const result = executeRoomAction(room, meta, msg);
      if (!result.ok && result.error) {
        ws.send(JSON.stringify({ type: 'error', message: result.error }));
      }
    } catch (err) {
      ws.send(JSON.stringify({ type: 'error', message: err.message }));
    }
  });

  ws.on('close', () => {
    const meta = wsClients.get(ws);
    wsClients.delete(ws);
    if (meta && meta.roomId) broadcastRoomState(meta.roomId);
  });
});

// ---- REST API Routes ----

app.get('/api/me', (req, res) => {
  res.json({
    user: req.user,
    deviceId: req.deviceId,
    lanBaseUrl: getLanHost(req),
  });
});

app.post('/api/auth/signup', (req, res) => {
  try {
    const { user, token } = store.registerUser(req.body || {});
    setCookie(res, SESSION_COOKIE, token, { maxAge: 30 * 24 * 60 * 60 });
    res.json({ ok: true, user, token });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.post('/api/auth/login', (req, res) => {
  try {
    const { user, token } = store.loginUser(req.body || {});
    setCookie(res, SESSION_COOKIE, token, { maxAge: 30 * 24 * 60 * 60 });
    res.json({ ok: true, user, token });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.post('/api/auth/logout', (req, res) => {
  store.logout(req.sessionToken);
  clearCookie(res, SESSION_COOKIE);
  res.json({ ok: true });
});

app.get('/api/rooms', (req, res) => {
  const rooms = store.listRoomsForOwner({ userId: req.user?.id || null, deviceId: req.deviceId });
  res.json({ ok: true, rooms, deviceId: req.deviceId });
});

app.post('/api/rooms', (req, res) => {
  try {
    const { name, passcode, roomId } = req.body || {};
    const room = store.createRoom({
      roomId,
      name,
      passcode,
      ownerId: req.user?.id || null,
      ownerDeviceId: req.deviceId,
    });
    res.json({ ok: true, room: store.serializeRoomSummary(room, req.deviceId) });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.get('/api/rooms/:roomId/info', (req, res) => {
  const room = store.getRoom(req.params.roomId);
  if (!room) return res.status(404).json({ ok: false, error: 'ไม่พบห้องนี้' });
  const isOwner = room.isDemo
    || !room.ownerId
    || (req.user && room.ownerId === req.user.id)
    || room.ownerDeviceId === req.deviceId;

  res.json({
    ok: true,
    room: {
      id: room.id,
      name: room.name,
      isDemo: room.isDemo,
      passcodeHint: room.isDemo ? room.passcode : undefined,
      tvOnline: countRole(room.id, 'tv') > 0,
      isOwner,
      isActiveTvDevice: !room.activeTvDeviceId || room.activeTvDeviceId === req.deviceId,
    },
  });
});

app.post('/api/rooms/:roomId/verify', (req, res) => {
  const check = store.verifyGuestPasscode(req.params.roomId, req.body?.passcode);
  if (!check.ok) return res.status(403).json({ ok: false, error: check.error });
  const nick = store.recordGuest(check.room.id, {
    deviceId: req.deviceId,
    nickname: req.body?.nickname,
  });
  touchPresence(check.room.id, 'remote', req.deviceId);
  broadcastRoomState(check.room.id);
  broadcastToRoom(check.room.id, { type: 'toast', text: `${nick} เข้าห้องร้องเพลงแล้ว 🎤` }, { onlyRole: 'tv' });
  res.json({
    ok: true,
    roomId: check.room.id,
    roomName: check.room.name,
    nickname: nick,
    deviceId: req.deviceId,
    state: buildStateEnvelope(check.room, false),
  });
});

// HTTP State + Polling Endpoint (works everywhere, even if WS & SSE are blocked!)
app.get('/api/rooms/:roomId/state', (req, res) => {
  const room = store.getRoom(req.params.roomId);
  if (!room) return res.status(404).json({ ok: false, error: 'ไม่พบห้องนี้' });

  const role = req.query.role === 'tv' ? 'tv' : 'remote';
  const since = Number(req.query.since || 0);

  if (role === 'tv') {
    if (!room.activeTvDeviceId || room.isDemo) {
      room.activeTvDeviceId = req.deviceId;
      if (!room.ownerDeviceId && !room.isDemo) room.ownerDeviceId = req.deviceId;
    }
    if (room.activeTvDeviceId !== req.deviceId) {
      const canTransfer = room.isDemo || !room.ownerId || (req.user && room.ownerId === req.user.id) || room.ownerDeviceId === req.deviceId;
      return res.json({ ok: false, lockedElsewhere: true, canTransfer, roomId: room.id, roomName: room.name });
    }
    touchPresence(room.id, 'tv', req.deviceId);
  } else {
    const check = store.verifyGuestPasscode(room.id, req.query.pin);
    if (!check.ok) return res.status(403).json({ ok: false, error: check.error });
    touchPresence(room.id, 'remote', req.deviceId);
  }

  const allEvents = roomEventLog.get(room.id) || [];
  const events = since > 0
    ? allEvents.filter((e) => e.id > since && (!e.onlyRole || e.onlyRole === role)).map((e) => e.msg)
    : [];

  res.json({
    ok: true,
    ...buildStateEnvelope(room, role === 'tv'),
    events,
  });
});

// Server-Sent Events (SSE) real-time push over standard HTTP!
app.get('/api/rooms/:roomId/events', (req, res) => {
  const room = store.getRoom(req.params.roomId);
  if (!room) return res.status(404).end();

  const role = req.query.role === 'tv' ? 'tv' : 'remote';
  if (role === 'tv') {
    if (!room.activeTvDeviceId || room.isDemo) {
      room.activeTvDeviceId = req.deviceId;
      if (!room.ownerDeviceId && !room.isDemo) room.ownerDeviceId = req.deviceId;
    }
    if (room.activeTvDeviceId !== req.deviceId) {
      const canTransfer = room.isDemo || !room.ownerId || (req.user && room.ownerId === req.user.id) || room.ownerDeviceId === req.deviceId;
      res.setHeader('Content-Type', 'text/event-stream');
      res.write(`data: ${JSON.stringify({ type: 'tv_locked_elsewhere', roomId: room.id, canTransfer })}\n\n`);
      return res.end();
    }
  } else {
    const check = store.verifyGuestPasscode(room.id, req.query.pin);
    if (!check.ok) return res.status(403).end();
  }

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  const meta = {
    roomId: room.id,
    role,
    deviceId: req.deviceId,
    userId: req.user?.id || null,
    nickname: String(req.query.nick || '').slice(0, 18),
  };
  sseClients.set(res, meta);
  touchPresence(room.id, role, req.deviceId);

  // Send immediate snapshot
  res.write(`data: ${JSON.stringify(buildStateEnvelope(room, role === 'tv'))}\n\n`);
  broadcastRoomState(room.id);

  const heartbeat = setInterval(() => {
    if (res.writableEnded) return clearInterval(heartbeat);
    touchPresence(room.id, role, req.deviceId);
    try { res.write(': ping\n\n'); } catch {}
  }, 10000);

  req.on('close', () => {
    clearInterval(heartbeat);
    sseClients.delete(res);
    broadcastRoomState(room.id);
  });
});

// Unified HTTP Action Endpoint (100% reliable even without WebSocket!)
app.post('/api/rooms/:roomId/action', (req, res) => {
  const room = store.getRoom(req.params.roomId);
  if (!room) return res.status(404).json({ ok: false, error: 'ไม่พบห้องนี้' });

  const body = req.body || {};
  const role = body.role === 'tv' ? 'tv' : 'remote';

  if (role === 'tv') {
    if (!room.activeTvDeviceId || room.isDemo) {
      room.activeTvDeviceId = req.deviceId;
    }
    if (room.activeTvDeviceId !== req.deviceId) {
      return res.status(403).json({ ok: false, lockedElsewhere: true, error: 'จอนี้เปิดจากเครื่องอื่น' });
    }
    touchPresence(room.id, 'tv', req.deviceId);
  } else {
    const check = store.verifyGuestPasscode(room.id, body.passcode);
    if (!check.ok) return res.status(403).json({ ok: false, error: check.error });
    touchPresence(room.id, 'remote', req.deviceId);
  }

  const actor = {
    role,
    deviceId: req.deviceId,
    userId: req.user?.id || null,
    nickname: String(body.nickname || body.requestedBy || '').slice(0, 18),
  };

  try {
    const result = executeRoomAction(room, actor, body);
    if (!result.ok) {
      return res.status(400).json(result);
    }
    res.json({
      ...result,
      state: buildStateEnvelope(room, role === 'tv'),
    });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.post('/api/rooms/:roomId/transfer', (req, res) => {
  try {
    const room = store.transferTvDevice(req.params.roomId, req.deviceId, { userId: req.user?.id || null });
    kickOtherTvClients(room.id, req.deviceId);
    res.json({ ok: true, room: store.serializeRoomSummary(room, req.deviceId) });
  } catch (err) {
    res.status(403).json({ ok: false, error: err.message });
  }
});

app.patch('/api/rooms/:roomId', (req, res) => {
  try {
    const room = store.updateRoomSettings(req.params.roomId, req.body || {});
    broadcastRoomState(room.id);
    res.json({ ok: true, room: store.serializeRoomSummary(room, req.deviceId) });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.delete('/api/rooms/:roomId', (req, res) => {
  try {
    store.deleteRoom(req.params.roomId, { userId: req.user?.id || null, deviceId: req.deviceId });
    res.json({ ok: true });
  } catch (err) {
    res.status(403).json({ ok: false, error: err.message });
  }
});

app.get('/api/rooms/:roomId/qr', async (req, res) => {
  const room = store.getRoom(req.params.roomId);
  if (!room) return res.status(404).json({ ok: false, error: 'ไม่พบห้องนี้' });
  const baseUrl = getLanHost(req);
  const remoteUrl = `${baseUrl}/r/${room.id}`;
  try {
    const svg = await QRCode.toString(remoteUrl, {
      type: 'svg',
      margin: 1,
      width: 240,
      color: { dark: '#04282d', light: '#f2fbf8' },
    });
    res.json({ ok: true, url: remoteUrl, svg });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.get('/api/search', async (req, res) => {
  const q = String(req.query.q || '');
  const karaoke = req.query.karaoke !== '0';
  try {
    const result = await searchYouTube(q, { appendKaraoke: karaoke });
    // Rewrite thumbnails to same-origin proxy so preview webviews display them cleanly
    result.items = (result.items || []).map((it) => ({
      ...it,
      thumbnail: it.videoId ? `/api/thumb/${encodeURIComponent(it.videoId)}` : it.thumbnail,
    }));
    res.json({ ok: true, ...result });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message, items: [] });
  }
});

// Same-origin YouTube thumbnail proxy with clean SVG fallback
const thumbCache = new Map();
const FALLBACK_THUMB_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 180">
  <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#0a3a40"/><stop offset="100%" stop-color="#14b8ae"/></linearGradient></defs>
  <rect width="320" height="180" fill="url(#g)"/>
  <circle cx="160" cy="90" r="42" fill="#04282d" opacity="0.65"/>
  <text x="160" y="106" text-anchor="middle" font-size="48" fill="#ffcf2e" font-family="sans-serif">♪</text>
</svg>`;

app.get('/api/thumb/:videoId', async (req, res) => {
  const vid = String(req.params.videoId || '').trim();
  if (!/^[a-zA-Z0-9_-]{11}$/.test(vid)) {
    res.setHeader('Content-Type', 'image/svg+xml');
    return res.send(FALLBACK_THUMB_SVG);
  }
  const cached = thumbCache.get(vid);
  if (cached && Date.now() - cached.ts < 30 * 60 * 1000) {
    res.setHeader('Content-Type', cached.contentType);
    res.setHeader('Cache-Control', 'public, max-age=1800');
    return res.send(cached.buf);
  }
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 3500);
    const resp = await fetch(`https://i.ytimg.com/vi/${vid}/mqdefault.jpg`, { signal: ctrl.signal });
    clearTimeout(timer);
    if (!resp.ok) throw new Error('Thumb HTTP ' + resp.status);
    const buf = Buffer.from(await resp.arrayBuffer());
    const contentType = resp.headers.get('content-type') || 'image/jpeg';
    thumbCache.set(vid, { ts: Date.now(), buf, contentType });
    if (thumbCache.size > 120) {
      const firstKey = thumbCache.keys().next().value;
      thumbCache.delete(firstKey);
    }
    res.setHeader('Content-Type', contentType);
    res.setHeader('Cache-Control', 'public, max-age=1800');
    return res.send(buf);
  } catch {
    res.setHeader('Content-Type', 'image/svg+xml');
    return res.send(FALLBACK_THUMB_SVG);
  }
});

// ---- Page Routes ----
app.get('/', (req, res) => res.sendFile(path.join(PUBLIC_DIR, 'index.html')));
app.get('/home', (req, res) => res.sendFile(path.join(PUBLIC_DIR, 'home.html')));
app.get('/tv/:roomId', (req, res) => res.sendFile(path.join(PUBLIC_DIR, 'tv.html')));
app.get('/r/:roomId', (req, res) => res.sendFile(path.join(PUBLIC_DIR, 'remote.html')));
app.get('/split/:roomId', (req, res) => res.sendFile(path.join(PUBLIC_DIR, 'split.html')));

app.use((req, res) => {
  res.status(404).send(`<!DOCTYPE html>
<html lang="th"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>ไม่พบหน้านี้ · K-Bus Karaoke</title>
<link rel="stylesheet" href="/css/app.css"></head>
<body class="center-page"><div class="panel-card" style="max-width:420px;text-align:center">
<h1 style="margin:0 0 8px">ไม่พบหน้านี้ (404)</h1>
<p class="muted" style="margin:0 0 20px">ลิงก์ห้องคาราโอเกะอาจไม่ถูกต้องหรือถูกลบแล้ว</p>
<a href="/" class="btn btn-primary" style="width:100%">กลับหน้าแรก</a>
</div></body></html>`);
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`[karaoke-party] Listening on http://localhost:${PORT}`);
});
