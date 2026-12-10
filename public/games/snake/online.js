// NIGHT SNAKE — lightweight online arena
const socket = io();
const $ = id => document.getElementById(id);
const canvas = $("gameCanvas"), ctx = canvas.getContext("2d");
const mini = $("minimap"), mctx = mini.getContext("2d");
let currentRoom = null, roomInfo = null, matchRunning = false, worldSize = 3500;
let snakes = [], foods = new Map(), displayed = new Map();
let width = innerWidth, height = innerHeight, camera = { x: 0, y: 0 };
let animationId = 0, lastFrame = 0, lastHud = 0, steerAngle = 0;
let spaceHeld = false, pointers = new Set(), lastInput = 0, busy = false;
const banner = document.createElement("div");
banner.style.cssText = "position:absolute;top:85px;left:50%;transform:translateX(-50%);padding:10px 16px;background:#090b15dd;border-radius:10px;color:#fff;font-weight:bold;text-align:center;pointer-events:none;";
banner.hidden = true;
$("gameScreen").appendChild(banner);

function setButtons() {
    $("createRoomBtn").disabled = !socket.connected || busy;
    $("joinRoomBtn").disabled = !socket.connected || busy;
    $("startMatchBtn").disabled = !socket.connected || busy || !roomInfo || roomInfo.hostId !== socket.id || roomInfo.players.length < 2 || roomInfo.started;
}
function showMessage(s) { $("lobbyMessage").textContent = s; }
function showRoom(code) {
    currentRoom = code;
    $("roomCodeDisplay").textContent = code;
    $("lobbyPanel").hidden = true; $("roomPanel").hidden = false;
    setButtons();
}
function stopGame() {
    matchRunning = false; cancelAnimationFrame(animationId);
    $("gameScreen").hidden = true; banner.hidden = true;
    spaceHeld = false; pointers.clear(); displayed.clear(); foods.clear(); snakes = [];
    $("boostBtn").classList.remove("boosting");
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
}
function showLobby() {
    stopGame(); currentRoom = null; roomInfo = null; busy = false;
    $("roomPanel").hidden = true; $("lobbyPanel").hidden = false;
    $("playerList").replaceChildren(); showMessage(""); setButtons();
}
function roomRequest(event, data) {
    if (!socket.connected || busy) return;
    busy = true; setButtons(); showMessage("");
    socket.timeout(5000).emit(event, data, (err, result) => {
        busy = false;
        if (!err && result?.success) showRoom(result.code);
        else showMessage(result?.message || "Request timed out. Try again.");
        setButtons();
    });
}
socket.on("connect", () => {
    $("connectionStatus").textContent = "● CONNECTED";
    $("connectionStatus").style.color = "#4ade80";
    showMessage(""); setButtons();
});
socket.on("disconnect", () => {
    $("connectionStatus").textContent = "● DISCONNECTED";
    $("connectionStatus").style.color = "#ef4444";
    showLobby(); showMessage("Connection lost. Reconnecting...");
});
$("createRoomBtn").onclick = () => roomRequest("snake:createRoom", { name: $("nickname").value });
$("joinRoomBtn").onclick = () => {
    const code = $("roomCode").value.trim().toUpperCase();
    if (!/^[0-9A-F]{6}$/.test(code)) return showMessage("Enter a valid six-character room code.");
    roomRequest("snake:joinRoom", { name: $("nickname").value, code });
};
$("roomCode").addEventListener("keydown", e => { if (e.key === "Enter") $("joinRoomBtn").click(); });
socket.on("snake:roomUpdate", room => {
    if (room.code !== currentRoom) return;
    roomInfo = room;
    $("playerCount").textContent = `PLAYERS (${room.players.length}/${room.maxPlayers})`;
    const list = $("playerList"); list.replaceChildren();
    for (const p of room.players) {
        const row = document.createElement("div"); row.className = "room-player";
        const dot = document.createElement("span"); dot.className = "player-dot"; dot.style.backgroundColor = p.color;
        const name = document.createElement("span"); name.className = "player-name"; name.textContent = p.name + (p.id === socket.id ? " (You)" : "");
        const tag = document.createElement("span"); tag.className = "player-tag"; tag.textContent = p.id === room.hostId ? "HOST" : "PLAYER";
        row.append(dot, name, tag); list.appendChild(row);
    }
    $("roomStatus").textContent = room.started ? "Match started!" : room.players.length < 2 ? "Waiting for friends to join..." : room.hostId === socket.id ? "Ready! Start a match." : "Waiting for host...";
    setButtons();
});
$("copyCodeBtn").onclick = async () => {
    if (!currentRoom) return;
    try { await navigator.clipboard.writeText(currentRoom); $("copyCodeBtn").textContent = "COPIED!"; setTimeout(() => $("copyCodeBtn").textContent = "COPY ROOM CODE", 1200); }
    catch { $("roomStatus").textContent = `Room code: ${currentRoom}`; }
};
function leave() { if (socket.connected) socket.emit("snake:leaveRoom"); showLobby(); }
$("leaveRoomBtn").onclick = leave; $("exitBtn").onclick = leave;
$("startMatchBtn").onclick = () => {
    if (!currentRoom || !socket.connected || busy) return;
    busy = true; setButtons();
    socket.timeout(5000).emit("snake:startMatch", (err, result) => {
        busy = false; setButtons();
        if (err || !result?.success) $("roomStatus").textContent = result?.message || "Unable to start match.";
    });
};
function resizeCanvas() {
    width = innerWidth; height = innerHeight;
    const dpr = Math.min(devicePixelRatio || 1, 1.5);
    canvas.width = Math.round(width * dpr); canvas.height = Math.round(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
window.addEventListener("resize", resizeCanvas);
$("fullscreenBtn").onclick = async () => {
    try { if (document.fullscreenElement) await document.exitFullscreen(); else await $("gameScreen").requestFullscreen(); } catch {}
};
socket.on("snake:matchStarted", data => {
    if (!currentRoom) return;
    stopGame(); worldSize = data.worldSize; snakes = data.snakes;
    foods = new Map(data.foods.map(f => [f.id, f]));
    const me = snakes.find(s => s.id === socket.id); steerAngle = me?.angle || 0;
    $("gameScreen").hidden = false; matchRunning = true; lastFrame = performance.now(); lastHud = 0; lastInput = 0;
    resizeCanvas(); updateHud(); animationId = requestAnimationFrame(renderGame);
});
socket.on("snake:gameState", data => { if (matchRunning) snakes = data.snakes; });
socket.on("snake:foodDelta", data => {
    if (!matchRunning) return;
    for (const id of data.removed) foods.delete(id);
    for (const f of data.added) foods.set(f.id, f);
});
socket.on("snake:matchEnded", result => {
    if (!currentRoom) return;
    stopGame(); if (roomInfo) roomInfo.started = false;
    $("roomStatus").textContent = result.winnerId === socket.id ? "YOU WIN! Start another match when ready." : result.winner ? `${result.winner} wins! Ready for a rematch?` : "Draw! Ready for a rematch?";
    setButtons();
});
function steer(e) {
    if (!matchRunning) return;
    const rect = canvas.getBoundingClientRect();
    const dx = e.clientX - rect.left - width / 2, dy = e.clientY - rect.top - height / 2;
    if (Math.hypot(dx, dy) > 8) steerAngle = Math.atan2(dy, dx);
}
canvas.addEventListener("pointermove", steer);
canvas.addEventListener("pointerdown", e => {
    steer(e);
    if (matchRunning) { canvas.setPointerCapture(e.pointerId); if (e.pointerType === "mouse" && e.button === 0) pointers.add(e.pointerId); }
});
$("boostBtn").addEventListener("pointerdown", e => {
    if (!matchRunning) return;
    e.preventDefault(); pointers.add(e.pointerId); $("boostBtn").setPointerCapture(e.pointerId);
});
function release(e) { pointers.delete(e.pointerId); }
window.addEventListener("pointerup", release); window.addEventListener("pointercancel", release);
canvas.addEventListener("lostpointercapture", release); $("boostBtn").addEventListener("lostpointercapture", release);
window.addEventListener("keydown", e => { if (matchRunning && e.code === "Space") { e.preventDefault(); spaceHeld = true; } });
window.addEventListener("keyup", e => { if (e.code === "Space") spaceHeld = false; });
window.addEventListener("blur", () => { spaceHeld = false; pointers.clear(); });
// Use a heartbeat so the latest steering direction is eventually delivered even if a packet drops.
setInterval(() => {
    if (!matchRunning || !socket.connected) return;
    const now = performance.now();
    if (now - lastInput < 30) return;
    lastInput = now;
    socket.volatile.emit("snake:input", { angle: steerAngle, boost: spaceHeld || pointers.size > 0 });
}, 50);

function smoothSnakes(dt) {
    const alpha = 1 - Math.exp(-dt * 22);
    const active = new Set();
    for (const s of snakes) {
        if (!s.alive) continue;
        active.add(s.id);
        let d = displayed.get(s.id);
        if (!d) { displayed.set(s.id, { x:s.x, y:s.y, angle:s.angle, radius:s.radius, body:s.body.map(p => ({...p})) }); continue; }
        d.x += (s.x - d.x) * alpha; d.y += (s.y - d.y) * alpha;
        d.angle += Math.atan2(Math.sin(s.angle - d.angle), Math.cos(s.angle - d.angle)) * alpha;
        d.radius += (s.radius - d.radius) * alpha;
        d.body.length = s.body.length;
        for (let i = 0; i < s.body.length; i++) {
            const p = s.body[i];
            if (!d.body[i]) d.body[i] = {...p};
            else { d.body[i].x += (p.x - d.body[i].x) * alpha; d.body[i].y += (p.y - d.body[i].y) * alpha; }
        }
    }
    for (const id of displayed.keys()) if (!active.has(id)) displayed.delete(id);
}
function visible(x, y, pad = 40) {
    return x >= camera.x - pad && x <= camera.x + width + pad && y >= camera.y - pad && y <= camera.y + height + pad;
}
function drawArena() {
    ctx.fillStyle = "#080a12"; ctx.fillRect(0, 0, width, height);
    ctx.save(); ctx.translate(-camera.x, -camera.y);
    ctx.fillStyle = "#101321"; ctx.fillRect(0, 0, worldSize, worldSize);
    const step = 50, x0 = Math.max(0, Math.floor(camera.x / step) * step), y0 = Math.max(0, Math.floor(camera.y / step) * step);
    const x1 = Math.min(worldSize, camera.x + width + step), y1 = Math.min(worldSize, camera.y + height + step);
    ctx.strokeStyle = "#25283b"; ctx.lineWidth = 1; ctx.beginPath();
    for (let x = x0; x <= x1; x += step) { ctx.moveTo(x, y0); ctx.lineTo(x, y1); }
    for (let y = y0; y <= y1; y += step) { ctx.moveTo(x0, y); ctx.lineTo(x1, y); }
    ctx.stroke(); ctx.strokeStyle = "#ef4444"; ctx.lineWidth = 6; ctx.strokeRect(0, 0, worldSize, worldSize);
    for (const f of foods.values()) {
        if (!visible(f.x, f.y, 15)) continue;
        ctx.beginPath(); ctx.arc(f.x, f.y, f.radius * 1.9, 0, Math.PI * 2); ctx.fillStyle = f.color + "22"; ctx.fill();
        ctx.beginPath(); ctx.arc(f.x, f.y, f.radius, 0, Math.PI * 2); ctx.fillStyle = f.color; ctx.fill();
    }
    for (const s of snakes) {
        const d = displayed.get(s.id); if (!d) continue;
        for (let i = d.body.length - 1; i >= 0; i--) {
            const p = d.body[i]; if (!visible(p.x, p.y, d.radius + 8)) continue;
            ctx.beginPath(); ctx.arc(p.x, p.y, d.radius, 0, Math.PI * 2); ctx.fillStyle = s.color; ctx.fill();
            if (i % 3 === 0) { ctx.beginPath(); ctx.arc(p.x - 2, p.y - 3, d.radius * .36, 0, Math.PI * 2); ctx.fillStyle = "#ffffff25"; ctx.fill(); }
        }
        if (!visible(d.x, d.y)) continue;
        if (s.boosting) { ctx.beginPath(); ctx.arc(d.x, d.y, d.radius * 1.7, 0, Math.PI * 2); ctx.strokeStyle = s.color + "88"; ctx.lineWidth = 3; ctx.stroke(); }
        ctx.save(); ctx.translate(d.x, d.y); ctx.rotate(d.angle);
        for (const side of [-1, 1]) {
            ctx.beginPath(); ctx.arc(d.radius * .4, side * d.radius * .48, d.radius * .36, 0, Math.PI * 2); ctx.fillStyle = "white"; ctx.fill();
            ctx.beginPath(); ctx.arc(d.radius * .55, side * d.radius * .48, d.radius * .17, 0, Math.PI * 2); ctx.fillStyle = "#111827"; ctx.fill();
        }
        ctx.restore();
        ctx.font = "bold 14px Segoe UI"; ctx.textAlign = "center"; ctx.fillStyle = "white";
        ctx.fillText(s.name + (s.id === socket.id ? " (You)" : ""), d.x, d.y - d.radius - 13);
    }
    ctx.restore();
}
function updateHud() {
    const me = snakes.find(s => s.id === socket.id);
    const ranks = snakes.filter(s => s.alive).sort((a,b) => b.length - a.length);
    $("lengthValue").textContent = me?.length ?? 0; $("killValue").textContent = me?.kills ?? 0;
    $("rankValue").textContent = me?.alive ? `#${ranks.indexOf(me) + 1}` : "--";
    $("boostFill").style.width = `${me?.boost ?? 0}%`; $("boostBtn").classList.toggle("boosting", !!me?.boosting);
    const list = $("leaderboardList"); list.replaceChildren();
    ranks.forEach((s,i) => {
        const row = document.createElement("div"); row.className = "leaderboard-row" + (s.id === socket.id ? " me" : "");
        for (const [cls, text] of [["rank", `${i+1}.`], ["name", s.name], ["score", s.length]]) {
            const span = document.createElement("span"); span.className = cls; span.textContent = text; row.appendChild(span);
        }
        list.appendChild(row);
    });
    banner.hidden = !!me?.alive; banner.textContent = "Eliminated — spectating until the match ends";
    mctx.clearRect(0,0,mini.width,mini.height); mctx.fillStyle = "#090b15"; mctx.fillRect(0,0,mini.width,mini.height);
    const margin = 24, scale = (mini.width - 2*margin) / worldSize;
    mctx.strokeStyle = "#a78bfa55"; mctx.strokeRect(margin,margin,worldSize*scale,worldSize*scale);
    for (const s of ranks) { mctx.beginPath(); mctx.arc(margin+s.x*scale,margin+s.y*scale,s.id===socket.id?4:2.5,0,Math.PI*2); mctx.fillStyle=s.color; mctx.fill(); }
}
function renderGame(now) {
    if (!matchRunning) return;
    const dt = Math.min(.05, Math.max(0, (now - lastFrame)/1000)); lastFrame = now;
    smoothSnakes(dt);
    const follow = displayed.get(socket.id) || displayed.values().next().value;
    if (follow) { camera.x = follow.x - width/2; camera.y = follow.y - height/2; }
    drawArena();
    if (now - lastHud >= 150) { updateHud(); lastHud = now; }
    animationId = requestAnimationFrame(renderGame);
}
setButtons();
