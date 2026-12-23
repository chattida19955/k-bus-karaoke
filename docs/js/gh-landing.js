(() => {
  let sceneMode = 'day';
  const heroBus = document.getElementById('heroBus');
  const sceneToggleBtn = document.getElementById('sceneToggleBtn');
  const formAlert = document.getElementById('formAlert');

  function showAlert(msg, type = 'error') {
    formAlert.textContent = msg;
    formAlert.className = `alert alert-${type}`;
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
  };

  tabs.forEach((t) => t.addEventListener('click', () => {
    formAlert.className = 'alert hidden';
    tabs.forEach((x) => x.classList.toggle('active', x === t));
    Object.entries(panels).forEach(([k, el]) => el.classList.toggle('hidden', k !== t.dataset.tab));
  }));

  document.getElementById('panelJoin').addEventListener('submit', (e) => {
    e.preventDefault();
    const roomId = document.getElementById('joinRoomId').value.trim();
    const pin = document.getElementById('joinPasscode').value.trim();
    const nick = document.getElementById('joinNickname').value.trim();
    if (!roomId || !/^\d{4}$/.test(pin)) {
      showAlert('กรุณากรอกเลขห้องและรหัส 4 ตัวให้ครบ');
      return;
    }
    if (nick) localStorage.setItem('kbus_nick', nick);
    location.href = `./remote.html?room=${encodeURIComponent(roomId)}&pin=${encodeURIComponent(pin)}`;
  });

  document.getElementById('panelCreate').addEventListener('submit', (e) => {
    e.preventDefault();
    const name = document.getElementById('createRoomName').value.trim();
    const rawRoom = document.getElementById('createRoomId').value.trim();
    const rawPin = document.getElementById('createPasscode').value.trim();
    const roomId = /^\d{4}$/.test(rawRoom) ? rawRoom : String(Math.floor(1000 + Math.random() * 9000));
    const pin = /^\d{4}$/.test(rawPin) ? rawPin : String(Math.floor(1000 + Math.random() * 9000));
    const url = `./tv.html?room=${encodeURIComponent(roomId)}&pin=${encodeURIComponent(pin)}&name=${encodeURIComponent(name)}`;
    location.href = url;
  });
})();
