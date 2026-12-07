/**
 * Application Controller: Bidirectional 3D <-> Dictionary Sync,
 * Configuration Matrix, Driving Log, Audit Matrix, and Active Recall Quiz Mode.
 */

(function () {
  const STORAGE_KEY = 'pile_cad_mastered_v1';

  let masteredIds = new Set();
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
    if (Array.isArray(saved)) masteredIds = new Set(saved);
  } catch (e) {}

  let activeCategory = 'ALL';
  let searchQuery = '';
  let studyFilter = 'ALL'; // ALL | UNMASTERED | MASTERED
  let selectedTermId = 'diesel-hammer';
  let drivingLogEntries = [
    { time: '08:14:02', loc: 'PIER-2 / BENT-A / P-04', hammer: 'DIESEL (OPEN)', depth: '8.0 ft', blows: 0, set: '0.72 in', rate: '17/ft', note: 'INITIAL STAB & PLUMB CHECK' }
  ];

  // Quiz state
  let quizActive = false;
  let quizCurrent = null;
  let quizStreak = 0;
  let quizLocked = false;

  // DOM Elements
  const canvasWrap = document.getElementById('cad-canvas-container');
  const pinsLayer = document.getElementById('pins-layer');
  const tooltipEl = document.getElementById('hover-tooltip');
  const sidebarEl = document.getElementById('sidebar-pane');
  const glossaryListEl = document.getElementById('glossary-list');
  const detailCardEl = document.getElementById('detail-card');
  const searchInputEl = document.getElementById('dict-search');
  const filterTabsEl = document.getElementById('filter-tabs');
  const masteryTextEl = document.getElementById('mastery-text');
  const masteryFillEl = document.getElementById('mastery-fill');

  // Instantiate 3D CAD Scene
  const cad = new PileDrivingCADScene(canvasWrap, pinsLayer, tooltipEl, {
    onSelectTarget: (targetName, defaultTermId) => {
      if (quizActive) return;
      const candidates = window.MESH_TO_TERMS[targetName] || [];
      const chosenId = defaultTermId || candidates[0];
      if (chosenId) {
        selectTerm(chosenId, { from3D: true });
      }
    },
    onStatusUpdate: (tel) => updateTelemetryUI(tel),
    onBlowRecorded: (tel) => {
      updateTelemetryUI(tel);
      recordDrivingLog(tel);
    },
    onPhenomenonEnd: () => {
      document.querySelectorAll('.phenom-btn').forEach((b) => b.classList.remove('active'));
      updateTelemetryUI(cad.getTelemetry());
    }
  });

  function saveMastered() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(Array.from(masteredIds)));
    } catch (e) {}
    updateMasteryUI();
  }

  function updateMasteryUI() {
    const total = window.DICTIONARY_DATA.length;
    const count = masteredIds.size;
    masteryTextEl.textContent = `${count} / ${total} MASTERED`;
    masteryFillEl.style.width = `${Math.round((count / total) * 100)}%`;
  }

  function syncControlsFromState() {
    const s = cad.state;

    // Top bar toggles
    document.getElementById('btn-cutaway').classList.toggle('active', s.cutaway);
    document.getElementById('btn-xray').classList.toggle('active-cyan', s.xray);
    document.getElementById('btn-pins').classList.toggle('active', s.showPins);
    document.getElementById('btn-vectors').classList.toggle('active-cyan', s.showVectors);
    document.getElementById('btn-quiz').classList.toggle('active', s.quizMode);

    // Hammer buttons
    document.querySelectorAll('[data-hammer]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.hammer === s.hammerType);
    });

    // Atomization row visibility & state
    const atomGroup = document.getElementById('atomization-group');
    atomGroup.style.display = s.hammerType.includes('diesel') ? 'block' : 'none';
    document.querySelectorAll('[data-atom]').forEach((btn) => {
      btn.classList.toggle('active-cyan', btn.dataset.atom === s.atomization);
    });

    // Leads buttons
    document.querySelectorAll('[data-leads]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.leads === s.leadsType);
    });

    // Pile buttons
    document.querySelectorAll('[data-pile]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.pile === s.pileType);
    });

    // Sliders & toggles
    document.getElementById('slider-explode').value = Math.round(s.explode * 100);
    document.getElementById('val-explode').textContent = `${Math.round(s.explode * 100)}%`;

    document.getElementById('slider-batter').value = s.batterAngle;
    document.getElementById('val-batter').textContent = s.batterAngle === 0 ? '0° PLUMB' : `${s.batterAngle}° BATTER`;

    document.getElementById('slider-cor').value = Math.round(s.cor * 100);
    document.getElementById('val-cor').textContent = s.cor.toFixed(2);

    document.getElementById('tog-eccentric').classList.toggle('active', s.eccentric);
    document.getElementById('tog-follower').classList.toggle('active-cyan', s.follower);
    document.getElementById('tog-testpile').classList.toggle('active', s.testPile);

    const contBtn = document.getElementById('btn-continuous');
    contBtn.classList.toggle('running', s.continuousDrive);
    const fullSpan = contBtn.querySelector('.txt-full');
    const shortSpan = contBtn.querySelector('.txt-short');
    if (fullSpan) fullSpan.textContent = s.continuousDrive ? '❚❚ PAUSE DRIVE' : '⟳ AUTO DRIVE';
    if (shortSpan) shortSpan.textContent = s.continuousDrive ? '❚❚ PAUSE' : '⟳ DRIVE';
  }

  function updateTelemetryUI(tel) {
    document.getElementById('tel-depth').textContent = `-${tel.depthFt} FT`;
    document.getElementById('tel-blows').textContent = String(tel.blowCount).padStart(3, '0');
    document.getElementById('tel-set').textContent = `${tel.setInches} IN`;
    document.getElementById('tel-blowct').textContent = `${tel.blowsPerFt} / FT`;
    document.getElementById('tel-vel').textContent = `${tel.velocityFps} FT/S`;
    document.getElementById('tel-energy').textContent = `${tel.energyKipFt} K-FT`;
    document.getElementById('tel-eff').textContent = `${tel.efficiency}%`;
    document.getElementById('tel-bpm').textContent = `${tel.bpm} BPM`;
    document.getElementById('tel-inlet').textContent = `${tel.inletPSI} PSI`;
    document.getElementById('tel-bounce').textContent = tel.bouncePSI ? `${tel.bouncePSI} PSI` : 'N/A (OPEN)';
    document.getElementById('tel-capr').textContent = `${tel.capacityR} T (2R:${tel.capacityR * 2}T)`;
    document.getElementById('tel-ult').textContent = `${tel.ultimateCap} T`;

    const bar = document.getElementById('tel-status-bar');
    const txt = document.getElementById('tel-status-text');
    const modeTag = document.getElementById('tel-mode-tag');

    modeTag.textContent = cad.state.hammerType.toUpperCase().replace('_', '-');

    if (tel.refusalAlert) {
      bar.classList.add('alert');
      txt.textContent = tel.phenomenon === 'overdriving'
        ? 'ALERT: OVERDRIVING DAMAGE AT PILE HEAD'
        : 'ALERT: PRACTICAL REFUSAL (< 1/20 IN/BLOW)';
    } else if (tel.phenomenon) {
      bar.classList.remove('alert');
      txt.textContent = `PLAYBACK: ${tel.phenomenon.toUpperCase()}`;
    } else {
      bar.classList.remove('alert');
      txt.textContent = 'STATUS: READY / NORMAL STANDBY';
    }
  }

  function recordDrivingLog(tel) {
    const now = new Date();
    const ts = now.toTimeString().slice(0, 8);
    let note = 'NORMAL DRIVING';
    if (tel.refusalAlert) note = 'REFUSAL REACHED';
    else if (cad.state.eccentric) note = 'ECCENTRIC LOAD FLAG';
    else if (cad.state.batterAngle > 0) note = `BATTER ${cad.state.batterAngle}°`;

    drivingLogEntries.unshift({
      time: ts,
      loc: 'PIER-2 / BENT-A / P-04',
      hammer: cad.state.hammerType.toUpperCase().replace('_', ' '),
      depth: `${tel.depthFt} ft`,
      blows: tel.blowCount,
      set: `${tel.setInches} in`,
      rate: `${tel.blowsPerFt}/ft`,
      note
    });
    if (drivingLogEntries.length > 60) drivingLogEntries.pop();
    renderDrivingLogTable();
  }

  function renderDrivingLogTable() {
    const tbody = document.getElementById('driving-log-tbody');
    tbody.innerHTML = drivingLogEntries.map((row) => `
      <tr>
        <td>${row.time}</td>
        <td>${row.loc}</td>
        <td>${row.hammer}</td>
        <td>${row.depth}</td>
        <td>${row.blows}</td>
        <td>${row.set}</td>
        <td>${row.rate}</td>
        <td>${row.note}</td>
      </tr>
    `).join('');
  }

  function renderCategoryTabs() {
    const cats = [{ id: 'ALL', short: 'ALL (103)' }, ...Object.values(window.DICT_CATEGORIES)];
    filterTabsEl.innerHTML = cats.map((c) => `
      <button class="filter-tab ${activeCategory === c.id ? 'active' : ''}" data-cat="${c.id}">
        ${c.short}
      </button>
    `).join('');

    filterTabsEl.querySelectorAll('.filter-tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeCategory = btn.dataset.cat;
        renderCategoryTabs();
        renderGlossaryList();
      });
    });
  }

  function getFilteredTerms() {
    const q = searchQuery.trim().toLowerCase();
    return window.DICTIONARY_DATA.filter((item) => {
      if (activeCategory !== 'ALL' && item.category !== activeCategory) return false;
      if (studyFilter === 'MASTERED' && !masteredIds.has(item.id)) return false;
      if (studyFilter === 'UNMASTERED' && masteredIds.has(item.id)) return false;
      if (!q) return true;
      return (
        item.term.toLowerCase().includes(q) ||
        item.definition.toLowerCase().includes(q) ||
        item.aliases.some((a) => a.toLowerCase().includes(q)) ||
        String(item.index).includes(q)
      );
    });
  }

  function renderGlossaryList() {
    const items = getFilteredTerms();
    document.getElementById('filtered-count').textContent = `${items.length} SHOWN`;

    if (items.length === 0) {
      glossaryListEl.innerHTML = `<div style="padding:16px;font-family:var(--font-mono);color:var(--text-muted);">NO MATCHING TERMS FOUND.</div>`;
      return;
    }

    glossaryListEl.innerHTML = items.map((item) => {
      const idxStr = String(item.index).padStart(3, '0');
      const isActive = item.id === selectedTermId;
      const isDone = masteredIds.has(item.id);
      const aliasPreview = item.aliases.length ? `AKA: ${item.aliases.slice(0, 2).join(', ')}` : item.bindingType;
      return `
        <div class="glossary-item ${isActive ? 'active' : ''}" data-term-id="${item.id}">
          <div class="glossary-item-top">
            <div class="glossary-item-name">
              <span class="glossary-item-idx">[${idxStr}]</span>${item.term}
            </div>
            <span class="mastered-dot ${isDone ? 'done' : ''}">${isDone ? 'OK' : '—'}</span>
          </div>
          <div class="glossary-item-sub">${aliasPreview} // ${item.definition.replace(/\n/g, ' ')}</div>
        </div>
      `;
    }).join('');

    glossaryListEl.querySelectorAll('.glossary-item').forEach((el) => {
      el.addEventListener('click', () => selectTerm(el.dataset.termId, { from3D: false }));
    });
  }

  function renderDetailCard(item) {
    if (!item) return;
    const idxStr = String(item.index).padStart(3, '0');
    const cat = window.DICT_CATEGORIES[item.category];
    const isDone = masteredIds.has(item.id);

    const aliasesHtml = item.aliases.length
      ? `<div class="detail-aliases">${item.aliases.map((a) => `<span class="alias-tag">AKA: ${a}</span>`).join('')}</div>`
      : '';

    const xrefsHtml = item.crossRefs && item.crossRefs.length
      ? `<div class="detail-xrefs">${item.crossRefs.map((refId) => {
          const refItem = window.DICTIONARY_DATA.find((d) => d.id === refId);
          return refItem ? `<button class="xref-btn" data-xref="${refId}">→ ${refItem.term}</button>` : '';
        }).join('')}</div>`
      : '';

    detailCardEl.innerHTML = `
      <div class="detail-meta">
        <div>
          <span class="badge idx">[${idxStr}]</span>
          <span class="badge">${cat ? cat.short : item.category}</span>
        </div>
        <span class="badge bind">${item.bindingType}</span>
      </div>
      <h2 class="detail-term">${item.term}</h2>
      ${aliasesHtml}
      <p class="detail-def">${item.definition}</p>
      ${xrefsHtml}
      <div class="detail-actions">
        <button class="detail-btn" id="btn-refocus-3d">⌖ FOCUS / ANIMATE IN 3D</button>
        <button class="detail-btn ${isDone ? 'mastered' : ''}" id="btn-toggle-master">
          ${isDone ? '✓ MASTERED' : 'MARK MASTERED'}
        </button>
      </div>
    `;

    detailCardEl.querySelectorAll('.xref-btn').forEach((btn) => {
      btn.addEventListener('click', () => selectTerm(btn.dataset.xref, { from3D: false }));
    });

    document.getElementById('btn-refocus-3d').addEventListener('click', () => {
      executeTerm3DAction(item);
    });

    document.getElementById('btn-toggle-master').addEventListener('click', () => {
      if (masteredIds.has(item.id)) masteredIds.delete(item.id);
      else masteredIds.add(item.id);
      saveMastered();
      renderDetailCard(item);
      renderGlossaryList();
    });
  }

  function executeTerm3DAction(item) {
    const act = item.action || {};
    const patch = {};

    if (act.hammerType !== undefined) patch.hammerType = act.hammerType;
    if (act.atomization !== undefined) patch.atomization = act.atomization;
    if (act.leadsType !== undefined) patch.leadsType = act.leadsType;
    if (act.pileType !== undefined) patch.pileType = act.pileType;
    if (act.batterAngle !== undefined) patch.batterAngle = act.batterAngle;
    if (act.cutaway !== undefined) patch.cutaway = act.cutaway;
    if (act.eccentric !== undefined) patch.eccentric = act.eccentric;
    if (act.follower !== undefined) patch.follower = act.follower;
    if (act.testPile !== undefined) patch.testPile = act.testPile;
    if (act.showVectors !== undefined) patch.showVectors = act.showVectors;
    if (act.continuousDrive !== undefined) patch.continuousDrive = act.continuousDrive;
    if (act.ensureExplode !== undefined && cad.state.explode < act.ensureExplode) {
      patch.explode = act.ensureExplode;
    }

    if (Object.keys(patch).length > 0) {
      cad.setState(patch);
      syncControlsFromState();
    }

    if (act.focusMesh) {
      cad.focusTarget(act.focusMesh, item.id);
    }
    if (act.playPhenomenon) {
      cad.triggerPhenomenon(act.playPhenomenon);
      document.querySelectorAll('.phenom-btn').forEach((b) => {
        b.classList.toggle('active', b.dataset.phenom === act.playPhenomenon);
      });
    }
    if (act.openLogModal) {
      openModal('modal-log');
    }
  }

  function selectTerm(termId, opts = {}) {
    const item = window.DICTIONARY_DATA.find((d) => d.id === termId);
    if (!item) return;

    selectedTermId = termId;
    renderDetailCard(item);
    renderGlossaryList();

    // Ensure sidebar visible if clicked from 3D
    if (opts.from3D && sidebarEl.classList.contains('collapsed')) {
      sidebarEl.classList.remove('collapsed');
      document.getElementById('btn-toggle-sidebar').textContent = 'SIDEBAR ▸';
      document.getElementById('btn-mobile-sidebar').textContent = '3D FULL ▾';
      setTimeout(() => cad._onResize(), 30);
    }

    // Scroll active item into view in sidebar
    const activeRow = glossaryListEl.querySelector(`.glossary-item[data-term-id="${termId}"]`);
    if (activeRow) activeRow.scrollIntoView({ block: 'nearest', behavior: 'smooth' });

    executeTerm3DAction(item);
  }

  // ============================================================================
  // ACTIVE RECALL QUIZ ENGINE
  // ============================================================================
  const PHENOM_QUIZ_ITEMS = [
    { id: 'rebound', phenom: 'rebound', prompt: 'Observe the upward movement of the pile head immediately following the blow. Identify this phenomenon:' },
    { id: 'bouncing', phenom: 'bouncing', prompt: 'Strong pile rebound after temporary penetration with cylinder uplift and unstable oscillation. Identify:' },
    { id: 'racking-hammer', phenom: 'rackingHammer', prompt: 'Severe bouncing and shuddering of the hammer casing during driving operations. Identify:' },
    { id: 'assembly-drop', phenom: 'assemblyDrop', prompt: 'Observe the hammer assembly impacting the helmet when the pile rebounds. Identify:' },
    { id: 'cylinder-lift', phenom: 'cylinderLift', prompt: 'Motive fluid force overcomes casing weight, causing the cylinder to lift/float. Identify:' },
    { id: 'preignition', phenom: 'preignition', prompt: 'Diesel combustion occurs mid-downstroke PRIOR to impact on the anvil. Identify:' },
    { id: 'combustion-delay', phenom: 'combustionDelay', prompt: 'Notice the time lag between ram-anvil impact and fuel ignition in this impact-atomization diesel hammer. Identify:' },
    { id: 'elastic-shortening', phenom: 'elasticShortening', prompt: 'Temporary axial length reduction of the pile shaft under load. Identify:' },
    { id: 'refusal', phenom: 'refusal', prompt: 'Penetration per blow drops below specified threshold (e.g., < 1/20 inch) at bearing stratum. Identify:' },
    { id: 'overdriving', phenom: 'overdriving', prompt: 'Continued pounding after penetration stops, damaging the pile head. Identify:' },
    { id: 'preadmission', phenom: 'preadmission', prompt: 'Early opening of the inlet valve allowing pressure buildup before ram impact. Identify:' }
  ];

  const MESH_QUIZ_IDS = [
    'adapter', 'anvil', 'brace', 'hammer-cushion', 'pile-cushion', 'follower',
    'grade', 'guides', 'helmet', 'inlet-port', 'line-oiler', 'needle-gauge',
    'pile-gate', 'pile-monkey', 'pile-head', 'pile-skin', 'pile-toe', 'ram',
    'ram-point', 'saximeter', 'stabbing-point-leads', 'trip', 'bounce-chamber-pressure',
    'inspector-pile', 'driving-log', 'leads'
  ];

  function toggleQuizMode(forceState) {
    quizActive = typeof forceState === 'boolean' ? forceState : !quizActive;
    cad.setState({ quizMode: quizActive });
    syncControlsFromState();

    const overlay = document.getElementById('quiz-overlay');
    overlay.classList.toggle('visible', quizActive);

    if (quizActive) {
      document.getElementById('config-hud').classList.remove('mobile-open');
      document.getElementById('telemetry-hud').classList.remove('mobile-open');
      document.getElementById('mob-btn-config').classList.remove('active');
      document.getElementById('mob-btn-telemetry').classList.remove('active');
      nextQuizQuestion();
    } else {
      cad.highlightQuizTarget(null);
      selectTerm(selectedTermId, { from3D: false });
    }
  }

  function nextQuizQuestion() {
    quizLocked = false;
    document.getElementById('quiz-feedback').textContent = 'SELECT THE MATCHING TERM';

    const usePhenom = Math.random() < 0.38;
    let answerItem;
    let promptText = '';

    if (usePhenom) {
      const q = PHENOM_QUIZ_ITEMS[Math.floor(Math.random() * PHENOM_QUIZ_ITEMS.length)];
      answerItem = window.DICTIONARY_DATA.find((d) => d.id === q.id);
      promptText = q.prompt;
      cad.setState({
        hammerType: (q.phenom === 'preignition' || q.phenom === 'combustionDelay') ? 'diesel_open' : 'double_acting',
        cutaway: true
      });
      cad.highlightQuizTarget(null);
      cad.focusTarget(answerItem.bindingTarget, null);
      cad.triggerPhenomenon(q.phenom);
    } else {
      const tid = MESH_QUIZ_IDS[Math.floor(Math.random() * MESH_QUIZ_IDS.length)];
      answerItem = window.DICTIONARY_DATA.find((d) => d.id === tid);
      promptText = 'IDENTIFY THE HIGHLIGHTED YELLOW 3D COMPONENT / ZONE IN THE CAD VIEWPORT:';
      // Ensure component is visible in current config
      const act = answerItem.action || {};
      const patch = { cutaway: true };
      if (act.hammerType) patch.hammerType = act.hammerType;
      if (act.leadsType) patch.leadsType = act.leadsType;
      if (act.follower) patch.follower = true;
      if (act.ensureExplode) patch.explode = Math.max(cad.state.explode, act.ensureExplode);
      cad.setState(patch);
      cad.highlightQuizTarget(answerItem.bindingTarget);
    }

    // Pick 3 distractors
    const pool = window.DICTIONARY_DATA.filter((d) => d.id !== answerItem.id);
    const distractors = [];
    while (distractors.length < 3 && pool.length > 0) {
      const idx = Math.floor(Math.random() * pool.length);
      distractors.push(pool.splice(idx, 1)[0]);
    }
    const options = [answerItem, ...distractors].sort(() => Math.random() - 0.5);

    quizCurrent = { answerItem, options };
    document.getElementById('quiz-prompt').textContent = promptText;
    document.getElementById('quiz-streak').textContent = `STREAK: ${quizStreak}`;

    const optsEl = document.getElementById('quiz-options');
    optsEl.innerHTML = options.map((opt) => `
      <button class="quiz-opt-btn" data-opt-id="${opt.id}">
        [${String(opt.index).padStart(3, '0')}] ${opt.term}
      </button>
    `).join('');

    optsEl.querySelectorAll('.quiz-opt-btn').forEach((btn) => {
      btn.addEventListener('click', () => handleQuizAnswer(btn));
    });
  }

  function handleQuizAnswer(btn) {
    if (quizLocked || !quizCurrent) return;
    quizLocked = true;
    const pickedId = btn.dataset.optId;
    const correctId = quizCurrent.answerItem.id;

    document.querySelectorAll('.quiz-opt-btn').forEach((b) => {
      b.disabled = true;
      if (b.dataset.optId === correctId) b.classList.add('correct');
      else if (b === btn) b.classList.add('wrong');
    });

    if (pickedId === correctId) {
      quizStreak += 1;
      masteredIds.add(correctId);
      saveMastered();
      renderGlossaryList();
      document.getElementById('quiz-feedback').textContent = `CORRECT! [${quizCurrent.answerItem.term}] MARKED MASTERED.`;
    } else {
      quizStreak = 0;
      document.getElementById('quiz-feedback').textContent = `INCORRECT — ANSWER: ${quizCurrent.answerItem.term}`;
    }
    document.getElementById('quiz-streak').textContent = `STREAK: ${quizStreak}`;
  }

  // ============================================================================
  // MODALS (AUDIT MATRIX & DRIVING LOG)
  // ============================================================================
  function openModal(id) {
    if (id === 'modal-audit') renderAuditMatrix();
    if (id === 'modal-log') renderDrivingLogTable();
    document.getElementById(id).classList.add('visible');
  }

  function closeModal(id) {
    document.getElementById(id).classList.remove('visible');
  }

  function renderAuditMatrix() {
    const tbody = document.getElementById('audit-tbody');
    tbody.innerHTML = window.DICTIONARY_DATA.map((d) => {
      const idx = String(d.index).padStart(3, '0');
      const aliases = d.aliases.length ? d.aliases.join(', ') : '—';
      return `
        <tr style="cursor:pointer" data-audit-id="${d.id}">
          <td>[${idx}]</td>
          <td><strong>${d.term}</strong></td>
          <td>${aliases}</td>
          <td>${d.bindingType}</td>
          <td><code>${d.bindingTarget}</code></td>
          <td style="color:var(--accent-green);font-weight:700;">MAPPED ✓</td>
        </tr>
      `;
    }).join('');

    tbody.querySelectorAll('tr').forEach((tr) => {
      tr.addEventListener('click', () => {
        closeModal('modal-audit');
        selectTerm(tr.dataset.auditId, { from3D: false });
      });
    });
  }

  // ============================================================================
  // WIRE ALL DOM EVENTS
  // ============================================================================
  function bindEvents() {
    // Top bar
    document.getElementById('btn-cutaway').addEventListener('click', () => {
      cad.setState({ cutaway: !cad.state.cutaway });
      syncControlsFromState();
    });
    document.getElementById('btn-xray').addEventListener('click', () => {
      cad.setState({ xray: !cad.state.xray });
      syncControlsFromState();
    });
    document.getElementById('btn-pins').addEventListener('click', () => {
      cad.setState({ showPins: !cad.state.showPins });
      syncControlsFromState();
    });
    document.getElementById('btn-vectors').addEventListener('click', () => {
      cad.setState({ showVectors: !cad.state.showVectors });
      syncControlsFromState();
    });
    document.getElementById('btn-quiz').addEventListener('click', () => toggleQuizMode());
    document.getElementById('btn-log-modal').addEventListener('click', () => openModal('modal-log'));
    document.getElementById('btn-audit-modal').addEventListener('click', () => openModal('modal-audit'));

    document.getElementById('btn-toggle-sidebar').addEventListener('click', () => {
      sidebarEl.classList.toggle('collapsed');
      const collapsed = sidebarEl.classList.contains('collapsed');
      document.getElementById('btn-toggle-sidebar').textContent = collapsed ? '◂ GLOSSARY' : 'SIDEBAR ▸';
      setTimeout(() => cad._onResize(), 30);
    });

    // Mobile Top Menu & Mobile Glossary Toggle
    const topControls = document.getElementById('top-controls');
    const mobileMenuBtn = document.getElementById('btn-mobile-menu');
    const mobileSidebarBtn = document.getElementById('btn-mobile-sidebar');

    mobileMenuBtn.addEventListener('click', () => {
      const open = !topControls.classList.contains('mobile-menu-open');
      topControls.classList.toggle('mobile-menu-open', open);
      mobileMenuBtn.classList.toggle('active', open);
    });

    topControls.querySelectorAll('.cmd-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (window.innerWidth <= 768) {
          topControls.classList.remove('mobile-menu-open');
          mobileMenuBtn.classList.remove('active');
        }
      });
    });

    mobileSidebarBtn.addEventListener('click', () => {
      sidebarEl.classList.toggle('collapsed');
      const collapsed = sidebarEl.classList.contains('collapsed');
      mobileSidebarBtn.textContent = collapsed ? 'GLOSSARY ▴' : '3D FULL ▾';
      setTimeout(() => cad._onResize(), 30);
    });

    const toggleDefBtn = document.getElementById('btn-toggle-def');
    toggleDefBtn.addEventListener('click', () => {
      const hidden = detailCardEl.classList.toggle('mobile-collapsed');
      toggleDefBtn.textContent = hidden ? 'DEF ▸' : 'DEF ▾';
    });

    // Config HUD collapse (or close drawer on mobile)
    document.getElementById('btn-collapse-config').addEventListener('click', () => {
      const hud = document.getElementById('config-hud');
      if (window.innerWidth <= 768) {
        hud.classList.remove('mobile-open');
        document.getElementById('mob-btn-config').classList.remove('active');
        return;
      }
      hud.classList.toggle('collapsed');
      document.getElementById('btn-collapse-config').textContent = hud.classList.contains('collapsed') ? '+' : '−';
    });

    // Mobile HUD Quick-Toggle Bar
    const configHud = document.getElementById('config-hud');
    const telHud = document.getElementById('telemetry-hud');
    const mobBtnConfig = document.getElementById('mob-btn-config');
    const mobBtnTel = document.getElementById('mob-btn-telemetry');

    mobBtnConfig.addEventListener('click', () => {
      const willOpen = !configHud.classList.contains('mobile-open');
      configHud.classList.toggle('mobile-open', willOpen);
      mobBtnConfig.classList.toggle('active', willOpen);
      if (willOpen) {
        telHud.classList.remove('mobile-open');
        mobBtnTel.classList.remove('active');
      }
    });

    mobBtnTel.addEventListener('click', () => {
      const willOpen = !telHud.classList.contains('mobile-open');
      telHud.classList.toggle('mobile-open', willOpen);
      mobBtnTel.classList.toggle('active', willOpen);
      if (willOpen) {
        configHud.classList.remove('mobile-open');
        mobBtnConfig.classList.remove('active');
      }
    });

    document.getElementById('btn-close-telemetry').addEventListener('click', () => {
      telHud.classList.remove('mobile-open');
      mobBtnTel.classList.remove('active');
    });

    document.getElementById('mob-btn-resetcam').addEventListener('click', () => {
      cad.resetView();
    });

    // Hammer Type
    document.querySelectorAll('[data-hammer]').forEach((btn) => {
      btn.addEventListener('click', () => {
        cad.setState({ hammerType: btn.dataset.hammer });
        syncControlsFromState();
        updateTelemetryUI(cad.getTelemetry());
      });
    });

    // Atomization
    document.querySelectorAll('[data-atom]').forEach((btn) => {
      btn.addEventListener('click', () => {
        cad.setState({ atomization: btn.dataset.atom });
        syncControlsFromState();
      });
    });

    // Leads Type
    document.querySelectorAll('[data-leads]').forEach((btn) => {
      btn.addEventListener('click', () => {
        cad.setState({ leadsType: btn.dataset.leads });
        syncControlsFromState();
      });
    });

    // Pile Type
    document.querySelectorAll('[data-pile]').forEach((btn) => {
      btn.addEventListener('click', () => {
        cad.setState({ pileType: btn.dataset.pile });
        syncControlsFromState();
      });
    });

    // Sliders
    document.getElementById('slider-explode').addEventListener('input', (e) => {
      cad.setState({ explode: Number(e.target.value) / 100 });
      syncControlsFromState();
    });

    document.getElementById('slider-batter').addEventListener('input', (e) => {
      cad.setState({ batterAngle: Number(e.target.value) });
      syncControlsFromState();
    });

    document.getElementById('slider-cor').addEventListener('input', (e) => {
      cad.setState({ cor: Number(e.target.value) / 100 });
      syncControlsFromState();
      updateTelemetryUI(cad.getTelemetry());
    });

    // Config toggles
    document.getElementById('tog-eccentric').addEventListener('click', () => {
      cad.setState({ eccentric: !cad.state.eccentric });
      syncControlsFromState();
    });
    document.getElementById('tog-follower').addEventListener('click', () => {
      cad.setState({ follower: !cad.state.follower });
      syncControlsFromState();
    });
    document.getElementById('tog-testpile').addEventListener('click', () => {
      cad.setState({ testPile: !cad.state.testPile });
      syncControlsFromState();
    });

    // Simulator Dock
    document.getElementById('btn-sim-blow').addEventListener('click', () => {
      cad.triggerPhenomenon('normalBlow');
    });
    document.getElementById('btn-continuous').addEventListener('click', () => {
      cad.setState({ continuousDrive: !cad.state.continuousDrive });
      syncControlsFromState();
    });
    document.getElementById('btn-reset-pile').addEventListener('click', () => {
      cad.setState({ continuousDrive: false });
      cad.resetPile();
      syncControlsFromState();
    });

    document.querySelectorAll('.phenom-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const ph = btn.dataset.phenom;
        if (ph === 'preignition' || ph === 'combustionDelay' || ph === 'atomizationImpact' || ph === 'compressionStroke') {
          if (!cad.state.hammerType.includes('diesel')) cad.setState({ hammerType: 'diesel_open', cutaway: true });
        } else if (ph === 'preadmission' || ph === 'cylinderLift' || ph === 'fluidPower') {
          if (cad.state.hammerType === 'drop') cad.setState({ hammerType: 'double_acting', cutaway: true });
        }
        syncControlsFromState();
        document.querySelectorAll('.phenom-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        cad.triggerPhenomenon(ph);
      });
    });

    // Search & Study filter
    searchInputEl.addEventListener('input', (e) => {
      searchQuery = e.target.value;
      renderGlossaryList();
    });
    document.getElementById('btn-study-filter').addEventListener('click', (e) => {
      const order = ['ALL', 'UNMASTERED', 'MASTERED'];
      studyFilter = order[(order.indexOf(studyFilter) + 1) % order.length];
      e.target.textContent = `FILTER: ${studyFilter}`;
      renderGlossaryList();
    });

    // Quiz buttons
    document.getElementById('quiz-next-btn').addEventListener('click', () => nextQuizQuestion());
    document.getElementById('quiz-close-btn').addEventListener('click', () => toggleQuizMode(false));

    // Modal close buttons
    document.querySelectorAll('[data-close-modal]').forEach((btn) => {
      btn.addEventListener('click', () => closeModal(btn.dataset.closeModal));
    });
  }

  // Boot
  bindEvents();
  renderCategoryTabs();
  updateMasteryUI();
  syncControlsFromState();
  updateTelemetryUI(cad.getTelemetry());
  renderDrivingLogTable();
  selectTerm('diesel-hammer', { from3D: false });
})();
