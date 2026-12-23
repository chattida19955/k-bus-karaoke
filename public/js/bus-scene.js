/**
 * Renders the animated Tour Bus karaoke scene (day or night party theme).
 */
window.renderBusScene = function renderBusScene(container, opts = {}) {
  if (!container) return;
  const mode = opts.mode === 'night' ? 'night' : 'day';
  const label = opts.label || 'K-Bus Karaoke';
  const compact = Boolean(opts.compact);

  const skyTop = mode === 'night' ? '#072235' : '#1ea5b3';
  const skyBot = mode === 'night' ? '#13445e' : '#7dd6cf';
  const hillFar = mode === 'night' ? '#0e3c4c' : '#4fb7af';
  const hillNear = mode === 'night' ? '#082c38' : '#329089';
  const grass = mode === 'night' ? '#175240' : '#74b84a';
  const grassDark = mode === 'night' ? '#103e30' : '#5ea337';

  const starsMarkup = mode === 'night'
    ? `<g fill="#fff8d6" opacity="0.85">
        <circle cx="62" cy="30" r="1.8"/><circle cx="130" cy="22" r="2.2"/>
        <circle cx="210" cy="42" r="1.5"/><circle cx="310" cy="24" r="2"/>
        <circle cx="445" cy="36" r="1.6"/><circle cx="520" cy="24" r="2.3"/>
      </g>`
    : '';

  const sunOrMoon = mode === 'night'
    ? `<g>
        <circle cx="378" cy="48" r="24" fill="#fff4c4"/>
        <circle cx="388" cy="42" r="20" fill="${skyTop}"/>
      </g>`
    : `<circle cx="378" cy="48" r="28" fill="#fff4c9" opacity="0.95"/>`;

  const svg = `
  <div class="bus-stage" data-scene="${mode}">
    <svg viewBox="0 0 600 ${compact ? 225 : 260}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${label} animated tour bus">
      <defs>
        <linearGradient id="sky_${mode}" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="${skyTop}"/>
          <stop offset="100%" stop-color="${skyBot}"/>
        </linearGradient>
        <linearGradient id="busBodyGrad" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stop-color="#14b8ae"/>
          <stop offset="100%" stop-color="#22d4c8"/>
        </linearGradient>
      </defs>

      <!-- Sky -->
      <rect width="600" height="260" fill="url(#sky_${mode})"/>
      ${starsMarkup}
      ${sunOrMoon}

      <!-- Scrolling Hills -->
      <g class="bus-hills-move">
        <path d="M0 165 Q70 100 140 165 T280 165 T420 165 T560 165 T700 165 T840 165 L840 200 L0 200 Z" fill="${hillFar}" opacity="0.72"/>
        <path d="M-20 175 Q60 120 130 175 T270 175 T410 175 T550 175 T690 175 T830 175 L830 200 L-20 200 Z" fill="${hillNear}" opacity="0.88"/>
        <!-- Palm tree silhouette -->
        <g transform="translate(88, 92)">
          <path d="M12 85 Q18 45 14 14" stroke="#4f8e38" stroke-width="6" fill="none" stroke-linecap="round"/>
          <path d="M14 16 Q-8 8 -18 24" stroke="#60a83f" stroke-width="5" fill="none" stroke-linecap="round"/>
          <path d="M14 16 Q-4 -2 -16 6" stroke="#70bc4a" stroke-width="5" fill="none" stroke-linecap="round"/>
          <path d="M14 16 Q32 4 44 18" stroke="#60a83f" stroke-width="5" fill="none" stroke-linecap="round"/>
          <path d="M14 16 Q36 18 42 34" stroke="#4f8e38" stroke-width="5" fill="none" stroke-linecap="round"/>
        </g>
        <g transform="translate(328, 92)">
          <path d="M12 85 Q18 45 14 14" stroke="#4f8e38" stroke-width="6" fill="none" stroke-linecap="round"/>
          <path d="M14 16 Q-8 8 -18 24" stroke="#60a83f" stroke-width="5" fill="none" stroke-linecap="round"/>
          <path d="M14 16 Q32 4 44 18" stroke="#60a83f" stroke-width="5" fill="none" stroke-linecap="round"/>
        </g>
      </g>

      <!-- Grass & Road -->
      <rect y="166" width="600" height="22" fill="${grass}"/>
      <rect y="182" width="600" height="10" fill="${grassDark}"/>
      <rect y="192" width="600" height="68" fill="#212d31"/>
      <line x1="0" y1="194" x2="600" y2="194" stroke="#eef6f4" stroke-width="3"/>
      <line x1="0" y1="226" x2="600" y2="226" stroke="#ffcf2e" stroke-width="4" stroke-linecap="round" class="bus-road-dash"/>

      <!-- Milestone Marker -->
      <g transform="translate(465, 168)">
        <rect x="0" y="6" width="18" height="20" rx="5" fill="#f2fbf8"/>
        <path d="M0 11 Q0 4 9 4 Q18 4 18 11 Z" fill="#ff4f86"/>
      </g>

      <!-- Shadow -->
      <ellipse cx="300" cy="204" rx="146" ry="8" fill="rgba(0,0,0,0.38)"/>

      <!-- Tour Bus -->
      <g class="bus-body-anim" transform="translate(154, 72)">
        <!-- Floating Music Notes -->
        <text x="20" y="-2" font-size="18" fill="#ffcf2e" class="bus-note-1">♪</text>
        <text x="95" y="-6" font-size="20" fill="#ff4f86" class="bus-note-2">♫</text>
        <text x="190" y="-4" font-size="17" fill="#fff4c9" class="bus-note-3">♬</text>

        <!-- Roof AC -->
        <rect x="78" y="-8" width="110" height="11" rx="5" fill="#0d6970"/>

        <!-- Main Bus Shell -->
        <path d="M14 6 L256 6 Q282 6 290 34 L296 96 Q296 112 280 112 L16 112 Q0 112 0 96 L0 22 Q0 6 14 6 Z" fill="url(#busBodyGrad)"/>

        <!-- Pink & Yellow Flowing Wave Stripe -->
        <path d="M0 78 Q92 92 158 64 Q224 38 293 64 L296 96 Q296 112 280 112 L16 112 Q0 112 0 96 Z" fill="#ff4f86"/>
        <path d="M0 72 Q92 86 158 58 Q224 32 293 58 L294 67 Q224 41 158 67 Q92 95 0 81 Z" fill="#ffcf2e"/>

        <!-- Windows Row -->
        <rect x="14" y="16" width="234" height="38" rx="8" fill="#083238"/>
        <!-- Windshield -->
        <path d="M256 16 L278 16 Q286 18 290 38 L292 54 L256 54 Z" fill="#083238"/>

        <!-- Waving Passengers inside Windows -->
        <g>
          <!-- Passenger 1 -->
          <circle cx="38" cy="36" r="7" fill="#f3b68d"/>
          <path d="M28 54 Q38 42 48 54 Z" fill="#ff4f86"/>
          <line x1="45" y1="44" x2="51" y2="28" stroke="#f3b68d" stroke-width="3.5" stroke-linecap="round" class="bus-arm"/>
          <!-- Passenger 2 -->
          <circle cx="84" cy="37" r="7" fill="#d9976c"/>
          <path d="M74 54 Q84 43 94 54 Z" fill="#ffcf2e"/>
          <!-- Passenger 3 with mic -->
          <circle cx="132" cy="35" r="7" fill="#f7c8a0"/>
          <path d="M122 54 Q132 42 142 54 Z" fill="#14b8ae"/>
          <line x1="140" y1="45" x2="147" y2="30" stroke="#f7c8a0" stroke-width="3.5" stroke-linecap="round" class="bus-arm"/>
          <!-- Passenger 4 -->
          <circle cx="182" cy="37" r="7" fill="#c9845b"/>
          <path d="M172 54 Q182 43 192 54 Z" fill="#ff7aa8"/>
          <!-- Passenger 5 -->
          <circle cx="226" cy="36" r="7" fill="#f3b68d"/>
          <path d="M216 54 Q226 43 236 54 Z" fill="#ffcf2e"/>
          <line x1="234" y1="44" x2="241" y2="28" stroke="#f3b68d" stroke-width="3.5" stroke-linecap="round" class="bus-arm"/>
        </g>

        <!-- Window Pillars -->
        <rect x="62" y="16" width="5" height="38" fill="#14b8ae"/>
        <rect x="110" y="16" width="5" height="38" fill="#14b8ae"/>
        <rect x="158" y="16" width="5" height="38" fill="#14b8ae"/>
        <rect x="204" y="16" width="5" height="38" fill="#14b8ae"/>

        <!-- Door -->
        <rect x="234" y="60" width="18" height="48" rx="3" fill="#09383e" stroke="#14b8ae" stroke-width="2"/>

        <!-- Headlight -->
        <rect x="284" y="84" width="12" height="10" rx="4" fill="#fff4c4"/>
        ${mode === 'night' ? '<polygon points="296,84 420,66 420,126 296,94" fill="#fff4c4" opacity="0.22"/>' : ''}

        <!-- Bus Label -->
        <text x="16" y="70" fill="#f2fbf8" font-family="Noto Sans Thai, sans-serif" font-size="15" font-weight="800">${label}</text>

        <!-- Wheels -->
        <g transform="translate(64, 112)">
          <circle r="20" fill="#182226"/>
          <g class="bus-wheel-spin">
            <circle r="11" fill="#dbe9e6"/>
            <line x1="-10" y1="0" x2="10" y2="0" stroke="#182226" stroke-width="2.5"/>
            <line x1="0" y1="-10" x2="0" y2="10" stroke="#182226" stroke-width="2.5"/>
            <circle r="4" fill="#ff4f86"/>
          </g>
        </g>
        <g transform="translate(216, 112)">
          <circle r="20" fill="#182226"/>
          <g class="bus-wheel-spin">
            <circle r="11" fill="#dbe9e6"/>
            <line x1="-10" y1="0" x2="10" y2="0" stroke="#182226" stroke-width="2.5"/>
            <line x1="0" y1="-10" x2="0" y2="10" stroke="#182226" stroke-width="2.5"/>
            <circle r="4" fill="#ff4f86"/>
          </g>
        </g>
      </g>
    </svg>
  </div>`;

  container.innerHTML = svg;
};
