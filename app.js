const canvas = document.getElementById("netCanvas");
const ctx = canvas.getContext("2d");

const nodeStat = document.getElementById("nodeStat");
const edgeStat = document.getElementById("edgeStat");
const costStat = document.getElementById("costStat");
const packetStat = document.getElementById("packetStat");
const routeView = document.getElementById("routeView");

const randomBtn = document.getElementById("randomBtn");
const solveBtn = document.getElementById("solveBtn");
const trafficBtn = document.getElementById("trafficBtn");
const clearBtn = document.getElementById("clearBtn");

const state = {
  nodes: [],
  edges: [],
  nextId: 1,
  pendingNode: null,
  sourceId: null,
  targetId: null,
  route: null,
  packets: [],
  packetDelivered: 0,
  runningTraffic: false,
  emitAccumulator: 0,
  lastTime: 0
};

const NODE_RADIUS = 15;

function toCanvas(event) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: ((event.clientX - rect.left) / rect.width) * canvas.width,
    y: ((event.clientY - rect.top) / rect.height) * canvas.height
  };
}

function nodeAt(x, y) {
  return state.nodes.find((n) => Math.hypot(n.x - x, n.y - y) <= NODE_RADIUS + 2) || null;
}

function nodeById(id) {
  return state.nodes.find((n) => n.id === id) || null;
}

function edgeExists(a, b) {
  return state.edges.some((e) => (e.a === a && e.b === b) || (e.a === b && e.b === a));
}

function addNode(x, y) {
  state.nodes.push({ id: state.nextId++, x, y });
}

function addEdge(a, b) {
  if (a === b || edgeExists(a, b)) {
    return;
  }
  const n1 = nodeById(a);
  const n2 = nodeById(b);
  if (!n1 || !n2) {
    return;
  }
  const latency = Math.max(1, Math.round(Math.hypot(n1.x - n2.x, n1.y - n2.y) / 38));
  state.edges.push({ a, b, latency });
}

function resetAll() {
  state.nodes = [];
  state.edges = [];
  state.nextId = 1;
  state.pendingNode = null;
  state.sourceId = null;
  state.targetId = null;
  state.route = null;
  state.packets = [];
  state.packetDelivered = 0;
  state.runningTraffic = false;
}

function buildAdjacency() {
  const map = new Map();
  state.nodes.forEach((n) => map.set(n.id, []));
  state.edges.forEach((e) => {
    map.get(e.a).push({ to: e.b, w: e.latency });
    map.get(e.b).push({ to: e.a, w: e.latency });
  });
  return map;
}

function solveShortestRoute() {
  if (!state.sourceId || !state.targetId || state.sourceId === state.targetId) {
    state.route = null;
    return;
  }

  const adj = buildAdjacency();
  const dist = {};
  const prev = {};
  const visited = new Set();

  state.nodes.forEach((n) => {
    dist[n.id] = Infinity;
    prev[n.id] = null;
  });
  dist[state.sourceId] = 0;

  while (visited.size < state.nodes.length) {
    let bestId = null;
    let best = Infinity;
    for (const n of state.nodes) {
      if (!visited.has(n.id) && dist[n.id] < best) {
        best = dist[n.id];
        bestId = n.id;
      }
    }
    if (bestId === null) {
      break;
    }
    if (bestId === state.targetId) {
      break;
    }

    visited.add(bestId);
    for (const next of adj.get(bestId)) {
      const cand = dist[bestId] + next.w;
      if (cand < dist[next.to]) {
        dist[next.to] = cand;
        prev[next.to] = bestId;
      }
    }
  }

  if (!Number.isFinite(dist[state.targetId])) {
    state.route = null;
    return;
  }

  const path = [];
  let cur = state.targetId;
  while (cur !== null) {
    path.unshift(cur);
    cur = prev[cur];
  }

  state.route = {
    nodes: path,
    cost: dist[state.targetId]
  };
}

function edgeKey(a, b) {
  return a < b ? `${a}-${b}` : `${b}-${a}`;
}

function routeEdgeSet() {
  const set = new Set();
  if (!state.route) {
    return set;
  }
  for (let i = 0; i < state.route.nodes.length - 1; i += 1) {
    set.add(edgeKey(state.route.nodes[i], state.route.nodes[i + 1]));
  }
  return set;
}

function spawnPacket() {
  if (!state.route || state.route.nodes.length < 2) {
    return;
  }
  state.packets.push({
    routeIndex: 0,
    progress: 0,
    speed: 0.55 + Math.random() * 0.6
  });
}

function updatePackets(dt) {
  if (!state.runningTraffic || !state.route || state.route.nodes.length < 2) {
    return;
  }

  state.emitAccumulator += dt;
  while (state.emitAccumulator > 0.6) {
    state.emitAccumulator -= 0.6;
    spawnPacket();
  }

  const route = state.route.nodes;
  for (let i = state.packets.length - 1; i >= 0; i -= 1) {
    const pkt = state.packets[i];
    pkt.progress += pkt.speed * dt;

    while (pkt.progress >= 1) {
      pkt.progress -= 1;
      pkt.routeIndex += 1;
      if (pkt.routeIndex >= route.length - 1) {
        state.packets.splice(i, 1);
        state.packetDelivered += 1;
        break;
      }
    }
  }
}

function drawBackground() {
  ctx.fillStyle = "#061522";
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.strokeStyle = "rgba(98, 164, 199, 0.12)";
  ctx.lineWidth = 1;
  for (let x = 0; x <= canvas.width; x += 45) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, canvas.height);
    ctx.stroke();
  }
  for (let y = 0; y <= canvas.height; y += 45) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(canvas.width, y);
    ctx.stroke();
  }
}

function drawEdges() {
  const highlighted = routeEdgeSet();

  state.edges.forEach((e) => {
    const a = nodeById(e.a);
    const b = nodeById(e.b);
    if (!a || !b) {
      return;
    }

    const key = edgeKey(e.a, e.b);
    const active = highlighted.has(key);

    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.lineWidth = active ? 3.2 : 1.6;
    ctx.strokeStyle = active ? "rgba(249, 178, 51, 0.95)" : "rgba(120, 173, 200, 0.62)";
    ctx.stroke();

    ctx.fillStyle = "#d9f2ff";
    ctx.font = "12px Consolas, Monaco, monospace";
    const mx = (a.x + b.x) / 2;
    const my = (a.y + b.y) / 2;
    ctx.fillText(`${e.latency}ms`, mx + 4, my - 4);
  });
}

function nodeColor(id) {
  if (id === state.sourceId) {
    return "#2bb3ff";
  }
  if (id === state.targetId) {
    return "#f9b233";
  }
  if (id === state.pendingNode) {
    return "#8fd9ff";
  }
  return "#e6f5ff";
}

function drawNodes() {
  state.nodes.forEach((n) => {
    ctx.beginPath();
    ctx.arc(n.x, n.y, NODE_RADIUS, 0, Math.PI * 2);
    ctx.fillStyle = nodeColor(n.id);
    ctx.fill();
    ctx.strokeStyle = "rgba(6, 20, 32, 0.9)";
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = "#04111a";
    ctx.font = "bold 12px Consolas, Monaco, monospace";
    const label = `R${n.id}`;
    const w = ctx.measureText(label).width;
    ctx.fillText(label, n.x - w / 2, n.y + 4);
  });
}

function drawPackets() {
  if (!state.route) {
    return;
  }
  const route = state.route.nodes;

  state.packets.forEach((pkt) => {
    const from = nodeById(route[pkt.routeIndex]);
    const to = nodeById(route[pkt.routeIndex + 1]);
    if (!from || !to) {
      return;
    }

    const x = from.x + (to.x - from.x) * pkt.progress;
    const y = from.y + (to.y - from.y) * pkt.progress;

    ctx.beginPath();
    ctx.arc(x, y, 5.2, 0, Math.PI * 2);
    ctx.fillStyle = "#7dffcf";
    ctx.shadowBlur = 10;
    ctx.shadowColor = "rgba(125, 255, 207, 0.9)";
    ctx.fill();
    ctx.shadowBlur = 0;
  });
}

function render() {
  drawBackground();
  drawEdges();
  drawNodes();
  drawPackets();
}

function updatePanel() {
  nodeStat.textContent = String(state.nodes.length);
  edgeStat.textContent = String(state.edges.length);
  packetStat.textContent = String(state.packetDelivered);

  if (state.route) {
    costStat.textContent = `${state.route.cost} ms`;
    routeView.textContent = `Source R${state.sourceId} -> Target R${state.targetId}\nPath: ${state.route.nodes.map((id) => `R${id}`).join(" -> ")}\nCost: ${state.route.cost}ms`;
  } else {
    costStat.textContent = "-";
    routeView.textContent = "Run route solver to view path.";
  }

  trafficBtn.textContent = state.runningTraffic ? "Stop Traffic" : "Start Traffic";
}

function randomBetween(min, max) {
  return min + Math.random() * (max - min);
}

function randomInt(max) {
  return Math.floor(Math.random() * max);
}

function buildRandomTopology() {
  resetAll();

  const n = 11;
  for (let i = 0; i < n; i += 1) {
    addNode(randomBetween(95, canvas.width - 95), randomBetween(85, canvas.height - 85));
  }

  for (let i = 1; i < n; i += 1) {
    addEdge(state.nodes[i - 1].id, state.nodes[i].id);
  }

  let attempts = 0;
  while (state.edges.length < 20 && attempts < 140) {
    attempts += 1;
    const a = state.nodes[randomInt(state.nodes.length)].id;
    const b = state.nodes[randomInt(state.nodes.length)].id;
    addEdge(a, b);
  }

  state.sourceId = state.nodes[0].id;
  state.targetId = state.nodes[state.nodes.length - 1].id;
  solveShortestRoute();
}

canvas.addEventListener("click", (event) => {
  const p = toCanvas(event);
  const hit = nodeAt(p.x, p.y);

  if (!hit) {
    addNode(p.x, p.y);
    state.route = null;
    updatePanel();
    render();
    return;
  }

  if (event.shiftKey) {
    state.sourceId = hit.id;
    state.route = null;
    updatePanel();
    render();
    return;
  }

  if (event.altKey) {
    state.targetId = hit.id;
    state.route = null;
    updatePanel();
    render();
    return;
  }

  if (!state.pendingNode) {
    state.pendingNode = hit.id;
  } else if (state.pendingNode === hit.id) {
    state.pendingNode = null;
  } else {
    addEdge(state.pendingNode, hit.id);
    state.pendingNode = null;
    state.route = null;
  }

  updatePanel();
  render();
});

randomBtn.addEventListener("click", () => {
  buildRandomTopology();
  updatePanel();
  render();
});

solveBtn.addEventListener("click", () => {
  solveShortestRoute();
  updatePanel();
  render();
});

trafficBtn.addEventListener("click", () => {
  state.runningTraffic = !state.runningTraffic;
  if (!state.runningTraffic) {
    state.packets = [];
  }
  updatePanel();
  render();
});

clearBtn.addEventListener("click", () => {
  resetAll();
  updatePanel();
  render();
});

function animate(ts) {
  if (!state.lastTime) {
    state.lastTime = ts;
  }
  const dt = Math.min(0.1, (ts - state.lastTime) / 1000);
  state.lastTime = ts;

  updatePackets(dt);
  render();
  requestAnimationFrame(animate);
}

buildRandomTopology();
updatePanel();
requestAnimationFrame(animate);
