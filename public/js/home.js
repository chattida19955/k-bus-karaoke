(() => {
  const { apiFetch, setSessionToken } = window.KaraokeClient;
  const roomsGrid = document.getElementById('roomsGrid');
  const dashAlert = document.getElementById('dashAlert');
  const ownerLabel = document.getElementById('ownerLabel');
  const logoutBtn = document.getElementById('dashLogoutBtn');
  let lanBaseUrl = location.origin;

  function showAlert(msg, type = 'ok') {
    dashAlert.textContent = msg;
    dashAlert.className = `alert alert-${type}`;
    setTimeout(() => dashAlert.classList.add('hidden'), 4000);
  }

  function escapeHtml(s) {
    return String(s || '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  async function loadAll() {
    const [meRes, roomsRes] = await Promise.all([apiFetch('/api/me'), apiFetch('/api/rooms')]);
    const me = await meRes.json();
    const data = await roomsRes.json();
    lanBaseUrl = me.lanBaseUrl || location.origin;

    if (me.user) {
      ownerLabel.textContent = `${me.user.orgName} (@${me.user.username})`;
      logoutBtn.classList.remove('hidden');
    } else {
      ownerLabel.textContent = 'โหมดใช้งานทันที (บันทึกผูกกับเบราว์เซอร์นี้)';
    }

    renderRooms(data.rooms || []);
  }

  function renderRooms(rooms) {
    if (!rooms.length) {
      roomsGrid.innerHTML = `<div class="panel-card" style="grid-column:1/-1;text-align:center;padding:40px">
        <p class="muted">ยังไม่มีห้องคาราโอเกะ กดปุ่ม "+ สร้างห้องใหม่" ด้านบนเพื่อเริ่มต้นได้เลย</p>
      </div>`;
      return;
    }

    roomsGrid.innerHTML = rooms.map((r) => {
      const statusBadge = r.isActiveOnThisDevice
        ? `<span class="room-badge room-badge-ok">● จอ TV เครื่องนี้</span>`
        : r.hasActiveTv
          ? `<span class="room-badge">เปิดอยู่เครื่องอื่น</span>`
          : `<span class="room-badge">พร้อมเปิดจอ</span>`;

      const transferBtn = !r.isActiveOnThisDevice && r.hasActiveTv
        ? `<button type="button" class="btn btn-pink btn-sm" data-act="transfer" data-id="${r.id}">ย้ายจอมาเครื่องนี้</button>`
        : `<a href="/tv/${r.id}" class="btn btn-primary btn-sm">📺 เปิดจอ TV</a>`;

      return `<article class="room-card">
        <div class="room-card-head">
          <div>
            <h2 style="margin:0 0 4px;font-size:18px">${escapeHtml(r.name)}</h2>
            <div class="muted" style="font-size:12.5px">${r.currentSongTitle ? `กำลังร้อง: ${escapeHtml(r.currentSongTitle)}` : 'ยังไม่มีเพลงกำลังเล่น'} · คิว ${r.queueCount} เพลง</div>
          </div>
          ${statusBadge}
        </div>
        <div class="room-meta-row">
          <div class="meta-box">
            <div class="k">เลขห้อง</div>
            <div class="v">${r.id}</div>
          </div>
          <div class="meta-box">
            <div class="k">รหัสเข้าห้อง 4 ตัว</div>
            <div class="v">${r.passcode}</div>
          </div>
        </div>
        <div class="room-actions">
          ${transferBtn}
          <a href="/split/${r.id}" class="btn btn-secondary btn-sm">🎬 โหมด 2 จอ</a>
          <button type="button" class="btn btn-ghost btn-sm" data-act="copy" data-id="${r.id}" data-pin="${r.passcode}">📋 คัดลอกลิงก์รีโมต</button>
          <button type="button" class="btn btn-ghost btn-sm" data-act="rotate" data-id="${r.id}">🔑 สุ่มรหัสใหม่</button>
        </div>
        ${!r.isDemo ? `<button type="button" class="btn btn-danger btn-xs" data-act="delete" data-id="${r.id}" style="align-self:flex-end">ลบห้องนี้</button>` : ''}
      </article>`;
    }).join('');
  }

  roomsGrid.addEventListener('click', async (e) => {
    const btn = e.target.closest('button[data-act]');
    if (!btn) return;
    const { act, id, pin } = btn.dataset;
    if (act === 'transfer') {
      const res = await apiFetch(`/api/rooms/${id}/transfer`, { method: 'POST' });
      const data = await res.json();
      if (data.ok) {
        location.href = `/tv/${id}`;
      } else {
        showAlert(data.error || 'ย้ายจอไม่สำเร็จ', 'error');
      }
    } else if (act === 'copy') {
      const url = `${lanBaseUrl}/r/${id}`;
      const text = `มาร้องคาราโอเกะกัน! ห้อง ${id} รหัส ${pin} → ${url}`;
      try {
        await navigator.clipboard.writeText(text);
        showAlert(`คัดลอกลิงก์ห้อง ${id} แล้ว: ${url}`);
      } catch {
        prompt('คัดลอกลิงก์รีโมต:', text);
      }
    } else if (act === 'rotate') {
      const newPin = String(Math.floor(1000 + Math.random() * 9000));
      const res = await apiFetch(`/api/rooms/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ passcode: newPin }),
      });
      const data = await res.json();
      if (data.ok) {
        showAlert(`เปลี่ยนรหัสห้อง ${id} เป็น ${newPin} แล้ว`);
        loadAll();
      }
    } else if (act === 'delete') {
      if (!confirm(`ยืนยันการลบห้อง ${id}?`)) return;
      const res = await apiFetch(`/api/rooms/${id}`, { method: 'DELETE' });
      const data = await res.json();
      if (data.ok) {
        showAlert(`ลบห้อง ${id} แล้ว`);
        loadAll();
      } else {
        showAlert(data.error || 'ลบห้องไม่สำเร็จ', 'error');
      }
    }
  });

  document.getElementById('quickCreateForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = document.getElementById('newRoomName').value.trim();
    const pin = document.getElementById('newRoomPin').value.trim();
    if (pin && !/^\d{4}$/.test(pin)) {
      showAlert('รหัสเข้าห้องต้องเป็นตัวเลข 4 หลัก', 'error');
      return;
    }
    const res = await apiFetch('/api/rooms', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, passcode: pin || undefined }),
    });
    const data = await res.json();
    if (data.ok) {
      document.getElementById('newRoomName').value = '';
      document.getElementById('newRoomPin').value = '';
      showAlert(`สร้างห้อง ${data.room.id} (รหัส ${data.room.passcode}) สำเร็จ!`);
      loadAll();
    } else {
      showAlert(data.error || 'สร้างห้องไม่สำเร็จ', 'error');
    }
  });

  logoutBtn.addEventListener('click', async () => {
    await apiFetch('/api/auth/logout', { method: 'POST' });
    setSessionToken('');
    location.href = '/';
  });

  loadAll();
})();
