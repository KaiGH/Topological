(function () {
  'use strict';

  const state = {
    yamlMeta: null,
    nodeList: [],
    tmapName: 'map.tmap',
    pgm: null, // { canvas, width, height }
    resolution: 0.05,
    origin: [0, 0],
    tool: 'select',
    zoom: 1,
    panX: 0,
    panY: 0,
    selectedNode: null,
    hoveredNode: null,
    pendingPathStart: null,
    showLabels: true,
    showArrows: true,
    history: [],
    dragging: null, // { mode: 'pan'|'node', ... }
  };

  const TOOL_HINTS = {
    select: 'Drag nodes to move them, drag canvas to pan, scroll to zoom.',
    'add-node': 'Click anywhere on the map to add a new WayPoint.',
    'delete-node': 'Click a node to delete it and any edges pointing to it.',
    'add-path': 'Click the start node, then click the destination node.',
    'delete-path': 'Click two connected nodes to remove edges between them.',
  };

  const el = {
    canvas: document.getElementById('map-canvas'),
    emptyState: document.getElementById('empty-state'),
    stats: document.getElementById('map-stats'),
    statusCoords: document.getElementById('status-coords'),
    statusZoom: document.getElementById('status-zoom'),
    statusHover: document.getElementById('status-hover'),
    toolHint: document.getElementById('tool-hint'),
    toast: document.getElementById('toast'),
    lblYaml: document.getElementById('lbl-yaml'),
    lblTmap: document.getElementById('lbl-tmap'),
    lblPgm: document.getElementById('lbl-pgm'),
    inputYaml: document.getElementById('input-yaml'),
    inputTmap: document.getElementById('input-tmap'),
    inputPgm: document.getElementById('input-pgm'),
    nodeName: document.getElementById('node-name'),
    nodeX: document.getElementById('node-x'),
    nodeY: document.getElementById('node-y'),
    pathStart: document.getElementById('path-start'),
    pathEnd: document.getElementById('path-end'),
    btnUndo: document.getElementById('btn-undo'),
    btnExport: document.getElementById('btn-export'),
    chkLabels: document.getElementById('chk-labels'),
    chkArrows: document.getElementById('chk-arrows'),
  };

  const ctx = el.canvas.getContext('2d');
  let toastTimer = null;

  function showToast(msg, isError = false) {
    el.toast.textContent = msg;
    el.toast.classList.toggle('error', isError);
    el.toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.toast.classList.remove('show'), 2800);
  }

  function pushHistory() {
    state.history.push(JSON.stringify(state.nodeList));
    if (state.history.length > 40) state.history.shift();
    el.btnUndo.disabled = state.history.length === 0;
  }

  function undo() {
    if (state.history.length === 0) return;
    state.nodeList = JSON.parse(state.history.pop());
    el.btnUndo.disabled = state.history.length === 0;
    state.pendingPathStart = null;
    updateStats();
    render();
    showToast('Undid last change');
  }

  function hasMapLoaded() {
    return Boolean(state.pgm && state.yamlMeta && state.nodeList.length >= 0);
  }

  function updateStats() {
    const nodes = state.nodeList.length;
    const edges = state.nodeList.reduce(
      (sum, entry) => sum + ((entry.node && entry.node.edges) ? entry.node.edges.length : 0),
      0
    );
    if (!state.pgm && nodes === 0) {
      el.stats.textContent = 'No map loaded';
      el.btnExport.disabled = true;
    } else {
      el.stats.textContent = `${nodes} nodes · ${edges} edges · res ${state.resolution} m/px`;
      el.btnExport.disabled = nodes === 0;
    }
    el.emptyState.classList.toggle('hidden', Boolean(state.pgm || nodes > 0));
  }

  function worldToScreen(wx, wy) {
    const h = state.pgm ? state.pgm.height : 1000;
    const imgX = (wx - state.origin[0]) / state.resolution;
    const imgY = h - (wy - state.origin[1]) / state.resolution;
    return {
      x: imgX * state.zoom + state.panX,
      y: imgY * state.zoom + state.panY,
    };
  }

  function screenToWorld(sx, sy) {
    const h = state.pgm ? state.pgm.height : 1000;
    const imgX = (sx - state.panX) / state.zoom;
    const imgY = (sy - state.panY) / state.zoom;
    return {
      x: imgX * state.resolution + state.origin[0],
      y: (h - imgY) * state.resolution + state.origin[1],
    };
  }

  function resizeCanvas() {
    const rect = el.canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    el.canvas.width = Math.max(1, Math.floor(rect.width * dpr));
    el.canvas.height = Math.max(1, Math.floor(rect.height * dpr));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    render();
  }

  function fitMap() {
    const rect = el.canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    if (state.pgm) {
      const zX = (rect.width - 40) / state.pgm.width;
      const zY = (rect.height - 40) / state.pgm.height;
      state.zoom = Math.max(0.05, Math.min(zX, zY));
      state.panX = (rect.width - state.pgm.width * state.zoom) / 2;
      state.panY = (rect.height - state.pgm.height * state.zoom) / 2;
    } else if (state.nodeList.length > 0) {
      state.zoom = 1;
      state.panX = rect.width / 2;
      state.panY = rect.height / 2;
    }
    el.statusZoom.textContent = `Zoom: ${Math.round(state.zoom * 100)}%`;
    render();
  }

  function nextWaypointNumber() {
    let max = 0;
    for (const entry of state.nodeList) {
      const name = (entry.meta && entry.meta.node) || '';
      if (name.startsWith('WayPoint')) {
        const suffix = name.slice(8);
        if (/^\d+$/.test(suffix)) {
          max = Math.max(max, parseInt(suffix, 10));
        }
      }
    }
    return max + 1;
  }

  function makeEdgeTemplate(mapName = '') {
    for (const entry of state.nodeList) {
      const edges = (entry.node && entry.node.edges) || [];
      if (edges.length > 0) return JSON.parse(JSON.stringify(edges[0]));
    }
    return {
      action: 'move_base',
      edge_id: '',
      inflation_radius: 0.0,
      map_2d: mapName,
      node: '',
      recovery_behaviours_config: '',
      top_vel: 0.55,
    };
  }

  function makeNodeTemplate(name, x, y) {
    if (state.nodeList.length > 0) {
      const tpl = JSON.parse(JSON.stringify(state.nodeList[0]));
      tpl.meta.node = name;
      tpl.node.name = name;
      tpl.node.pose.position.x = Number(x);
      tpl.node.pose.position.y = Number(y);
      tpl.node.edges = [];
      return tpl;
    }
    const mapName = (state.yamlMeta && state.yamlMeta.image) ? state.yamlMeta.image.replace(/\.pgm$/, '') : 'map';
    return {
      meta: { map: mapName, node: name, pointset: mapName },
      node: {
        edges: [],
        localise_by_topic: '',
        map: mapName,
        name,
        pointset: mapName,
        pose: {
          orientation: { w: 1, x: 0, y: 0, z: 0 },
          position: { x: Number(x), y: Number(y), z: 0 },
        },
        verts: [],
        xy_goal_tolerance: 0.3,
        yaw_goal_tolerance: 0.1,
      },
    };
  }

  function findNodeByName(name) {
    return state.nodeList.find((e) => e.meta && e.meta.node === name) || null;
  }

  function findNodeAtScreen(sx, sy, hitRadius = 11) {
    let best = null;
    let bestDist = hitRadius;
    for (const entry of state.nodeList) {
      const pos = entry.node.pose.position;
      const pt = worldToScreen(Number(pos.x), Number(pos.y));
      const d = Math.hypot(pt.x - sx, pt.y - sy);
      if (d <= bestDist) {
        best = entry;
        bestDist = d;
      }
    }
    return best;
  }

  function populateNodeForm(entry) {
    if (!entry) return;
    el.nodeName.value = entry.meta.node;
    el.nodeX.value = Number(entry.node.pose.position.x).toFixed(3);
    el.nodeY.value = Number(entry.node.pose.position.y).toFixed(3);
  }

  function addNodeAt(wx, wy) {
    pushHistory();
    const name = `WayPoint${nextWaypointNumber()}`;
    const entry = makeNodeTemplate(name, wx, wy);
    state.nodeList.push(entry);
    state.selectedNode = name;
    populateNodeForm(entry);
    updateStats();
    render();
    showToast(`Added ${name}`);
  }

  function deleteNodeByName(name) {
    if (!findNodeByName(name)) {
      showToast(`Node "${name}" not found`, true);
      return;
    }
    pushHistory();
    state.nodeList = state.nodeList.filter((e) => e.meta.node !== name);
    for (const entry of state.nodeList) {
      const edges = entry.node.edges || [];
      entry.node.edges = edges.filter((edge) => edge.node !== name);
    }
    if (state.selectedNode === name) state.selectedNode = null;
    if (state.pendingPathStart === name) state.pendingPathStart = null;
    updateStats();
    render();
    showToast(`Deleted ${name}`);
  }

  function addPath(startName, endName) {
    if (startName === endName) {
      showToast('Start and destination must be different', true);
      return;
    }
    const startEntry = findNodeByName(startName);
    const endEntry = findNodeByName(endName);
    if (!startEntry || !endEntry) {
      showToast('Both start and destination nodes must exist', true);
      return;
    }
    const edgeId = `${startName}_${endName}`;
    startEntry.node.edges = startEntry.node.edges || [];
    if (startEntry.node.edges.some((e) => e.edge_id === edgeId)) {
      showToast(`Path ${edgeId} already exists`, true);
      return;
    }
    pushHistory();
    const edge = makeEdgeTemplate(startEntry.meta.map || '');
    edge.edge_id = edgeId;
    edge.node = endName;
    startEntry.node.edges.push(edge);
    updateStats();
    render();
    showToast(`Added path ${edgeId}`);
  }

  function deletePath(startName, endName) {
    const targets = new Set([`${startName}_${endName}`, `${endName}_${startName}`]);
    let removed = 0;
    for (const entry of state.nodeList) {
      const edges = entry.node.edges || [];
      const next = edges.filter((edge) => !targets.has(edge.edge_id));
      removed += edges.length - next.length;
      if (next.length !== edges.length) {
        if (removed === edges.length - next.length) pushHistory();
        entry.node.edges = next;
      }
    }
    if (removed > 0) {
      updateStats();
      render();
      showToast(`Removed ${removed} path(s)`);
    } else {
      showToast(`No path found between ${startName} and ${endName}`, true);
    }
  }

  function render() {
    const rect = el.canvas.getBoundingClientRect();
    ctx.clearRect(0, 0, rect.width, rect.height);

    if (state.pgm) {
      ctx.imageSmoothingEnabled = state.zoom < 2;
      ctx.drawImage(
        state.pgm.canvas,
        state.panX,
        state.panY,
        state.pgm.width * state.zoom,
        state.pgm.height * state.zoom
      );
    }

    const posByName = new Map();
    for (const entry of state.nodeList) {
      const p = entry.node.pose.position;
      posByName.set(entry.meta.node, worldToScreen(Number(p.x), Number(p.y)));
    }

    // Draw edges
    const radius = Math.max(5.5, Math.min(11, 8.5 * Math.sqrt(state.zoom * 1.4)));
    for (const entry of state.nodeList) {
      const srcName = entry.meta.node;
      const src = posByName.get(srcName);
      if (!src) continue;
      for (const edge of entry.node.edges || []) {
        const dstName = edge.node;
        const dst = posByName.get(dstName);
        if (!dst) continue;
        const highlighted =
          srcName === state.selectedNode ||
          dstName === state.selectedNode ||
          srcName === state.hoveredNode ||
          dstName === state.hoveredNode;

        ctx.beginPath();
        ctx.moveTo(src.x, src.y);
        ctx.lineTo(dst.x, dst.y);
        ctx.strokeStyle = highlighted ? '#f59e0b' : '#1e293b';
        ctx.lineWidth = highlighted ? 2.2 : 1.25;
        ctx.stroke();

        if (state.showArrows) {
          const angle = Math.atan2(dst.y - src.y, dst.x - src.x);
          const dist = Math.hypot(dst.x - src.x, dst.y - src.y);
          if (dist > radius * 2.2) {
            const ax = dst.x - Math.cos(angle) * (radius + 2);
            const ay = dst.y - Math.sin(angle) * (radius + 2);
            const size = 5;
            ctx.beginPath();
            ctx.moveTo(ax, ay);
            ctx.lineTo(ax - size * Math.cos(angle - 0.5), ay - size * Math.sin(angle - 0.5));
            ctx.lineTo(ax - size * Math.cos(angle + 0.5), ay - size * Math.sin(angle + 0.5));
            ctx.closePath();
            ctx.fillStyle = highlighted ? '#f59e0b' : '#334155';
            ctx.fill();
          }
        }
      }
    }

    // Draw nodes
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const fontSize = Math.max(7, Math.min(11, Math.round(radius * 0.9)));
    ctx.font = `600 ${fontSize}px ui-monospace, SFMono-Regular, Menlo, monospace`;

    for (const entry of state.nodeList) {
      const name = entry.meta.node;
      const pt = posByName.get(name);
      if (!pt) continue;

      const isSelected = name === state.selectedNode;
      const isHovered = name === state.hoveredNode;
      const isPending = name === state.pendingPathStart;

      ctx.beginPath();
      ctx.arc(pt.x, pt.y, isHovered || isSelected || isPending ? radius + 2 : radius, 0, Math.PI * 2);
      ctx.fillStyle = isPending ? '#16a34a' : isSelected ? '#f59e0b' : '#2563eb';
      ctx.fill();
      ctx.lineWidth = isHovered || isSelected || isPending ? 2 : 1;
      ctx.strokeStyle = '#ffffff';
      ctx.stroke();

      if (state.showLabels) {
        const label = name.startsWith('WayPoint') ? name.slice(8) : name;
        ctx.fillStyle = '#ffffff';
        ctx.fillText(label, pt.x, pt.y + 0.5);
      }
    }
  }

  function setTool(tool) {
    state.tool = tool;
    state.pendingPathStart = null;
    document.querySelectorAll('.tool-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.tool === tool);
    });
    el.canvas.className = `tool-${tool}`;
    el.toolHint.textContent = TOOL_HINTS[tool] || '';
    render();
  }

  function zoomAt(factor, sx, sy) {
    const prevZoom = state.zoom;
    const nextZoom = Math.max(0.05, Math.min(20, prevZoom * factor));
    state.panX = sx - ((sx - state.panX) * nextZoom) / prevZoom;
    state.panY = sy - ((sy - state.panY) * nextZoom) / prevZoom;
    state.zoom = nextZoom;
    el.statusZoom.textContent = `Zoom: ${Math.round(state.zoom * 100)}%`;
    render();
  }

  // Event bindings
  document.querySelectorAll('.tool-btn').forEach((btn) => {
    btn.addEventListener('click', () => setTool(btn.dataset.tool));
  });

  el.canvas.addEventListener('pointerdown', (e) => {
    const rect = el.canvas.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const hit = findNodeAtScreen(sx, sy);
    const world = screenToWorld(sx, sy);

    if (e.button === 1 || e.shiftKey) {
      state.dragging = { mode: 'pan', startX: sx, startY: sy, panX: state.panX, panY: state.panY };
      el.canvas.classList.add('dragging');
      return;
    }

    if (state.tool === 'select') {
      if (hit) {
        state.selectedNode = hit.meta.node;
        populateNodeForm(hit);
        pushHistory();
        state.dragging = { mode: 'node', entry: hit, moved: false };
        render();
      } else {
        state.dragging = { mode: 'pan', startX: sx, startY: sy, panX: state.panX, panY: state.panY };
        el.canvas.classList.add('dragging');
      }
    } else if (state.tool === 'add-node') {
      addNodeAt(world.x, world.y);
    } else if (state.tool === 'delete-node') {
      if (hit) deleteNodeByName(hit.meta.node);
    } else if (state.tool === 'add-path' || state.tool === 'delete-path') {
      if (!hit) {
        state.pendingPathStart = null;
        render();
        return;
      }
      const name = hit.meta.node;
      if (!state.pendingPathStart) {
        state.pendingPathStart = name;
        el.pathStart.value = name;
        showToast(`Start: ${name} — click destination node`);
        render();
      } else {
        const start = state.pendingPathStart;
        state.pendingPathStart = null;
        el.pathEnd.value = name;
        if (state.tool === 'add-path') addPath(start, name);
        else deletePath(start, name);
      }
    }
  });

  window.addEventListener('pointermove', (e) => {
    const rect = el.canvas.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;

    if (state.dragging) {
      if (state.dragging.mode === 'pan') {
        state.panX = state.dragging.panX + (sx - state.dragging.startX);
        state.panY = state.dragging.panY + (sy - state.dragging.startY);
        render();
      } else if (state.dragging.mode === 'node') {
        const w = screenToWorld(sx, sy);
        state.dragging.entry.node.pose.position.x = Number(w.x.toFixed(4));
        state.dragging.entry.node.pose.position.y = Number(w.y.toFixed(4));
        state.dragging.moved = true;
        populateNodeForm(state.dragging.entry);
        render();
      }
      return;
    }

    if (sx >= 0 && sy >= 0 && sx <= rect.width && sy <= rect.height) {
      if (state.pgm || state.nodeList.length > 0) {
        const w = screenToWorld(sx, sy);
        el.statusCoords.textContent = `x: ${w.x.toFixed(2)}, y: ${w.y.toFixed(2)}`;
      }
      const hit = findNodeAtScreen(sx, sy);
      const nextHover = hit ? hit.meta.node : null;
      if (nextHover !== state.hoveredNode) {
        state.hoveredNode = nextHover;
        el.statusHover.textContent = hit
          ? `${hit.meta.node} (${Number(hit.node.pose.position.x).toFixed(2)}, ${Number(hit.node.pose.position.y).toFixed(2)})`
          : 'Ready';
        render();
      }
    }
  });

  window.addEventListener('pointerup', () => {
    if (state.dragging && state.dragging.mode === 'node' && !state.dragging.moved) {
      state.history.pop();
      el.btnUndo.disabled = state.history.length === 0;
    }
    state.dragging = null;
    el.canvas.classList.remove('dragging');
  });

  el.canvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      const rect = el.canvas.getBoundingClientRect();
      zoomAt(e.deltaY < 0 ? 1.15 : 1 / 1.15, e.clientX - rect.left, e.clientY - rect.top);
    },
    { passive: false }
  );

  // Sidebar form buttons
  document.getElementById('btn-add-node').addEventListener('click', () => {
    const x = parseFloat(el.nodeX.value);
    const y = parseFloat(el.nodeY.value);
    if (Number.isNaN(x) || Number.isNaN(y)) {
      showToast('Enter numeric X and Y coordinates', true);
      return;
    }
    addNodeAt(x, y);
  });

  document.getElementById('btn-edit-node').addEventListener('click', () => {
    const name = el.nodeName.value.trim();
    const x = parseFloat(el.nodeX.value);
    const y = parseFloat(el.nodeY.value);
    const entry = findNodeByName(name);
    if (!entry) {
      showToast(`Node "${name}" not found`, true);
      return;
    }
    if (Number.isNaN(x) || Number.isNaN(y)) {
      showToast('Enter numeric X and Y coordinates', true);
      return;
    }
    pushHistory();
    entry.node.pose.position.x = x;
    entry.node.pose.position.y = y;
    state.selectedNode = name;
    render();
    showToast(`Updated ${name}`);
  });

  document.getElementById('btn-delete-node').addEventListener('click', () => {
    deleteNodeByName(el.nodeName.value.trim());
  });

  document.getElementById('btn-add-path').addEventListener('click', () => {
    addPath(el.pathStart.value.trim(), el.pathEnd.value.trim());
  });

  document.getElementById('btn-delete-path').addEventListener('click', () => {
    deletePath(el.pathStart.value.trim(), el.pathEnd.value.trim());
  });

  document.getElementById('btn-fit').addEventListener('click', fitMap);
  document.getElementById('btn-zoom-in').addEventListener('click', () => {
    const r = el.canvas.getBoundingClientRect();
    zoomAt(1.25, r.width / 2, r.height / 2);
  });
  document.getElementById('btn-zoom-out').addEventListener('click', () => {
    const r = el.canvas.getBoundingClientRect();
    zoomAt(0.8, r.width / 2, r.height / 2);
  });

  el.chkLabels.addEventListener('change', () => {
    state.showLabels = el.chkLabels.checked;
    render();
  });
  el.chkArrows.addEventListener('change', () => {
    state.showArrows = el.chkArrows.checked;
    render();
  });

  el.btnUndo.addEventListener('click', undo);
  window.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z' && !['INPUT', 'TEXTAREA'].includes(document.activeElement.tagName)) {
      e.preventDefault();
      undo();
    }
  });

  el.btnExport.addEventListener('click', () => {
    const yamlText = window.SimpleYAML.dump(state.nodeList) + '\n';
    const blob = new Blob([yamlText], { type: 'application/x-yaml' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = state.tmapName || 'map.tmap';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast(`Downloaded ${a.download}`);
  });

  // File loaders
  el.inputYaml.addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      const data = window.SimpleYAML.parse(await file.text());
      state.yamlMeta = data;
      state.resolution = Number(data.resolution) || 0.05;
      state.origin = [Number(data.origin[0]) || 0, Number(data.origin[1]) || 0];
      el.lblYaml.classList.add('loaded');
      el.lblYaml.querySelector('span').textContent = file.name;
      updateStats();
      fitMap();
      showToast(`Loaded ${file.name}`);
    } catch (err) {
      showToast(`YAML error: ${err.message}`, true);
    }
  });

  el.inputTmap.addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      const data = window.SimpleYAML.parse(await file.text());
      if (!Array.isArray(data)) throw new Error('Expected a YAML list of WayPoint nodes.');
      state.nodeList = data;
      state.tmapName = file.name;
      state.history = [];
      el.btnUndo.disabled = true;
      el.lblTmap.classList.add('loaded');
      el.lblTmap.querySelector('span').textContent = file.name;
      updateStats();
      render();
      showToast(`Loaded ${data.length} nodes from ${file.name}`);
    } catch (err) {
      showToast(`TMAP error: ${err.message}`, true);
    }
  });

  el.inputPgm.addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      state.pgm = window.PGMParser.parse(await file.arrayBuffer());
      el.lblPgm.classList.add('loaded');
      el.lblPgm.querySelector('span').textContent = file.name;
      updateStats();
      fitMap();
      showToast(`Loaded ${file.name} (${state.pgm.width}x${state.pgm.height})`);
    } catch (err) {
      showToast(`PGM error: ${err.message}`, true);
    }
  });

  async function loadRiseholmeExample() {
    const candidates = ['example/riseholme', '../example/riseholme'];
    let base = null;
    for (const c of candidates) {
      try {
        const res = await fetch(`${c}/riseholme.yaml`);
        if (res.ok) {
          base = c;
          break;
        }
      } catch (_) {
        // try next path
      }
    }
    if (!base) {
      showToast('Could not fetch example/riseholme files.', true);
      return;
    }
    try {
      const [yamlRes, tmapRes, pgmRes] = await Promise.all([
        fetch(`${base}/riseholme.yaml`),
        fetch(`${base}/riseholme.tmap`),
        fetch(`${base}/riseholme.pgm`),
      ]);
      const yamlData = window.SimpleYAML.parse(await yamlRes.text());
      const tmapData = window.SimpleYAML.parse(await tmapRes.text());
      const pgmData = window.PGMParser.parse(await pgmRes.arrayBuffer());

      state.yamlMeta = yamlData;
      state.resolution = Number(yamlData.resolution);
      state.origin = [Number(yamlData.origin[0]), Number(yamlData.origin[1])];
      state.nodeList = tmapData;
      state.tmapName = 'riseholme.tmap';
      state.pgm = pgmData;
      state.history = [];
      state.selectedNode = null;
      state.pendingPathStart = null;
      el.btnUndo.disabled = true;

      el.lblYaml.classList.add('loaded');
      el.lblYaml.querySelector('span').textContent = 'riseholme.yaml';
      el.lblTmap.classList.add('loaded');
      el.lblTmap.querySelector('span').textContent = 'riseholme.tmap';
      el.lblPgm.classList.add('loaded');
      el.lblPgm.querySelector('span').textContent = 'riseholme.pgm';

      updateStats();
      fitMap();
      showToast(`Loaded Riseholme (${tmapData.length} nodes)`);
    } catch (err) {
      showToast(`Failed to load example: ${err.message}`, true);
    }
  }

  document.getElementById('btn-load-example').addEventListener('click', loadRiseholmeExample);
  document.getElementById('btn-empty-example').addEventListener('click', loadRiseholmeExample);

  window.addEventListener('resize', resizeCanvas);
  resizeCanvas();
  updateStats();
  setTool('select');
})();
