(() => {
  const { apiFetch, setSessionToken } = window.KaraokeClient;
  let sceneMode = 'day';
  const heroBus = document.getElementById('heroBus');
  const sceneToggleBtn = document.getElementById('sceneToggleBtn');
  const formAlert = document.getElementById('formAlert');

  function showAlert(msg, type = 'error') {
    formAlert.textContent = msg;
    formAlert.className = `alert alert-${type}`;
  }

  function clearAlert() {
    formAlert.className = 'alert hidden';
    formAlert.textContent = '';
  }

  function renderHero() {
    window.renderBusScene(heroBus, { mode: sceneMode, label: 'K-Bus Karaoke' });
    sceneToggleBtn.textContent = sceneMode === 'day' ? '🌙 โหมดกลางคืน' : '☀️ โหมดกลางวัน';
  }

  renderHero();
  sceneToggleBtn.addEventListener('click', () => {
    sceneMode = sceneMode === 'day' ? 'night' : 'day';
    renderHero();
  });

  const tabs = document.querySelectorAll('.seg-tab');
  const panels = {
    join: document.getElementById('panelJoin'),
    create: document.getElementById('panelCreate'),
    account: document.getElementById('panelAccount'),
  };

  function selectTab(name) {
    clearAlert();
    tabs.forEach((t) => t.classList.toggle('active', t.dataset.tab === name));
    Object.entries(panels).forEach(([k, el]) => el.classList.toggle('hidden', k !== name));
  }

  tabs.forEach((t) => t.addEventListener('click', () => selectTab(t.dataset.tab)));

  const loginForm = document.getElementById('loginForm');
  const signupForm = document.getElementById('signupForm');
  const modeLoginBtn = document.getElementById('modeLoginBtn');
  const modeSignupBtn = document.getElementById('modeSignupBtn');

  function setAccountMode(mode) {
    clearAlert();
    const isSignup = mode === 'signup';
    loginForm.classList.toggle('hidden', isSignup);
    signupForm.classList.toggle('hidden', !isSignup);
    modeLoginBtn.className = isSignup ? 'btn btn-ghost btn-sm' : 'btn btn-secondary btn-sm';
    modeSignupBtn.className = isSignup ? 'btn btn-secondary btn-sm' : 'btn btn-ghost btn-sm';
  }

  function syncFromHash() {
    const h = (location.hash || '').replace('#', '');
    if (h === 'create') selectTab('create');
    else if (h === 'login' || h === 'signup') {
      selectTab('account');
      setAccountMode(h === 'signup' ? 'signup' : 'login');
    } else {
      selectTab('join');
    }
  }

  modeLoginBtn.addEventListener('click', () => setAccountMode('login'));
  modeSignupBtn.addEventListener('click', () => setAccountMode('signup'));
  syncFromHash();

  async function loadMe() {
    try {
      const res = await apiFetch('/api/me');
      const data = await res.json();
      if (data.user) {
        document.getElementById('accountLoggedOut').classList.add('hidden');
        document.getElementById('accountLoggedIn').classList.remove('hidden');
        document.getElementById('loggedInOrg').textContent = data.user.orgName;
        document.getElementById('loggedInUser').textContent = `@${data.user.username}`;
      }
    } catch {}
  }
  loadMe();

  document.getElementById('panelJoin').addEventListener('submit', async (e) => {
    e.preventDefault();
    clearAlert();
    const roomId = document.getElementById('joinRoomId').value.trim();
    const passcode = document.getElementById('joinPasscode').value.trim();
    const nickname = document.getElementById('joinNickname').value.trim();
    if (!roomId || !passcode) {
      showAlert('กรุณากรอกเลขห้องและรหัสเข้าห้อง 4 ตัว');
      return;
    }
    try {
      const res = await apiFetch(`/api/rooms/${encodeURIComponent(roomId)}/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ passcode, nickname }),
      });
      const data = await res.json();
      if (!data.ok) {
        showAlert(data.error || 'เข้าห้องไม่สำเร็จ');
        return;
      }
      sessionStorage.setItem(`kp_pin_${roomId}`, passcode);
      if (nickname) sessionStorage.setItem('kp_nick', nickname);
      location.href = `/r/${encodeURIComponent(roomId)}`;
    } catch {
      showAlert('ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ได้');
    }
  });

  document.getElementById('panelCreate').addEventListener('submit', async (e) => {
    e.preventDefault();
    clearAlert();
    const name = document.getElementById('createRoomName').value.trim();
    const passcode = document.getElementById('createPasscode').value.trim();
    if (passcode && !/^\d{4}$/.test(passcode)) {
      showAlert('รหัสเข้าห้องต้องเป็นตัวเลข 4 หลัก หรือเว้นว่างเพื่อสุ่ม');
      return;
    }
    try {
      const res = await apiFetch('/api/rooms', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, passcode: passcode || undefined }),
      });
      const data = await res.json();
      if (!data.ok) {
        showAlert(data.error || 'สร้างห้องไม่สำเร็จ');
        return;
      }
      location.href = `/tv/${encodeURIComponent(data.room.id)}`;
    } catch {
      showAlert('ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ได้');
    }
  });

  loginForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    clearAlert();
    const username = document.getElementById('loginUser').value.trim();
    const password = document.getElementById('loginPass').value;
    try {
      const res = await apiFetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password }),
      });
      const data = await res.json();
      if (!data.ok) {
        showAlert(data.error || 'เข้าสู่ระบบไม่สำเร็จ');
        return;
      }
      if (data.token) setSessionToken(data.token);
      location.href = '/home';
    } catch {
      showAlert('ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ได้');
    }
  });

  signupForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    clearAlert();
    const orgName = document.getElementById('signupOrg').value.trim();
    const username = document.getElementById('signupUser').value.trim();
    const password = document.getElementById('signupPass').value;
    try {
      const res = await apiFetch('/api/auth/signup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ orgName, username, password }),
      });
      const data = await res.json();
      if (!data.ok) {
        showAlert(data.error || 'สมัครใช้งานไม่สำเร็จ');
        return;
      }
      if (data.token) setSessionToken(data.token);
      location.href = '/home';
    } catch {
      showAlert('ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ได้');
    }
  });

  document.getElementById('logoutBtn').addEventListener('click', async () => {
    await apiFetch('/api/auth/logout', { method: 'POST' });
    setSessionToken('');
    location.reload();
  });
})();
