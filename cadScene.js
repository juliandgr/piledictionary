/**
 * Three.js Brutalist CAD/BIM Cutaway 3D Engine for Pile Driving Terminology
 * Parametric procedural geometries + crisp EdgesGeometry CAD linework + full simulation.
 */

class PileDrivingCADScene {
  constructor(container, pinsContainer, tooltipEl, callbacks) {
    this.container = container;
    this.pinsContainer = pinsContainer;
    this.tooltipEl = tooltipEl;
    this.callbacks = callbacks || {};

    this.state = {
      hammerType: 'diesel_open',   // drop | single_acting | double_acting | diesel_open | diesel_closed
      atomization: 'impact',       // impact | injection
      leadsType: 'fixed',          // fixed | semifixed | swinging | offshore
      pileType: 'hpile',           // hpile | pipe_closed | pipe_open | timber | step_tapered
      batterAngle: 0,              // 0..25 deg
      explode: 0,                  // 0..1
      cor: 0.72,                   // 0..1
      cutaway: true,
      xray: false,
      showPins: window.innerWidth > 768,
      showVectors: true,
      eccentric: false,
      follower: false,
      testPile: false,
      quizMode: false,
      continuousDrive: false
    };

    this.sim = {
      blowCount: 0,
      pilePenetration: 1.5, // meters/units below initial datum (starts partially embedded)
      ramOffset: 2.2,
      ramVelocity: 0,
      casingLift: 0,
      pileElasticOffset: 0,
      pileLengthScale: 1.0,
      cushionSquash: 0,
      activePhenomenon: null,
      phenomTime: 0,
      phenomDuration: 2.0,
      impactFlash: 0,
      combustionFlash: 0,
      preignitionFlash: 0,
      overdriveHeat: 0,
      refusalAlert: false,
      lastSetInches: 0.55,
      lastBlowsPerFt: 22,
      lastVelocityFps: 18.4,
      lastEnergyKipFt: 32.5,
      lastEfficiency: 84,
      lastBPM: 48,
      inletPSI: 110,
      bouncePSI: 165,
      capacityR: 120,
      ultimateCap: 240,
      driveTimer: 0
    };

    this.selectedTermId = null;
    this.highlightedTarget = null;
    this.quizTarget = null;

    this.meshRegistry = new Map();     // targetName -> { objects: [], pinAnchor: Object3D, label: string, defaultTermId: string }
    this.cadMeshes = [];             // all clickable meshes with userData.termTarget
    this.animatedOriginals = new Map();
    this.xrayTargets = [];
    this.particles = [];

    this.cameraAnim = null;
    this.clock = new THREE.Clock();
    this.raycaster = new THREE.Raycaster();
    this.pointer = new THREE.Vector2(-999, -999);

    this._initThree();
    this._buildEnvironment();
    this._buildSoilCutaway();
    this._buildRigAndPileSystem();
    this._buildVectorsAndOverlays();
    this._buildSiteInstrumentation();
    this._setupInteraction();
    this._applyConfiguration();
    this._animate();
  }

  _initThree() {
    const w = this.container.clientWidth || 800;
    const h = this.container.clientHeight || 600;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x0b0d10);
    this.scene.fog = new THREE.Fog(0x0b0d10, 38, 95);

    this.camera = new THREE.PerspectiveCamera(w < 600 ? 48 : 42, w / h, 0.1, 200);
    if (w < 600) {
      this.camera.position.set(17.5, 11.5, 21.5);
    } else {
      this.camera.position.set(13.5, 9.5, 16.5);
    }

    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setSize(w, h);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.sortObjects = true;
    this.container.appendChild(this.renderer.domElement);

    if (typeof ResizeObserver !== 'undefined') {
      this._resizeObserver = new ResizeObserver(() => this._onResize());
      this._resizeObserver.observe(this.container);
    }

    this.controls = new THREE.OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.target.set(0, 3.2, 0);
    this.controls.maxDistance = 55;
    this.controls.minDistance = 2.2;

    // Industrial CAD lighting
    const amb = new THREE.AmbientLight(0xd0d8e8, 0.72);
    this.scene.add(amb);

    const key = new THREE.DirectionalLight(0xffffff, 1.05);
    key.position.set(14, 24, 16);
    this.scene.add(key);

    const rim = new THREE.DirectionalLight(0x4ea8de, 0.45);
    rim.position.set(-16, 10, -14);
    this.scene.add(rim);

    const under = new THREE.DirectionalLight(0xff8844, 0.25);
    under.position.set(6, -12, 10);
    this.scene.add(under);

    // Shared materials
    this.mats = {
      steel: new THREE.MeshStandardMaterial({ color: 0x6c7582, metalness: 0.55, roughness: 0.42 }),
      steelDark: new THREE.MeshStandardMaterial({ color: 0x3b424d, metalness: 0.6, roughness: 0.45 }),
      casing: new THREE.MeshStandardMaterial({ color: 0x4f5866, metalness: 0.5, roughness: 0.4, side: THREE.DoubleSide }),
      casingXray: new THREE.MeshStandardMaterial({ color: 0x5c687a, transparent: true, opacity: 0.2, depthWrite: false, side: THREE.DoubleSide }),
      ramOrange: new THREE.MeshStandardMaterial({ color: 0xff6b1a, metalness: 0.35, roughness: 0.38, emissive: 0x220900 }),
      amber: new THREE.MeshStandardMaterial({ color: 0xffb000, metalness: 0.4, roughness: 0.35 }),
      cushionCyan: new THREE.MeshStandardMaterial({ color: 0x00e5ff, metalness: 0.15, roughness: 0.5, emissive: 0x002229 }),
      adapterYellow: new THREE.MeshStandardMaterial({ color: 0xffd000, metalness: 0.3, roughness: 0.4 }),
      timber: new THREE.MeshStandardMaterial({ color: 0x5c3a21, metalness: 0.05, roughness: 0.85 }),
      concrete: new THREE.MeshStandardMaterial({ color: 0x9aa2ad, metalness: 0.05, roughness: 0.9 }),
      mandrelSteel: new THREE.MeshStandardMaterial({ color: 0x2f6feb, metalness: 0.6, roughness: 0.35 }),
      alertRed: new THREE.MeshStandardMaterial({ color: 0xff3344, emissive: 0x550008, roughness: 0.3 }),
      green: new THREE.MeshStandardMaterial({ color: 0x00e676, emissive: 0x002b14, roughness: 0.3 }),
      highlight: new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xff6b1a, emissiveIntensity: 0.75, roughness: 0.25 }),
      quizHighlight: new THREE.MeshStandardMaterial({ color: 0xffd000, emissive: 0xffaa00, emissiveIntensity: 0.85, roughness: 0.2 })
    };

    window.addEventListener('resize', () => this._onResize());
  }

  _addCADMesh(parent, geo, mat, edgeColor = 0xc9d1d9, targetName = null) {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.userData.baseMaterial = mat;
    if (targetName) {
      mesh.userData.termTarget = targetName;
      this.cadMeshes.push(mesh);
      this._registerObject(targetName, mesh);
    }
    const edges = new THREE.EdgesGeometry(geo, 22);
    const line = new THREE.LineSegments(
      edges,
      new THREE.LineBasicMaterial({ color: edgeColor, transparent: true, opacity: 0.65 })
    );
    mesh.add(line);
    parent.add(mesh);
    return mesh;
  }

  _registerObject(targetName, obj, label = null, defaultTermId = null) {
    if (!this.meshRegistry.has(targetName)) {
      this.meshRegistry.set(targetName, {
        objects: [],
        pinAnchor: obj,
        label: label || targetName.toUpperCase(),
        defaultTermId: defaultTermId
      });
    }
    const entry = this.meshRegistry.get(targetName);
    entry.objects.push(obj);
    if (label) entry.label = label;
    if (defaultTermId) entry.defaultTermId = defaultTermId;
  }

  _createPinAnchor(parent, targetName, x, y, z, label, defaultTermId) {
    const anchor = new THREE.Object3D();
    anchor.position.set(x, y, z);
    parent.add(anchor);
    if (!this.meshRegistry.has(targetName)) {
      this.meshRegistry.set(targetName, { objects: [], pinAnchor: anchor, label, defaultTermId });
    } else {
      const entry = this.meshRegistry.get(targetName);
      entry.pinAnchor = anchor;
      entry.label = label;
      entry.defaultTermId = defaultTermId;
    }
    return anchor;
  }

  _buildEnvironment() {
    // Major & minor engineering grids at Grade (y = 0)
    const gridMajor = new THREE.GridHelper(32, 32, 0x2d3748, 0x1b222c);
    gridMajor.position.y = 0.01;
    this.scene.add(gridMajor);

    // Elevation datum ruler on left side
    const rulerGroup = new THREE.Group();
    rulerGroup.position.set(-4.2, 0, 0);
    const poleGeo = new THREE.BoxGeometry(0.06, 28, 0.06);
    this._addCADMesh(rulerGroup, poleGeo, this.mats.steelDark, 0x4b5563);
    rulerGroup.children[0].position.y = 4;

    for (let elev = -10; elev <= 18; elev += 2) {
      const tickGeo = new THREE.BoxGeometry(elev === 0 ? 0.8 : 0.35, 0.04, 0.04);
      const tickMat = elev === 0 ? this.mats.cushionCyan : this.mats.steel;
      const tick = this._addCADMesh(rulerGroup, tickGeo, tickMat, elev === 0 ? 0x00e5ff : 0x6b7280);
      tick.position.set(elev === 0 ? 0.4 : 0.18, elev, 0);
    }
    this.scene.add(rulerGroup);
  }

  _buildSoilCutaway() {
    this.soilGroup = new THREE.Group();
    this.scene.add(this.soilGroup);

    // Grade plane border & translucent slab at y = 0
    const gradeGeo = new THREE.BoxGeometry(11.5, 0.06, 11.5);
    const gradeMat = new THREE.MeshBasicMaterial({ color: 0x00e5ff, transparent: true, opacity: 0.09, depthWrite: false });
    this.gradePlaneMesh = this._addCADMesh(this.soilGroup, gradeGeo, gradeMat, 0x00e5ff, 'gradePlane');
    this.gradePlaneMesh.position.set(0, -0.03, 0);
    this._createPinAnchor(this.soilGroup, 'gradePlane', 3.8, 0.05, 3.8, 'GRADE [EL 0.0]', 'grade');

    // Cutaway soil strata (back + left L-shaped cutaway or full translucent blocks with crisp CAD edges)
    // Using 3 translucent geological strata with front-right cutaway notch so Pile Skin & Toe are unobstructed!
    const strata = [
      { yTop: -0.06, h: 3.4, color: 0x5c4a38, opacity: 0.24, label: 'FILL / CLAY' },
      { yTop: -3.46, h: 4.0, color: 0x7a653f, opacity: 0.22, label: 'SAND STRATUM' },
      { yTop: -7.46, h: 3.5, color: 0x3b4859, opacity: 0.34, label: 'BEARING ROCK / TILL' }
    ];

    strata.forEach((st, idx) => {
      // Back block (z: -5.5 to 0)
      const backGeo = new THREE.BoxGeometry(11.0, st.h, 5.5);
      const stMat = new THREE.MeshStandardMaterial({
        color: st.color,
        transparent: true,
        opacity: st.opacity,
        roughness: 0.9,
        depthWrite: false
      });
      const backMesh = this._addCADMesh(this.soilGroup, backGeo, stMat, 0x4b5563);
      backMesh.position.set(0, st.yTop - st.h / 2, -2.75);

      // Front-left block (x: -5.5 to 0, z: 0 to 5.5) -> leaves front-right (+x, +z) open 90° geological cutaway!
      const flGeo = new THREE.BoxGeometry(5.5, st.h, 5.5);
      const flMesh = this._addCADMesh(this.soilGroup, flGeo, stMat, 0x4b5563);
      flMesh.position.set(-2.75, st.yTop - st.h / 2, 2.75);

      if (idx === 2) {
        this.bearingStratumMat = stMat;
        this.bearingBackMesh = backMesh;
        this.bearingFlMesh = flMesh;
      }
    });

    // Driving Criteria target tip elevation plane at y = -8.2
    const critGeo = new THREE.BoxGeometry(7.2, 0.05, 7.2);
    const critMat = new THREE.MeshBasicMaterial({ color: 0x00e676, transparent: true, opacity: 0.16, depthWrite: false });
    this.drivingCriteriaMesh = this._addCADMesh(this.soilGroup, critGeo, critMat, 0x00e676, 'drivingCriteriaPlane');
    this.drivingCriteriaMesh.position.set(0, -8.2, 0);
    this._createPinAnchor(this.soilGroup, 'drivingCriteriaPlane', 2.6, -8.2, 1.5, 'DRIVING CRITERIA', 'driving-criteria');
  }

  _buildRigAndPileSystem() {
    // 1. Stationary Crane Base & Lattice Boom
    this.craneBaseGroup = new THREE.Group();
    this.scene.add(this.craneBaseGroup);

    const chassis = this._addCADMesh(this.craneBaseGroup, new THREE.BoxGeometry(3.4, 1.1, 4.4), this.mats.steelDark, 0x8b949e, 'pileDriverRig');
    chassis.position.set(0, 0.75, -6.8);
    // Tracks
    [-1.6, 1.6].forEach((tx) => {
      const track = this._addCADMesh(this.craneBaseGroup, new THREE.BoxGeometry(0.7, 0.75, 5.0), this.mats.steel, 0x8b949e, 'pileDriverRig');
      track.position.set(tx, 0.38, -6.8);
    });
    // Cab
    const cab = this._addCADMesh(this.craneBaseGroup, new THREE.BoxGeometry(2.0, 1.8, 2.2), this.mats.amber, 0xffe082, 'pileDriverRig');
    cab.position.set(-0.5, 2.2, -6.6);

    // Crane Boom extending from (-6.0, 1.8) up to (0, 16.5)
    this.boomGroup = new THREE.Group();
    const boomLen = 15.8;
    const boomMat = this.mats.steel;
    const boomCore = this._addCADMesh(this.boomGroup, new THREE.BoxGeometry(0.75, boomLen, 0.75), boomMat, 0xc9d1d9, 'pileDriverRig');
    boomCore.position.y = boomLen / 2;
    this.boomGroup.position.set(0, 1.6, -5.6);
    this.boomGroup.rotation.x = 0.35; // Tilts forward toward leads top
    this.craneBaseGroup.add(this.boomGroup);
    this._createPinAnchor(this.craneBaseGroup, 'pileDriverRig', 0, 2.6, -6.2, 'PILE DRIVER / RIG', 'pile-driver');

    // 2. Rig Tilt Group (pivots around (0,0,0) for Plumb vs Batter Angle)
    this.rigTiltGroup = new THREE.Group();
    this.scene.add(this.rigTiltGroup);

    // Leads Frame
    this.leadsGroup = new THREE.Group();
    this.rigTiltGroup.add(this.leadsGroup);

    const leadHeight = 16.5;
    [-0.95, 0.95].forEach((lx) => {
      // Main vertical lead box/channel rails
      const rail = this._addCADMesh(this.leadsGroup, new THREE.BoxGeometry(0.18, leadHeight, 0.24), this.mats.steel, 0xc9d1d9, 'leads');
      rail.position.set(lx, leadHeight / 2 + 0.2, 0);
      // Inner guide track for hammer
      const guideRail = this._addCADMesh(this.leadsGroup, new THREE.BoxGeometry(0.1, leadHeight - 0.6, 0.14), this.mats.amber, 0xffd000, 'guides');
      guideRail.position.set(lx * 0.85, leadHeight / 2 + 0.2, 0.16);
    });
    // Back cross-bracing ladder along leads
    for (let y = 1.0; y <= 16.0; y += 1.5) {
      const rung = this._addCADMesh(this.leadsGroup, new THREE.BoxGeometry(1.9, 0.1, 0.12), this.mats.steelDark, 0x8b949e, 'leads');
      rung.position.set(0, y, -0.35);
    }
    // Top head block
    const topHead = this._addCADMesh(this.leadsGroup, new THREE.BoxGeometry(2.2, 0.5, 0.7), this.mats.steelDark, 0xc9d1d9, 'leads');
    topHead.position.set(0, leadHeight + 0.35, -0.1);
    this._createPinAnchor(this.leadsGroup, 'leads', -1.25, 13.5, 0, 'LEADS', 'leads');
    this._createPinAnchor(this.leadsGroup, 'guides', 1.15, 11.2, 0.2, 'GUIDES / COLUMNS', 'guides');

    // Brace (Fixed / Semifixed Leads bottom brace / spotter / kicker / stinger)
    this.braceGroup = new THREE.Group();
    this.rigTiltGroup.add(this.braceGroup);
    const braceTube = this._addCADMesh(this.braceGroup, new THREE.CylinderGeometry(0.14, 0.16, 5.2, 8), this.mats.steel, 0xc9d1d9, 'brace');
    braceTube.rotation.x = Math.PI / 2;
    braceTube.position.set(0, 1.15, -2.6);
    const braceCollar = this._addCADMesh(this.braceGroup, new THREE.BoxGeometry(0.55, 0.45, 0.7), this.mats.amber, 0xffd000, 'brace');
    braceCollar.position.set(0, 1.15, -0.45);
    this._createPinAnchor(this.braceGroup, 'brace', 0, 1.5, -2.5, 'BRACE / SPOTTER', 'brace');

    // Stabbing Point (Swinging Leads bottom spikes)
    this.stabbingPointGroup = new THREE.Group();
    this.rigTiltGroup.add(this.stabbingPointGroup);
    [-0.95, 0.95].forEach((sx) => {
      const spike = this._addCADMesh(this.stabbingPointGroup, new THREE.ConeGeometry(0.16, 0.85, 4), this.mats.ramOrange, 0xffd000, 'stabbingPoint');
      spike.rotation.x = Math.PI;
      spike.position.set(sx, 0.05, 0);
    });
    this._createPinAnchor(this.stabbingPointGroup, 'stabbingPoint', 1.25, -0.1, 0.2, 'STABBING POINT', 'stabbing-point-leads');

    // Offshore Free-Riding Template at Grade
    this.offshoreTemplateGroup = new THREE.Group();
    this.rigTiltGroup.add(this.offshoreTemplateGroup);
    const tmplFrame = this._addCADMesh(this.offshoreTemplateGroup, new THREE.BoxGeometry(2.9, 0.35, 2.9), this.mats.steelDark, 0x00e5ff, 'offshoreTemplate');
    tmplFrame.position.set(0, 0.3, 0);
    // Template legs
    [[-1.3, -1.3], [1.3, -1.3], [-1.3, 1.3], [1.3, 1.3]].forEach(([tx, tz]) => {
      const leg = this._addCADMesh(this.offshoreTemplateGroup, new THREE.CylinderGeometry(0.1, 0.1, 2.6, 8), this.mats.steel, 0x8b949e, 'offshoreTemplate');
      leg.position.set(tx, -0.8, tz);
    });
    this._createPinAnchor(this.offshoreTemplateGroup, 'offshoreTemplate', 1.6, 0.5, 1.4, 'OFFSHORE TEMPLATE', 'leads-offshore');

    // Hanging Crane Load Line (for Swinging / Semifixed)
    this.hangCableMesh = this._addCADMesh(this.rigTiltGroup, new THREE.CylinderGeometry(0.035, 0.035, 4.5, 6), this.mats.steel, 0xffffff, 'leads');
    this.hangCableMesh.position.set(0, 18.8, -0.2);

    // Pile Gate (hinged jaws at base of leads)
    this.pileGateGroup = new THREE.Group();
    this.pileGateGroup.position.set(0, 1.55, 0);
    this.rigTiltGroup.add(this.pileGateGroup);
    [-0.55, 0.55].forEach((gx) => {
      const jaw = this._addCADMesh(this.pileGateGroup, new THREE.BoxGeometry(0.32, 0.28, 1.05), this.mats.steelDark, 0x00e5ff, 'pileGate');
      jaw.position.set(gx, 0, 0.1);
    });
    const gateBar = this._addCADMesh(this.pileGateGroup, new THREE.BoxGeometry(1.4, 0.22, 0.22), this.mats.amber, 0xffd000, 'pileGate');
    gateBar.position.set(0, 0, 0.65);
    this._createPinAnchor(this.pileGateGroup, 'pileGate', 1.1, 0, 0.65, 'PILE GATE', 'pile-gate');

    // Pile Monkey (mechanical grapple positioning arm)
    this.pileMonkeyGroup = new THREE.Group();
    this.pileMonkeyGroup.position.set(0, 2.75, 0);
    this.rigTiltGroup.add(this.pileMonkeyGroup);
    const monkeyArm = this._addCADMesh(this.pileMonkeyGroup, new THREE.BoxGeometry(0.24, 0.24, 1.2), this.mats.adapterYellow, 0xffffff, 'pileMonkey');
    monkeyArm.position.set(-0.65, 0, 0.3);
    const monkeyClamp = this._addCADMesh(this.pileMonkeyGroup, new THREE.TorusGeometry(0.46, 0.08, 6, 12, Math.PI * 1.4), this.mats.adapterYellow, 0xffffff, 'pileMonkey');
    monkeyClamp.rotation.x = Math.PI / 2;
    monkeyClamp.rotation.z = -0.5;
    this._createPinAnchor(this.pileMonkeyGroup, 'pileMonkey', -1.2, 0.1, 0.5, 'PILE MONKEY', 'pile-monkey');

    // 3. Pile Group (dynamic Y position based on penetration + elastic bounce)
    this.pileGroup = new THREE.Group();
    this.rigTiltGroup.add(this.pileGroup);
    this._buildPileMeshes();

    // 4. Drive Stack Group (Follower, Pile Cushion, Helmet, Adapter, Hammer Cushion)
    this.driveStackGroup = new THREE.Group();
    this.rigTiltGroup.add(this.driveStackGroup);
    this._buildDriveStackMeshes();

    // 5. Pile Hammer Super-Assembly Group
    this.hammerGroup = new THREE.Group();
    this.rigTiltGroup.add(this.hammerGroup);
    this._buildHammerMeshes();
  }

  _buildPileMeshes() {
    this.pileLen = 11.5; // Total pile shaft length

    // A) Steel H-Pile
    this.pileVariants = {};
    const hGroup = new THREE.Group();
    const flGeo = new THREE.BoxGeometry(0.68, this.pileLen, 0.11);
    const webGeo = new THREE.BoxGeometry(0.11, this.pileLen, 0.46);
    const f1 = this._addCADMesh(hGroup, flGeo, this.mats.steel, 0xc9d1d9, 'pile');
    f1.position.z = 0.26;
    const f2 = this._addCADMesh(hGroup, flGeo, this.mats.steel, 0xc9d1d9, 'pile');
    f2.position.z = -0.26;
    this._addCADMesh(hGroup, webGeo, this.mats.steelDark, 0xc9d1d9, 'pile');
    this.pileGroup.add(hGroup);
    this.pileVariants.hpile = hGroup;

    // B) Pipe Pile (Open & Closed)
    const pipeGroup = new THREE.Group();
    const pipeShell = this._addCADMesh(
      pipeGroup,
      new THREE.CylinderGeometry(0.36, 0.36, this.pileLen, 20, 1, false, 0, Math.PI * 1.5),
      this.mats.steel,
      0xc9d1d9,
      'pile'
    );
    const concreteCore = this._addCADMesh(
      pipeGroup,
      new THREE.CylinderGeometry(0.30, 0.30, this.pileLen - 0.15, 16),
      this.mats.concrete,
      0x9aa2ad,
      'pile'
    );
    concreteCore.position.y = -0.05;
    this.pipeClosedPlate = this._addCADMesh(
      pipeGroup,
      new THREE.ConeGeometry(0.37, 0.45, 16),
      this.mats.amber,
      0xffd000,
      'pileToe'
    );
    this.pipeClosedPlate.rotation.x = Math.PI;
    this.pipeClosedPlate.position.y = -this.pileLen / 2 - 0.22;
    this.pileGroup.add(pipeGroup);
    this.pileVariants.pipe = pipeGroup;

    // C) Timber Pile (tapered small end down + steel ring + steel tip)
    const timberGroup = new THREE.Group();
    this._addCADMesh(timberGroup, new THREE.CylinderGeometry(0.34, 0.21, this.pileLen, 16), this.mats.timber, 0xa47148, 'pile');
    const steelRing = this._addCADMesh(timberGroup, new THREE.CylinderGeometry(0.36, 0.36, 0.18, 16), this.mats.steel, 0xffffff, 'pileHead');
    steelRing.position.y = this.pileLen / 2 - 0.12;
    const timberTip = this._addCADMesh(timberGroup, new THREE.ConeGeometry(0.22, 0.5, 16), this.mats.steel, 0xffffff, 'pileToe');
    timberTip.rotation.x = Math.PI;
    timberTip.position.y = -this.pileLen / 2 - 0.24;
    this.pileGroup.add(timberGroup);
    this.pileVariants.timber = timberGroup;

    // D) Step-Tapered Pile (4 corrugated shells + internal heavy steel Mandrel!)
    const stepGroup = new THREE.Group();
    const secH = this.pileLen / 4;
    [0.40, 0.35, 0.30, 0.25].forEach((rad, i) => {
      const shell = this._addCADMesh(
        stepGroup,
        new THREE.CylinderGeometry(rad, rad - 0.015, secH - 0.04, 18, 4, true, 0, Math.PI * 1.45),
        this.mats.steel,
        0x00e5ff,
        'pile'
      );
      shell.position.y = (this.pileLen / 2) - secH * (i + 0.5);
    });
    const mandrel = this._addCADMesh(
      stepGroup,
      new THREE.CylinderGeometry(0.18, 0.14, this.pileLen + 0.3, 14),
      this.mats.mandrelSteel,
      0x80bfff,
      'mandrel'
    );
    mandrel.position.y = 0.15;
    this._createPinAnchor(stepGroup, 'mandrel', -0.55, 2.5, 0.25, 'MANDREL', 'step-tapered-pile');
    this.pileGroup.add(stepGroup);
    this.pileVariants.step_tapered = stepGroup;

    // Pile Head, Skin, Toe highlight targets
    this.pileHeadMarker = this._addCADMesh(
      this.pileGroup,
      new THREE.CylinderGeometry(0.42, 0.42, 0.35, 16),
      new THREE.MeshBasicMaterial({ color: 0xff6b1a, transparent: true, opacity: 0.18, depthWrite: false }),
      0xff6b1a,
      'pileHead'
    );
    this.pileHeadMarker.position.y = this.pileLen / 2 - 0.18;
    this._createPinAnchor(this.pileGroup, 'pileHead', 0.55, this.pileLen / 2 - 0.1, 0, 'PILE HEAD', 'pile-head');

    this.pileSkinMarker = this._addCADMesh(
      this.pileGroup,
      new THREE.CylinderGeometry(0.41, 0.41, this.pileLen - 1.2, 12, 1, true),
      new THREE.MeshBasicMaterial({ color: 0xffb000, transparent: true, opacity: 0.06, depthWrite: false, side: THREE.DoubleSide }),
      0xffb000,
      'pileSkin'
    );
    this._createPinAnchor(this.pileGroup, 'pileSkin', 0.55, -1.2, 0, 'PILE SKIN', 'pile-skin');

    this.pileToeMarker = this._addCADMesh(
      this.pileGroup,
      new THREE.ConeGeometry(0.44, 0.6, 12),
      new THREE.MeshBasicMaterial({ color: 0xff3344, transparent: true, opacity: 0.25, depthWrite: false }),
      0xff3344,
      'pileToe'
    );
    this.pileToeMarker.rotation.x = Math.PI;
    this.pileToeMarker.position.y = -this.pileLen / 2 - 0.15;
    this._createPinAnchor(this.pileGroup, 'pileToe', 0.6, -this.pileLen / 2, 0, 'PILE TOE / TIP', 'pile-toe');
    this._createPinAnchor(this.pileGroup, 'pile', -0.65, 1.5, 0, 'PILE', 'pile');

    // Test Pile Reaction Beam + Dial Gauges (visible when testPile === true)
    this.testPileGroup = new THREE.Group();
    this.testPileGroup.position.y = this.pileLen / 2 + 0.15;
    const beam = this._addCADMesh(this.testPileGroup, new THREE.BoxGeometry(2.8, 0.25, 0.45), this.mats.green, 0xffffff, 'testPileRig');
    beam.position.y = 0.2;
    [-0.9, 0.9].forEach((dx) => {
      const dial = this._addCADMesh(this.testPileGroup, new THREE.CylinderGeometry(0.14, 0.14, 0.08, 12), this.mats.adapterYellow, 0xffffff, 'testPileRig');
      dial.rotation.x = Math.PI / 2;
      dial.position.set(dx, -0.05, 0.28);
    });
    this._createPinAnchor(this.testPileGroup, 'testPileRig', 1.4, 0.4, 0.25, 'TEST PILE FRAME', 'test-pile');
    this.pileGroup.add(this.testPileGroup);
  }

  _buildDriveStackMeshes() {
    // Follower / Dolly
    this.followerMesh = this._addCADMesh(
      this.driveStackGroup,
      new THREE.CylinderGeometry(0.38, 0.38, 1.4, 18),
      this.mats.adapterYellow,
      0xffffff,
      'follower'
    );
    this._createPinAnchor(this.followerMesh, 'follower', 0.55, 0, 0, 'FOLLOWER / DOLLY', 'follower');

    // Pile Cushion (cyan)
    this.pileCushionMesh = this._addCADMesh(
      this.driveStackGroup,
      new THREE.CylinderGeometry(0.45, 0.45, 0.26, 20),
      this.mats.cushionCyan,
      0xffffff,
      'pileCushion'
    );
    this._createPinAnchor(this.pileCushionMesh, 'pileCushion', 0.62, 0, 0, 'PILE CUSHION', 'pile-cushion');

    // Adapter / Insert (yellow)
    this.adapterMesh = this._addCADMesh(
      this.driveStackGroup,
      new THREE.CylinderGeometry(0.48, 0.42, 0.28, 20),
      this.mats.adapterYellow,
      0x000000,
      'adapter'
    );
    this._createPinAnchor(this.adapterMesh, 'adapter', -0.65, 0, 0, 'ADAPTER / INSERT', 'adapter');

    // Helmet / Cap / Driving Head (steel block with cutaway look)
    this.helmetMesh = this._addCADMesh(
      this.driveStackGroup,
      new THREE.CylinderGeometry(0.62, 0.58, 0.78, 20, 1, false, 0, Math.PI * 1.55),
      this.mats.steel,
      0xffffff,
      'helmet'
    );
    this._createPinAnchor(this.helmetMesh, 'helmet', 0.8, 0, 0, 'HELMET / CAP', 'helmet');

    // Hammer Cushion (cyan in top recess of helmet)
    this.hammerCushionMesh = this._addCADMesh(
      this.driveStackGroup,
      new THREE.CylinderGeometry(0.46, 0.46, 0.28, 20),
      this.mats.cushionCyan,
      0xffffff,
      'hammerCushion'
    );
    this._createPinAnchor(this.hammerCushionMesh, 'hammerCushion', 0.65, 0, 0, 'HAMMER CUSHION', 'hammer-cushion');
  }

  _buildHammerMeshes() {
    // Anvil / Impact Block / Striker Plate
    this.anvilMesh = this._addCADMesh(
      this.hammerGroup,
      new THREE.CylinderGeometry(0.48, 0.52, 0.46, 20),
      this.mats.amber,
      0xffffff,
      'anvil'
    );
    this._createPinAnchor(this.anvilMesh, 'anvil', 0.72, 0, 0, 'ANVIL / IMPACT BLOCK', 'anvil');

    // Hammer Assembly (All hammer parts except Ram!)
    this.hammerAssemblyGroup = new THREE.Group();
    this.hammerGroup.add(this.hammerAssemblyGroup);

    // Outer Casing (270 deg cylinder for 90 deg cutaway, or full cylinder)
    this.casingCutawayGeo = new THREE.CylinderGeometry(0.68, 0.68, 4.4, 24, 1, false, Math.PI * 0.25, Math.PI * 1.5);
    this.casingFullGeo = new THREE.CylinderGeometry(0.68, 0.68, 4.4, 24);
    this.casingMesh = this._addCADMesh(this.hammerAssemblyGroup, this.casingCutawayGeo, this.mats.casing, 0xc9d1d9, 'hammerAssembly');
    this.casingMesh.position.y = 2.45;
    this.xrayTargets.push(this.casingMesh);
    this._createPinAnchor(this.hammerAssemblyGroup, 'hammerAssembly', -0.9, 3.8, 0, 'ASSEMBLY (CASING)', 'assembly');
    this._createPinAnchor(this.hammerGroup, 'pileHammer', -0.95, 2.5, 0.5, 'PILE HAMMER', 'pile-hammer');

    // Internal Guide Columns
    [-0.45, 0.45].forEach((gx) => {
      const col = this._addCADMesh(this.hammerAssemblyGroup, new THREE.BoxGeometry(0.09, 4.2, 0.09), this.mats.steelDark, 0x8b949e, 'guides');
      col.position.set(gx, 2.4, -0.35);
    });

    // Inlet Port (Air/Steam or Diesel Air Intake)
    this.inletPortMesh = this._addCADMesh(
      this.hammerAssemblyGroup,
      new THREE.CylinderGeometry(0.16, 0.16, 0.45, 12),
      this.mats.cushionCyan,
      0xffffff,
      'inletPort'
    );
    this.inletPortMesh.rotation.z = Math.PI / 2;
    this.inletPortMesh.position.set(-0.75, 1.55, 0);
    this._createPinAnchor(this.inletPortMesh, 'inletPort', 0, 0.3, 0.2, 'INLET PORT', 'inlet-port');

    // Supply Hose + Line Oiler + Needle Gauge
    this.hoseGroup = new THREE.Group();
    this.hammerAssemblyGroup.add(this.hoseGroup);
    const hosePts = [
      new THREE.Vector3(-0.95, 1.55, 0),
      new THREE.Vector3(-1.8, 1.35, -0.2),
      new THREE.Vector3(-2.4, 0.6, -0.4),
      new THREE.Vector3(-2.6, -1.2, -0.5)
    ];
    const hoseCurve = new THREE.CatmullRomCurve3(hosePts);
    const hoseGeo = new THREE.TubeGeometry(hoseCurve, 16, 0.065, 8, false);
    this._addCADMesh(this.hoseGroup, hoseGeo, this.mats.steelDark, 0x8b949e, 'inletPort');

    // Line Oiler canister along hose
    this.lineOilerMesh = this._addCADMesh(this.hoseGroup, new THREE.CylinderGeometry(0.16, 0.16, 0.42, 12), this.mats.adapterYellow, 0x000000, 'lineOiler');
    this.lineOilerMesh.position.set(-1.8, 1.35, -0.2);
    this.lineOilerMesh.rotation.z = 1.2;
    this._createPinAnchor(this.lineOilerMesh, 'lineOiler', 0, 0.3, 0, 'LINE OILER', 'line-oiler');

    // Needle Gauge puncturing hose wall
    this.needleGaugeGroup = new THREE.Group();
    this.needleGaugeGroup.position.set(-1.35, 1.48, -0.1);
    const dial = this._addCADMesh(this.needleGaugeGroup, new THREE.CylinderGeometry(0.16, 0.16, 0.06, 16), this.mats.adapterYellow, 0xffffff, 'needleGauge');
    dial.rotation.x = Math.PI / 2;
    dial.position.set(0, 0.28, 0.1);
    const stem = this._addCADMesh(this.needleGaugeGroup, new THREE.CylinderGeometry(0.015, 0.015, 0.26, 6), this.mats.steel, 0xffffff, 'needleGauge');
    stem.position.set(0, 0.12, 0.05);
    this.hoseGroup.add(this.needleGaugeGroup);
    this._createPinAnchor(this.needleGaugeGroup, 'needleGauge', 0, 0.45, 0.15, 'NEEDLE GAUGE', 'needle-gauge');

    // Bounce Chamber (Closed-End Diesel top cap + pressure hose)
    this.bounceChamberGroup = new THREE.Group();
    this.bounceChamberGroup.position.set(0, 4.7, 0);
    this.hammerAssemblyGroup.add(this.bounceChamberGroup);
    const cap = this._addCADMesh(this.bounceChamberGroup, new THREE.CylinderGeometry(0.68, 0.68, 0.55, 20), this.mats.amber, 0xffffff, 'bounceChamber');
    const bounceGauge = this._addCADMesh(this.bounceChamberGroup, new THREE.CylinderGeometry(0.16, 0.16, 0.08, 14), this.mats.cushionCyan, 0xffffff, 'bounceChamber');
    bounceGauge.rotation.x = Math.PI / 2;
    bounceGauge.position.set(0.75, 0, 0.2);
    this._createPinAnchor(this.bounceChamberGroup, 'bounceChamber', 0.9, 0.2, 0.2, 'BOUNCE CHAMBER', 'bounce-chamber-pressure');

    // Fuel Injector & Atomization Zone (Diesel)
    this.fuelInjectorMesh = this._addCADMesh(
      this.hammerAssemblyGroup,
      new THREE.CylinderGeometry(0.08, 0.12, 0.48, 10),
      this.mats.adapterYellow,
      0xffffff,
      'fuelInjector'
    );
    this.fuelInjectorMesh.rotation.z = -Math.PI / 3;
    this.fuelInjectorMesh.position.set(0.68, 0.62, 0.15);
    this._createPinAnchor(this.fuelInjectorMesh, 'fuelInjector', 0.3, 0.2, 0.2, 'INJECTION ATOMIZER', 'atomization-injection');

    this.atomizationZoneMesh = this._addCADMesh(
      this.hammerAssemblyGroup,
      new THREE.CylinderGeometry(0.42, 0.42, 0.24, 16),
      new THREE.MeshBasicMaterial({ color: 0xff6b1a, transparent: true, opacity: 0.28, depthWrite: false }),
      0xffb000,
      'atomizationZone'
    );
    this.atomizationZoneMesh.position.set(0, 0.36, 0);
    this._createPinAnchor(this.atomizationZoneMesh, 'atomizationZone', 0.55, 0.35, 0.25, 'ATOMIZATION ZONE', 'atomization-impact');

    // Compression Stroke Caliper (from bottom of air intake port to impact point on anvil)
    this.compressionStrokeGroup = new THREE.Group();
    const caliperBar = this._addCADMesh(
      this.compressionStrokeGroup,
      new THREE.BoxGeometry(0.05, 1.25, 0.05),
      this.mats.cushionCyan,
      0x00e5ff,
      'compressionStroke'
    );
    caliperBar.position.set(0.85, 0.92, 0.35);
    this.hammerAssemblyGroup.add(this.compressionStrokeGroup);
    this._createPinAnchor(this.compressionStrokeGroup, 'compressionStroke', 1.0, 1.0, 0.35, 'COMPRESSION STROKE', 'compression-stroke');

    // Trip Block / Tripping Device
    this.tripMesh = this._addCADMesh(
      this.hammerAssemblyGroup,
      new THREE.BoxGeometry(0.32, 0.36, 0.38),
      this.mats.ramOrange,
      0xffffff,
      'trip'
    );
    this.tripMesh.position.set(-0.78, 3.9, 0.25);
    this._createPinAnchor(this.tripMesh, 'trip', -0.95, 3.9, 0.35, 'TRIP / TRIP BLOCK', 'trip');

    // RAM & RAM POINT (moves independently inside hammerAssembly!)
    this.ramGroup = new THREE.Group();
    this.hammerGroup.add(this.ramGroup);

    this.ramBodyMesh = this._addCADMesh(
      this.ramGroup,
      new THREE.CylinderGeometry(0.44, 0.44, 1.9, 20),
      this.mats.ramOrange,
      0xffffff,
      'ram'
    );
    this.ramBodyMesh.position.y = 1.25;

    // Differential top step on ram (for Double/Differential acting)
    this.ramDiffStep = this._addCADMesh(
      this.ramGroup,
      new THREE.CylinderGeometry(0.28, 0.28, 0.75, 16),
      this.mats.ramOrange,
      0xffffff,
      'ram'
    );
    this.ramDiffStep.position.y = 2.5;

    // Ram Point (lower impacting tip)
    this.ramPointMesh = this._addCADMesh(
      this.ramGroup,
      new THREE.CylinderGeometry(0.42, 0.34, 0.35, 18),
      this.mats.amber,
      0xffffff,
      'ramPoint'
    );
    this.ramPointMesh.position.y = 0.18;

    // Drop Hammer hoist cable attached to top of ram
    this.ramCableMesh = this._addCADMesh(
      this.ramGroup,
      new THREE.CylinderGeometry(0.03, 0.03, 4.0, 6),
      this.mats.steel,
      0xffffff,
      'ram'
    );
    this.ramCableMesh.position.y = 4.2;

    this._createPinAnchor(this.ramGroup, 'ram', 0.65, 1.4, 0.3, 'RAM / PISTON', 'ram');
    this._createPinAnchor(this.ramGroup, 'ramPoint', 0.55, 0.18, 0.3, 'RAM POINT', 'ram-point');

    // Impact Flash Ring
    this.impactRingMesh = new THREE.Mesh(
      new THREE.RingGeometry(0.3, 0.85, 24),
      new THREE.MeshBasicMaterial({ color: 0xffd000, transparent: true, opacity: 0, side: THREE.DoubleSide })
    );
    this.impactRingMesh.rotation.x = Math.PI / 2;
    this.impactRingMesh.position.y = 0.28;
    this.hammerGroup.add(this.impactRingMesh);
  }

  _buildVectorsAndOverlays() {
    this.vectorsGroup = new THREE.Group();
    this.rigTiltGroup.add(this.vectorsGroup);

    // Allowable / Design / Working Load & 2R Arrow above Pile Head
    this.allowableLoadGroup = new THREE.Group();
    this.vectorsGroup.add(this.allowableLoadGroup);
    this.loadArrow = new THREE.ArrowHelper(new THREE.Vector3(0, -1, 0), new THREE.Vector3(1.15, 6.2, 0), 1.8, 0x00e676, 0.4, 0.25);
    this.allowableLoadGroup.add(this.loadArrow);
    this._createPinAnchor(this.allowableLoadGroup, 'allowableLoadOverlay', 1.35, 5.4, 0, 'ALLOWABLE / R / KIP', 'allowable-pile-load');

    // Eccentric Load Offset Warning Arrow
    this.eccentricArrow = new THREE.ArrowHelper(new THREE.Vector3(-0.22, -1, 0), new THREE.Vector3(0.42, 6.0, 0), 2.1, 0xff3344, 0.42, 0.25);
    this.vectorsGroup.add(this.eccentricArrow);

    // Skin Friction upward shear arrows along embedded pile skin
    this.skinFrictionGroup = new THREE.Group();
    this.vectorsGroup.add(this.skinFrictionGroup);
    for (let i = 0; i < 4; i++) {
      const yPos = -1.6 - i * 1.65;
      const arrL = new THREE.ArrowHelper(new THREE.Vector3(0, 1, 0), new THREE.Vector3(-0.62, yPos, 0), 1.0, 0xffb000, 0.28, 0.18);
      const arrR = new THREE.ArrowHelper(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0.62, yPos, 0), 1.0, 0xffb000, 0.28, 0.18);
      this.skinFrictionGroup.add(arrL, arrR);
    }
    this._createPinAnchor(this.skinFrictionGroup, 'skinFrictionVectors', 0.95, -3.5, 0, 'SKIN FRICTION', 'skin-friction');

    // End Bearing / Ultimate Resistance upward arrows at Pile Toe
    this.resistanceGroup = new THREE.Group();
    this.vectorsGroup.add(this.resistanceGroup);
    const toeArr = new THREE.ArrowHelper(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, -9.8, 0), 1.6, 0xff3344, 0.4, 0.26);
    this.resistanceGroup.add(toeArr);
    this._createPinAnchor(this.resistanceGroup, 'resistanceVectors', -1.0, -8.8, 0, 'RESISTANCE / Q_ULT', 'resistance');
    this._createPinAnchor(this.resistanceGroup, 'ultimateResistanceOverlay', 1.1, -9.2, 0, 'ULTIMATE RESISTANCE', 'ultimate-resistance');
  }

  _buildSiteInstrumentation() {
    this.siteGroup = new THREE.Group();
    this.scene.add(this.siteGroup);

    // Pile Inspector figure
    this.inspectorGroup = new THREE.Group();
    this.inspectorGroup.position.set(2.9, 0, 2.1);
    const legs = this._addCADMesh(this.inspectorGroup, new THREE.BoxGeometry(0.34, 0.85, 0.22), this.mats.steelDark, 0x8b949e, 'inspector');
    legs.position.y = 0.425;
    const vest = this._addCADMesh(this.inspectorGroup, new THREE.BoxGeometry(0.44, 0.62, 0.28), this.mats.ramOrange, 0xffffff, 'inspector');
    vest.position.y = 1.16;
    const head = this._addCADMesh(this.inspectorGroup, new THREE.SphereGeometry(0.16, 10, 10), this.mats.concrete, 0xffffff, 'inspector');
    head.position.y = 1.64;
    const hardHat = this._addCADMesh(this.inspectorGroup, new THREE.CylinderGeometry(0.19, 0.22, 0.12, 12), this.mats.adapterYellow, 0xffffff, 'inspector');
    hardHat.position.y = 1.76;
    this.siteGroup.add(this.inspectorGroup);
    this._createPinAnchor(this.inspectorGroup, 'inspector', 0, 2.05, 0, 'PILE INSPECTOR', 'inspector-pile');

    // Driving Log Console Station
    this.logStationGroup = new THREE.Group();
    this.logStationGroup.position.set(3.75, 0, 2.15);
    const stand = this._addCADMesh(this.logStationGroup, new THREE.CylinderGeometry(0.05, 0.08, 1.15, 8), this.mats.steel, 0xc9d1d9, 'drivingLogStation');
    stand.position.y = 0.58;
    const board = this._addCADMesh(this.logStationGroup, new THREE.BoxGeometry(0.55, 0.06, 0.42), this.mats.cushionCyan, 0xffffff, 'drivingLogStation');
    board.position.y = 1.18;
    board.rotation.x = 0.35;
    this.siteGroup.add(this.logStationGroup);
    this._createPinAnchor(this.logStationGroup, 'drivingLogStation', 0, 1.45, 0, 'DRIVING LOG', 'driving-log');

    // Saximeter Tripod Sensor
    this.saximeterGroup = new THREE.Group();
    this.saximeterGroup.position.set(2.4, 0, 3.15);
    const sStand = this._addCADMesh(this.saximeterGroup, new THREE.CylinderGeometry(0.04, 0.25, 1.1, 6), this.mats.steelDark, 0x8b949e, 'saximeter');
    sStand.position.y = 0.55;
    const sUnit = this._addCADMesh(this.saximeterGroup, new THREE.BoxGeometry(0.32, 0.24, 0.18), this.mats.green, 0xffffff, 'saximeter');
    sUnit.position.y = 1.18;
    sUnit.rotation.y = -0.6;
    this.siteGroup.add(this.saximeterGroup);
    this._createPinAnchor(this.saximeterGroup, 'saximeter', 0, 1.5, 0, 'SAXIMETER', 'saximeter');
  }

  _setupInteraction() {
    const dom = this.renderer.domElement;
    let downPos = { x: 0, y: 0 };

    this.controls.addEventListener('start', () => {
      this.cameraAnim = null;
    });

    dom.addEventListener('pointerdown', (e) => {
      downPos = { x: e.clientX, y: e.clientY };
    });

    dom.addEventListener('pointermove', (e) => {
      if (e.pointerType === 'touch') {
        this.tooltipEl.style.display = 'none';
        return;
      }
      const rect = dom.getBoundingClientRect();
      this.pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      this.pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

      this.raycaster.setFromCamera(this.pointer, this.camera);
      const hits = this.raycaster.intersectObjects(this.cadMeshes.filter(m => this._isObjVisible(m)), false);
      if (hits.length > 0) {
        const target = hits[0].object.userData.termTarget;
        const reg = this.meshRegistry.get(target);
        dom.style.cursor = 'pointer';
        if (!this.state.quizMode && reg) {
          this.tooltipEl.style.display = 'block';
          this.tooltipEl.style.left = `${e.clientX - rect.left + 12}px`;
          this.tooltipEl.style.top = `${e.clientY - rect.top - 10}px`;
          this.tooltipEl.textContent = `[CLICK] ${reg.label}`;
        } else {
          this.tooltipEl.style.display = 'none';
        }
      } else {
        dom.style.cursor = 'grab';
        this.tooltipEl.style.display = 'none';
      }
    });

    dom.addEventListener('pointerup', (e) => {
      const dist = Math.hypot(e.clientX - downPos.x, e.clientY - downPos.y);
      const maxDist = e.pointerType === 'touch' ? 12 : 6;
      if (dist > maxDist) return; // Dragged orbit, not tap/click
      const rect = dom.getBoundingClientRect();
      this.pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      this.pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      this.raycaster.setFromCamera(this.pointer, this.camera);
      const hits = this.raycaster.intersectObjects(this.cadMeshes.filter(m => this._isObjVisible(m)), false);
      if (hits.length > 0) {
        const target = hits[0].object.userData.termTarget;
        const reg = this.meshRegistry.get(target);
        if (reg && this.callbacks.onSelectTarget) {
          this.callbacks.onSelectTarget(target, reg.defaultTermId);
        }
      }
    });
  }

  _isObjVisible(obj) {
    let curr = obj;
    while (curr) {
      if (!curr.visible) return false;
      curr = curr.parent;
    }
    return true;
  }

  setState(patch) {
    Object.assign(this.state, patch);
    this._applyConfiguration();
  }

  _applyConfiguration() {
    const s = this.state;

    // Pile Type visibility
    Object.values(this.pileVariants).forEach((grp) => (grp.visible = false));
    if (s.pileType === 'hpile') this.pileVariants.hpile.visible = true;
    else if (s.pileType === 'pipe_closed' || s.pileType === 'pipe_open') {
      this.pileVariants.pipe.visible = true;
      this.pipeClosedPlate.visible = s.pileType === 'pipe_closed';
    } else if (s.pileType === 'timber') this.pileVariants.timber.visible = true;
    else if (s.pileType === 'step_tapered') this.pileVariants.step_tapered.visible = true;

    // Batter angle (tilt rig around pivot at Grade)
    const rad = THREE.MathUtils.degToRad(s.batterAngle);
    this.rigTiltGroup.rotation.z = -rad;

    // Leads Type
    const hasBrace = s.leadsType === 'fixed' || s.leadsType === 'semifixed';
    this.braceGroup.visible = hasBrace;
    this.stabbingPointGroup.visible = s.leadsType === 'swinging';
    this.offshoreTemplateGroup.visible = s.leadsType === 'offshore';
    this.hangCableMesh.visible = s.leadsType === 'swinging' || s.leadsType === 'semifixed';
    this.boomGroup.visible = s.leadsType !== 'offshore';

    // Hammer Type internals
    const isDrop = s.hammerType === 'drop';
    const isExt = s.hammerType === 'single_acting' || s.hammerType === 'double_acting';
    const isDiesel = s.hammerType === 'diesel_open' || s.hammerType === 'diesel_closed';

    this.casingMesh.visible = !isDrop;
    this.casingMesh.geometry = s.cutaway ? this.casingCutawayGeo : this.casingFullGeo;
    this.casingMesh.material = s.xray ? this.mats.casingXray : this.mats.casing;

    this.inletPortMesh.visible = !isDrop;
    this.hoseGroup.visible = isExt;
    this.bounceChamberGroup.visible = s.hammerType === 'diesel_closed';
    this.fuelInjectorMesh.visible = isDiesel && s.atomization === 'injection';
    this.atomizationZoneMesh.visible = isDiesel;
    this.compressionStrokeGroup.visible = isDiesel;
    this.ramDiffStep.visible = s.hammerType === 'double_acting';
    this.ramCableMesh.visible = isDrop;
    this.tripMesh.visible = isDrop || isDiesel;
    this.tripMesh.position.y = isDrop ? 4.35 : 3.2;

    // Optional Toggles
    this.followerMesh.visible = s.follower;
    this.testPileGroup.visible = s.testPile;
    this.vectorsGroup.visible = s.showVectors;
    this.eccentricArrow.visible = s.showVectors && s.eccentric;
    this.pinsContainer.style.display = s.showPins && !s.quizMode ? 'block' : 'none';

    this._updateStackPositions();
  }

  _updateStackPositions() {
    const s = this.state;
    const sim = this.sim;
    const ex = s.explode;

    // Pile top in rigTiltGroup coords
    const pileCenterY = 4.2 - sim.pilePenetration + sim.pileElasticOffset;
    this.pileGroup.position.y = pileCenterY;
    this.pileGroup.scale.y = sim.pileLengthScale;

    let cursorY = pileCenterY + (this.pileLen * sim.pileLengthScale) / 2;

    // Follower / Dolly
    if (s.follower) {
      cursorY += 0.7 + ex * 0.7;
      this.followerMesh.position.y = cursorY;
      cursorY += 0.7;
    }

    // Pile Cushion
    const sq = sim.cushionSquash * 0.08;
    this.pileCushionMesh.scale.y = Math.max(0.5, 1 - sq);
    cursorY += 0.13 + ex * 0.65;
    this.pileCushionMesh.position.y = cursorY;
    cursorY += 0.13;

    // Eccentric Loading horizontal offset on Helmet + Hammer
    const eccX = s.eccentric ? 0.28 : 0;

    // Adapter
    cursorY += 0.14 + ex * 0.55;
    this.adapterMesh.position.set(eccX, cursorY, 0);
    cursorY += 0.14;

    // Helmet
    cursorY += 0.25 + ex * 0.6;
    this.helmetMesh.position.set(eccX, cursorY, 0);
    cursorY += 0.39;

    // Hammer Cushion
    this.hammerCushionMesh.scale.y = Math.max(0.5, 1 - sq);
    cursorY += 0.14 + ex * 0.65;
    this.hammerCushionMesh.position.set(eccX, cursorY, 0);
    cursorY += 0.14;

    // Hammer Assembly base sits above hammer cushion + exploded + cylinderLift
    const hammerBaseY = cursorY + 0.23 + ex * 1.1 + sim.casingLift;
    this.hammerGroup.position.set(eccX, hammerBaseY, 0);

    // Anvil sits at base of hammer (stays on cushion unless assembly drops)
    this.anvilMesh.position.y = 0;

    // Ram position inside hammer
    this.ramGroup.position.y = 0.26 + sim.ramOffset + ex * 0.45;

    // Impact Flash
    this.impactRingMesh.material.opacity = sim.impactFlash;
    const ringScale = 1 + (1 - sim.impactFlash) * 1.3;
    this.impactRingMesh.scale.set(ringScale, ringScale, 1);

    // Atomization zone glow
    if (sim.preignitionFlash > 0) {
      this.atomizationZoneMesh.material.color.setHex(0xff3344);
      this.atomizationZoneMesh.material.opacity = 0.75 * sim.preignitionFlash;
    } else if (sim.combustionFlash > 0) {
      this.atomizationZoneMesh.material.color.setHex(0xffd000);
      this.atomizationZoneMesh.material.opacity = 0.85 * sim.combustionFlash;
    } else {
      this.atomizationZoneMesh.material.color.setHex(0xff6b1a);
      this.atomizationZoneMesh.material.opacity = 0.22;
    }

    // Overdriving heat glow on Pile Head
    if (sim.overdriveHeat > 0) {
      this.pileHeadMarker.material.color.setHex(0xff3344);
      this.pileHeadMarker.material.opacity = 0.25 + 0.6 * sim.overdriveHeat;
    } else {
      this.pileHeadMarker.material.color.setHex(0xff6b1a);
      this.pileHeadMarker.material.opacity = 0.16;
    }

    // Refusal bearing stratum highlight
    if (this.bearingStratumMat) {
      this.bearingStratumMat.color.setHex(sim.refusalAlert ? 0xff3344 : 0x3b4859);
      this.bearingStratumMat.opacity = sim.refusalAlert ? 0.45 : 0.34;
    }
  }

  triggerPhenomenon(name) {
    this.sim.activePhenomenon = name;
    this.sim.phenomTime = 0;
    this.sim.refusalAlert = (name === 'refusal' || name === 'overdriving');

    const durations = {
      normalBlow: 1.5,
      impactFocus: 1.6,
      atomizationImpact: 2.2,
      atomizationInjection: 2.2,
      combustionDelay: 2.8,
      compressionStroke: 2.0,
      fluidPower: 2.4,
      corDemo: 1.8,
      preadmission: 2.2,
      cylinderLift: 2.4,
      rebound: 2.0,
      bouncing: 2.6,
      rackingHammer: 2.4,
      assemblyDrop: 2.2,
      preignition: 2.2,
      elasticShortening: 2.0,
      refusal: 2.2,
      overdriving: 2.8
    };
    this.sim.phenomDuration = durations[name] || 2.0;

    if (this.callbacks.onStatusUpdate) {
      this.callbacks.onStatusUpdate(this.getTelemetry());
    }
  }

  resetPile() {
    this.sim.blowCount = 0;
    this.sim.pilePenetration = 1.5;
    this.sim.ramOffset = 2.2;
    this.sim.casingLift = 0;
    this.sim.pileElasticOffset = 0;
    this.sim.pileLengthScale = 1.0;
    this.sim.cushionSquash = 0;
    this.sim.overdriveHeat = 0;
    this.sim.refusalAlert = false;
    this.sim.activePhenomenon = null;
    this.sim.lastSetInches = 0.55;
    this.sim.lastBlowsPerFt = 22;
    this._updateStackPositions();
    if (this.callbacks.onStatusUpdate) this.callbacks.onStatusUpdate(this.getTelemetry());
  }

  focusTarget(targetName, termId = null) {
    this.selectedTermId = termId;
    this._highlightTarget(targetName, false);

    const reg = this.meshRegistry.get(targetName);
    if (!reg) return;

    // Special overview for full rig
    if (targetName === 'pileDriverRig') {
      this.cameraAnim = {
        target: new THREE.Vector3(0, 4.0, -1.5),
        pos: new THREE.Vector3(16.0, 10.5, 19.0),
        progress: 0
      };
      return;
    }

    const worldPos = new THREE.Vector3();
    if (reg.pinAnchor) {
      reg.pinAnchor.getWorldPosition(worldPos);
    } else if (reg.objects.length > 0) {
      const box = new THREE.Box3().setFromObject(reg.objects[0]);
      box.getCenter(worldPos);
    }

    const dist = (targetName === 'pile' || targetName === 'leads' || targetName === 'gradePlane') ? 11.5 : 5.6;
    const offset = new THREE.Vector3(dist * 0.72, dist * 0.36, dist * 0.85);
    this.cameraAnim = {
      target: worldPos.clone(),
      pos: worldPos.clone().add(offset),
      progress: 0
    };
  }

  highlightQuizTarget(targetName) {
    this.quizTarget = targetName;
    this._highlightTarget(targetName, true);
    if (targetName) {
      const reg = this.meshRegistry.get(targetName);
      if (reg && reg.pinAnchor) {
        const worldPos = new THREE.Vector3();
        reg.pinAnchor.getWorldPosition(worldPos);
        this.cameraAnim = {
          target: worldPos.clone(),
          pos: worldPos.clone().add(new THREE.Vector3(6.2, 3.0, 7.2)),
          progress: 0
        };
      }
    }
  }

  _highlightTarget(targetName, isQuiz = false) {
    // Restore previous
    this.cadMeshes.forEach((m) => {
      if (m.userData.baseMaterial) {
        m.material = (m === this.casingMesh && this.state.xray) ? this.mats.casingXray : m.userData.baseMaterial;
      }
    });
    this.highlightedTarget = targetName;
    if (!targetName) return;

    const reg = this.meshRegistry.get(targetName);
    if (reg) {
      reg.objects.forEach((obj) => {
        if (obj.isMesh) {
          obj.material = isQuiz ? this.mats.quizHighlight : this.mats.highlight;
        }
      });
    }
  }

  getTelemetry() {
    const s = this.state;
    const sim = this.sim;
    const depthFt = (sim.pilePenetration * 3.5 + 8.0).toFixed(1);
    const bpmMap = { drop: 18, single_acting: 42, double_acting: 68, diesel_open: 46, diesel_closed: 62 };
    const ratedBPM = bpmMap[s.hammerType] || 46;
    const eff = Math.round(62 + s.cor * 26);

    return {
      depthFt,
      blowCount: sim.blowCount,
      setInches: sim.lastSetInches.toFixed(2),
      blowsPerFt: sim.lastBlowsPerFt,
      velocityFps: sim.lastVelocityFps.toFixed(1),
      energyKipFt: sim.lastEnergyKipFt.toFixed(1),
      efficiency: eff,
      bpm: ratedBPM,
      inletPSI: s.hammerType === 'drop' ? 0 : (s.hammerType.includes('diesel') ? 14.7 : sim.inletPSI),
      bouncePSI: s.hammerType === 'diesel_closed' ? sim.bouncePSI : 0,
      capacityR: sim.capacityR,
      ultimateCap: sim.ultimateCap,
      phenomenon: sim.activePhenomenon,
      refusalAlert: sim.refusalAlert
    };
  }

  _spawnFluidParticle(isFuel = false) {
    const geo = new THREE.BoxGeometry(0.12, 0.12, 0.12);
    const mat = new THREE.MeshBasicMaterial({ color: isFuel ? 0xffb000 : 0x00e5ff, transparent: true, opacity: 0.9 });
    const p = new THREE.Mesh(geo, mat);
    if (isFuel) {
      p.position.set(0.55, 0.55, 0.15);
      p.userData.vel = new THREE.Vector3(-1.8, -0.7, -0.2);
    } else {
      p.position.set(-0.85, 1.55, 0);
      p.userData.vel = new THREE.Vector3(1.6, (Math.random() - 0.3) * 2.4, (Math.random() - 0.5) * 0.8);
    }
    p.userData.life = 0.65;
    this.hammerAssemblyGroup.add(p);
    this.particles.push(p);
  }

  _stepSimulation(dt) {
    const sim = this.sim;
    const s = this.state;

    // Continuous drive mode
    if (s.continuousDrive && !sim.activePhenomenon) {
      sim.driveTimer += dt;
      const interval = s.hammerType === 'drop' ? 1.9 : (s.hammerType === 'diesel_closed' ? 1.05 : 1.35);
      if (sim.driveTimer >= interval) {
        sim.driveTimer = 0;
        this.triggerPhenomenon('normalBlow');
      }
    }

    // Decay flashes
    sim.impactFlash = Math.max(0, sim.impactFlash - dt * 3.0);
    sim.combustionFlash = Math.max(0, sim.combustionFlash - dt * 2.5);
    sim.preignitionFlash = Math.max(0, sim.preignitionFlash - dt * 2.5);
    sim.overdriveHeat = Math.max(0, sim.overdriveHeat - dt * 0.5);

    if (sim.activePhenomenon) {
      sim.phenomTime += dt;
      const p = Math.min(1, sim.phenomTime / sim.phenomDuration);
      const name = sim.activePhenomenon;

      if (name === 'normalBlow' || name === 'impactFocus' || name === 'corDemo') {
        if (p < 0.35) {
          // Lift ram
          sim.ramOffset = 0.2 + (p / 0.35) * 2.3;
          sim.cushionSquash = 0;
        } else if (p < 0.62) {
          // Power / gravity drop
          const d = (p - 0.35) / 0.27;
          sim.ramOffset = 2.5 * (1 - d * d);
        } else if (p < 0.68) {
          // Impact moment
          if (sim.ramOffset > 0.05) {
            sim.ramOffset = 0;
            sim.impactFlash = 1.0;
            sim.blowCount += 1;
            const adv = Math.min(0.18, 0.08 + (1 - sim.pilePenetration / 8.5) * 0.08);
            if (sim.pilePenetration < 7.8) sim.pilePenetration += adv;
            sim.lastSetInches = Math.max(0.04, 0.72 - sim.pilePenetration * 0.075);
            sim.lastBlowsPerFt = Math.round(12 / sim.lastSetInches);
            if (s.hammerType.includes('diesel')) sim.combustionFlash = 1.0;
            if (this.callbacks.onBlowRecorded) this.callbacks.onBlowRecorded(this.getTelemetry());
          }
          sim.cushionSquash = 1.0;
        } else {
          // Rebound of ram & cushion recovery per COR
          const r = (p - 0.68) / 0.32;
          sim.ramOffset = Math.sin(r * Math.PI) * (1.2 + s.cor * 1.1);
          sim.cushionSquash = Math.max(0, (1 - r * (0.8 + s.cor * 1.2)));
        }
      } else if (name === 'atomizationImpact' || name === 'combustionDelay') {
        if (p < 0.45) {
          sim.ramOffset = 2.4 * (1 - Math.pow(p / 0.45, 2));
        } else if (p < (name === 'combustionDelay' ? 0.68 : 0.50)) {
          sim.ramOffset = 0;
          if (p < 0.48) sim.impactFlash = 0.9;
          sim.cushionSquash = 0.85;
        } else {
          if (p < 0.75) sim.combustionFlash = 1.0;
          const r = (p - 0.68) / 0.32;
          sim.ramOffset = Math.min(2.3, r * 2.5);
          sim.cushionSquash = Math.max(0, 1 - r * 2);
        }
      } else if (name === 'atomizationInjection') {
        if (p < 0.42) {
          sim.ramOffset = 2.4 * (1 - Math.pow(p / 0.42, 2));
          if (p > 0.30 && Math.random() < 0.5) this._spawnFluidParticle(true);
        } else if (p < 0.55) {
          sim.ramOffset = 0;
          sim.impactFlash = 0.8;
          sim.combustionFlash = 1.0;
        } else {
          sim.ramOffset = ((p - 0.55) / 0.45) * 2.3;
        }
      } else if (name === 'compressionStroke') {
        sim.ramOffset = p < 0.6 ? 2.2 * (1 - p / 0.6) : ((p - 0.6) / 0.4) * 2.2;
      } else if (name === 'fluidPower' || name === 'preadmission') {
        if (Math.random() < 0.45) this._spawnFluidParticle(false);
        sim.ramOffset = p < 0.5 ? (p / 0.5) * 2.3 : 2.3 * (1 - (p - 0.5) / 0.5);
        if (name === 'preadmission' && p > 0.75 && p < 0.9) sim.impactFlash = 0.55;
      } else if (name === 'cylinderLift') {
        sim.ramOffset = 1.4;
        sim.casingLift = Math.sin(p * Math.PI) * 1.15;
      } else if (name === 'rebound') {
        if (p < 0.35) {
          sim.ramOffset = 2.2 * (1 - p / 0.35);
        } else if (p < 0.5) {
          sim.ramOffset = 0;
          sim.impactFlash = 0.9;
          sim.pileElasticOffset = -0.38 * ((p - 0.35) / 0.15);
        } else {
          const r = (p - 0.5) / 0.5;
          sim.pileElasticOffset = -0.38 * (1 - r) + Math.sin(r * Math.PI) * 0.42;
          sim.ramOffset = r * 1.5;
        }
      } else if (name === 'bouncing') {
        sim.ramOffset = Math.abs(Math.sin(p * Math.PI * 3)) * 1.6;
        sim.casingLift = Math.abs(Math.sin(p * Math.PI * 3)) * 0.75;
        sim.pileElasticOffset = Math.sin(p * Math.PI * 4) * 0.32;
      } else if (name === 'rackingHammer') {
        sim.casingLift = Math.abs(Math.sin(p * Math.PI * 6)) * 0.55;
        this.hammerGroup.rotation.z = Math.sin(p * Math.PI * 12) * 0.06;
        sim.ramOffset = 0.8 + Math.sin(p * Math.PI * 5) * 0.5;
      } else if (name === 'assemblyDrop') {
        if (p < 0.45) {
          sim.casingLift = Math.sin((p / 0.45) * Math.PI * 0.5) * 0.9;
          sim.pileElasticOffset = 0.35 * (p / 0.45);
        } else {
          const d = (p - 0.45) / 0.55;
          sim.casingLift = Math.max(0, 0.9 * (1 - d * 1.8));
          sim.pileElasticOffset = Math.max(0, 0.35 * (1 - d * 1.6));
          if (d > 0.48 && d < 0.56) sim.impactFlash = 1.0;
        }
      } else if (name === 'preignition') {
        if (p < 0.42) {
          sim.ramOffset = 2.4 - (p / 0.42) * 1.55; // Stops early at y=0.85!
        } else if (p < 0.58) {
          sim.preignitionFlash = 1.0; // Premature detonation!
          sim.ramOffset = 0.85;
        } else {
          sim.ramOffset = 0.85 + ((p - 0.58) / 0.42) * 1.4;
        }
      } else if (name === 'elasticShortening') {
        const wave = Math.sin(p * Math.PI);
        sim.pileLengthScale = 1 - wave * 0.055;
        sim.ramOffset = 0.4;
      } else if (name === 'refusal') {
        sim.pilePenetration = 7.75;
        sim.lastSetInches = 0.03;
        sim.lastBlowsPerFt = 400;
        if (p < 0.4) sim.ramOffset = 2.3 * (1 - p / 0.4);
        else {
          if (p < 0.46) sim.impactFlash = 1.0;
          sim.ramOffset = ((p - 0.4) / 0.6) * 2.1;
        }
      } else if (name === 'overdriving') {
        sim.pilePenetration = 7.75;
        sim.lastSetInches = 0.01;
        sim.lastBlowsPerFt = 999;
        const cycle = (p * 4) % 1;
        sim.ramOffset = cycle < 0.45 ? 1.8 * (1 - cycle / 0.45) : (cycle - 0.45) * 3.0;
        if (cycle > 0.42 && cycle < 0.50) sim.impactFlash = 0.9;
        sim.overdriveHeat = 0.5 + 0.5 * Math.sin(p * Math.PI * 6);
      }

      if (p >= 1) {
        sim.activePhenomenon = null;
        sim.casingLift = 0;
        sim.pileElasticOffset = 0;
        sim.pileLengthScale = 1.0;
        sim.cushionSquash = 0;
        this.hammerGroup.rotation.z = 0;
        if (this.callbacks.onPhenomenonEnd) this.callbacks.onPhenomenonEnd();
      }
      this._updateStackPositions();
    }

    // Update particles
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.position.addScaledVector(pt.userData.vel, dt);
      pt.userData.life -= dt;
      pt.material.opacity = Math.max(0, pt.userData.life / 0.65);
      if (pt.userData.life <= 0) {
        this.hammerAssemblyGroup.remove(pt);
        pt.geometry.dispose();
        pt.material.dispose();
        this.particles.splice(i, 1);
      }
    }
  }

  _updatePins() {
    if (!this.state.showPins || this.state.quizMode) return;
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    const proj = new THREE.Vector3();

    this.meshRegistry.forEach((reg, targetName) => {
      if (!reg.pinAnchor || !reg.defaultTermId) return;
      const visible = this._isObjVisible(reg.pinAnchor);
      let el = reg.pinEl;
      if (!el) {
        el = document.createElement('button');
        el.className = 'cad-pin';
        const term = window.DICTIONARY_DATA.find((d) => d.id === reg.defaultTermId);
        const idxStr = term ? String(term.index).padStart(3, '0') : '000';
        el.innerHTML = `<span class="pin-idx">[${idxStr}]</span><span>${reg.label}</span>`;
        el.addEventListener('click', (e) => {
          e.stopPropagation();
          if (this.callbacks.onSelectTarget) {
            this.callbacks.onSelectTarget(targetName, reg.defaultTermId);
          }
        });
        this.pinsContainer.appendChild(el);
        reg.pinEl = el;
      }

      if (!visible) {
        el.style.display = 'none';
        return;
      }

      reg.pinAnchor.getWorldPosition(proj);
      proj.project(this.camera);

      if (proj.z > 1 || proj.z < -1) {
        el.style.display = 'none';
        return;
      }

      const x = (proj.x * 0.5 + 0.5) * w;
      const y = (-proj.y * 0.5 + 0.5) * h;

      if (x < 10 || x > w - 10 || y < 10 || y > h - 10) {
        el.style.display = 'none';
      } else {
        el.style.display = 'flex';
        el.style.left = `${x}px`;
        el.style.top = `${y}px`;
        el.classList.toggle('active', this.highlightedTarget === targetName);
      }
    });
  }

  resetView() {
    const w = this.container.clientWidth || 800;
    const isNarrow = w < 600;
    this.cameraAnim = {
      target: new THREE.Vector3(0, 3.2, 0),
      pos: isNarrow ? new THREE.Vector3(17.5, 11.5, 21.5) : new THREE.Vector3(13.5, 9.5, 16.5),
      progress: 0
    };
  }

  _onResize() {
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    if (!w || !h) return;
    this.camera.fov = w < 600 ? 48 : 42;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }

  _animate() {
    requestAnimationFrame(() => this._animate());
    const dt = Math.min(0.05, this.clock.getDelta());

    this._stepSimulation(dt);

    // Smooth camera focus interpolation
    if (this.cameraAnim) {
      this.cameraAnim.progress += dt * 3.2;
      const t = Math.min(1, this.cameraAnim.progress);
      const ease = 1 - Math.pow(1 - t, 3);
      this.controls.target.lerp(this.cameraAnim.target, ease * 0.25);
      this.camera.position.lerp(this.cameraAnim.pos, ease * 0.22);
      if (t >= 1) this.cameraAnim = null;
    }

    this.controls.update();
    this.renderer.render(this.scene, this.camera);
    this._updatePins();
  }
}

window.PileDrivingCADScene = PileDrivingCADScene;
