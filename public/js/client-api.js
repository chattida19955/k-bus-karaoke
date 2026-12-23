/**
 * Shared Client Transport & Identity Helper
 * Uses 100% standard non-streaming HTTP JSON requests (GET polling + POST actions)
 * so it works with zero warnings in preview webviews, mobile browsers, LAN Wi-Fi, and proxies.
 */
window.KaraokeClient = (() => {
  function getDeviceId() {
    let id = '';
    try { id = localStorage.getItem('kp_device_id') || ''; } catch {}
    if (!/^[a-zA-Z0-9_-]{8,64}$/.test(id)) {
      id = 'dev_' + Math.random().toString(36).slice(2) + Date.now().toString(36);
      try { localStorage.setItem('kp_device_id', id); } catch {}
    }
    return id;
  }

  function getSessionToken() {
    try { return localStorage.getItem('kp_session_token') || ''; } catch { return ''; }
  }

  function setSessionToken(token) {
    try {
      if (token) localStorage.setItem('kp_session_token', token);
      else localStorage.removeItem('kp_session_token');
    } catch {}
  }

  async function apiFetch(url, opts = {}) {
    const headers = Object.assign({}, opts.headers || {}, {
      'X-Device-Id': getDeviceId(),
    });
    const tok = getSessionToken();
    if (tok) headers['X-Session-Token'] = tok;
    return fetch(url, Object.assign({}, opts, { headers }));
  }

  class RoomChannel {
    constructor({ roomId, role, pin = '', nickname = '', onMessage }) {
      this.roomId = roomId;
      this.role = role;
      this.pin = pin;
      this.nickname = nickname;
      this.onMessage = onMessage;
      this.pollTimer = null;
      this.inFlight = false;
      this.lastEventId = 0;
      this.closed = false;
    }

    start() {
      this.closed = false;
      this._fetchStateOnce();
      // Fast, lightweight JSON polling (1.2s) — zero SSE/WebSocket proxy issues!
      this.pollTimer = setInterval(() => {
        if (!this.closed && !this.inFlight) {
          this._fetchStateOnce();
        }
      }, 1200);
    }

    stop() {
      this.closed = true;
      if (this.pollTimer) {
        clearInterval(this.pollTimer);
        this.pollTimer = null;
      }
    }

    _queryString(extra = {}) {
      const p = new URLSearchParams();
      p.set('role', this.role);
      p.set('deviceId', getDeviceId());
      const tok = getSessionToken();
      if (tok) p.set('token', tok);
      if (this.pin) p.set('pin', this.pin);
      if (this.nickname) p.set('nick', this.nickname);
      Object.entries(extra).forEach(([k, v]) => {
        if (v !== undefined && v !== null) p.set(k, String(v));
      });
      return p.toString();
    }

    async _fetchStateOnce() {
      if (this.closed || this.inFlight) return;
      this.inFlight = true;
      try {
        const url = `/api/rooms/${encodeURIComponent(this.roomId)}/state?${this._queryString({ since: this.lastEventId })}`;
        const res = await apiFetch(url);
        if (res.status === 404) {
          this.onMessage?.({ type: 'error', code: 'ROOM_NOT_FOUND', message: 'ไม่พบห้องนี้' });
          return;
        }
        if (res.status === 403) {
          const err = await res.json().catch(() => ({}));
          this.onMessage?.({ type: 'auth_failed', message: err.error || 'รหัสเข้าห้องไม่ถูกต้อง' });
          return;
        }
        const data = await res.json();
        if (data.lockedElsewhere) {
          this.onMessage?.({
            type: 'tv_locked_elsewhere',
            roomId: data.roomId || this.roomId,
            canTransfer: data.canTransfer !== false,
          });
          return;
        }
        if (data.ok && data.room) {
          if (data.lastEventId) this.lastEventId = Math.max(this.lastEventId, data.lastEventId);
          this.onMessage?.({
            type: 'room_state',
            room: data.room,
            connectedRemotes: data.connectedRemotes || 0,
            tvOnline: Boolean(data.tvOnline),
          });
          if (Array.isArray(data.events)) {
            data.events.forEach((evMsg) => this.onMessage?.(evMsg));
          }
        }
      } catch {
        // Silent retry on next poll tick
      } finally {
        this.inFlight = false;
      }
    }

    async sendAction(payload) {
      const body = Object.assign({}, payload, {
        role: this.role,
        passcode: this.pin || undefined,
        nickname: this.nickname || undefined,
      });
      const res = await apiFetch(`/api/rooms/${encodeURIComponent(this.roomId)}/action`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({ ok: false, error: 'เกิดข้อผิดพลาดในการเชื่อมต่อ' }));
      if (data.lockedElsewhere) {
        this.onMessage?.({ type: 'tv_locked_elsewhere', roomId: this.roomId, canTransfer: true });
        return data;
      }
      if (!data.ok && data.error) {
        this.onMessage?.({ type: 'error', message: data.error });
        return data;
      }
      if (data.state && data.state.room) {
        if (data.state.lastEventId) this.lastEventId = Math.max(this.lastEventId, data.state.lastEventId);
        this.onMessage?.({
          type: 'room_state',
          room: data.state.room,
          connectedRemotes: data.state.connectedRemotes || 0,
          tvOnline: Boolean(data.state.tvOnline),
        });
      }
      return data;
    }
  }

  return {
    getDeviceId,
    getSessionToken,
    setSessionToken,
    apiFetch,
    RoomChannel,
  };
})();
