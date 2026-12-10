const { randomBytes } = require("node:crypto");

module.exports = function setupSnakeMultiplayer(io) {
    const rooms = new Map();
    const MAX_PLAYERS = 8;
    const WORLD_SIZE = 3500;
    const FOOD_COUNT = 850;
    const START_LENGTH = 25;
    const MAX_LENGTH = 500;
    const TICK_RATE = 30;
    const COLORS = ["#a78bfa", "#22d3ee", "#4ade80", "#f472b6", "#facc15", "#fb923c", "#ef4444", "#818cf8"];
    const channel = room => `snake:${room.code}`;
    const getRoom = socket => rooms.get(socket.data.snakeRoom);
    const nameOf = data => String(data?.name || "Night Owl").trim().slice(0, 16) || "Night Owl";
    const angleDiff = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));
    const clamp = (n, min, max) => Math.max(min, Math.min(max, n));

    function broadcastRoom(room) {
        io.to(channel(room)).emit("snake:roomUpdate", {
            code: room.code, players: [...room.players.values()], maxPlayers: MAX_PLAYERS,
            hostId: room.hostId, started: room.started
        });
    }

    function addPlayer(room, socket, data) {
        const used = new Set([...room.players.values()].map(p => p.color));
        room.players.set(socket.id, { id: socket.id, name: nameOf(data), color: COLORS.find(c => !used.has(c)) || COLORS[0] });
        socket.data.snakeRoom = room.code;
        socket.join(channel(room));
    }

    function finishMatch(room) {
        if (!room.started) return;
        const alive = [...room.snakes.values()].filter(s => s.alive);
        if (alive.length > 1) return;
        room.started = false;
        const winner = alive[0];
        const result = { winner: winner ? winner.name : null, winnerId: winner?.id || null };
        broadcastRoom(room);
        io.to(channel(room)).emit("snake:matchEnded", result);
        room.snakes.clear();
        room.foods.clear();
        room.added.length = 0;
        room.removed.length = 0;
    }

    function leaveRoom(socket) {
        const room = getRoom(socket);
        if (!room) return;
        room.players.delete(socket.id);
        room.snakes.delete(socket.id);
        socket.leave(channel(room));
        delete socket.data.snakeRoom;
        if (!room.players.size) { rooms.delete(room.code); return; }
        if (room.hostId === socket.id) room.hostId = room.players.keys().next().value;
        if (room.started && [...room.snakes.values()].filter(s => s.alive).length <= 1) finishMatch(room);
        else broadcastRoom(room);
    }

    function addFood(room, x, y, color, value, dropped = false, radius = 4) {
        const f = { id: ++room.foodId, x, y, color, value, dropped, radius };
        room.foods.set(f.id, f);
        room.added.push(f);
    }
    function randomFood(room) {
        const radius = 3 + Math.random() * 4;
        addFood(room, 30 + Math.random() * (WORLD_SIZE - 60), 30 + Math.random() * (WORLD_SIZE - 60),
            COLORS[Math.floor(Math.random() * COLORS.length)], Math.ceil(radius / 2), false, radius);
    }
    function createSnake(p, index, count) {
        const a = index / count * Math.PI * 2;
        const x = WORLD_SIZE / 2 + Math.cos(a) * 550;
        const y = WORLD_SIZE / 2 + Math.sin(a) * 550;
        const angle = a + Math.PI / 2;
        return { ...p, x, y, angle, targetAngle: angle, radius: 12, spacing: 7,
            body: Array.from({ length: START_LENGTH }, (_, i) => ({ x: x - Math.cos(angle) * i * 7, y: y - Math.sin(angle) * i * 7 })),
            alive: true, kills: 0, boost: 100, boosting: false, wantsBoost: false,
            boostLocked: false, loss: 0, lastInput: 0 };
    }
    function resizeSnake(s) {
        s.radius = Math.min(30, 12 + Math.sqrt(Math.max(0, s.body.length - START_LENGTH)) * 0.35);
        s.spacing = s.radius * 0.58;
    }
    function updateSnake(room, s, dt, now) {
        if (!s.alive) return;
        if (now - s.lastInput > 600) s.wantsBoost = false;
        if (!s.wantsBoost) s.boostLocked = false;
        if (s.wantsBoost && (s.boost <= 0 || s.body.length <= START_LENGTH)) s.boostLocked = true;
        s.boosting = s.wantsBoost && !s.boostLocked;
        if (s.boosting) {
            s.boost = Math.max(0, s.boost - 28 * dt);
            s.loss += 6 * dt;
            while (s.loss >= 1 && s.body.length > START_LENGTH) {
                const tail = s.body.pop(); s.loss--;
                if (room.foods.size < FOOD_COUNT + 300) addFood(room, tail.x, tail.y, s.color, 1, true, 3);
            }
            resizeSnake(s);
        } else {
            s.boost = Math.min(100, s.boost + 16 * dt);
            s.loss = 0;
        }
        s.angle += clamp(angleDiff(s.targetAngle, s.angle), -5 * dt, 5 * dt);
        const speed = s.boosting ? 290 : 160;
        s.x += Math.cos(s.angle) * speed * dt;
        s.y += Math.sin(s.angle) * speed * dt;
        s.body[0].x = s.x; s.body[0].y = s.y;
        for (let i = 1; i < s.body.length; i++) {
            const p = s.body[i - 1], c = s.body[i];
            const dx = p.x - c.x, dy = p.y - c.y, d = Math.hypot(dx, dy);
            if (d > s.spacing) { const r = (d - s.spacing) / d; c.x += dx * r; c.y += dy * r; }
        }
        for (const [id, food] of room.foods) {
            const dx = s.x - food.x, dy = s.y - food.y;
            if (dx * dx + dy * dy >= (s.radius + food.radius) ** 2) continue;
            room.foods.delete(id); room.removed.push(id);
            const tail = s.body[s.body.length - 1];
            for (let i = 0; i < food.value && s.body.length < MAX_LENGTH; i++) s.body.push({ ...tail });
            resizeSnake(s);
            if (!food.dropped) room.replacements++;
        }
    }
    function checkCollisions(room) {
        const snakes = [...room.snakes.values()].filter(s => s.alive);
        const dead = new Map();
        for (const s of snakes) {
            if (s.x <= s.radius || s.y <= s.radius || s.x >= WORLD_SIZE - s.radius || s.y >= WORLD_SIZE - s.radius) { dead.set(s, null); continue; }
            for (const other of snakes) {
                if (other === s) continue;
                const r2 = ((s.radius + other.radius) * 0.85) ** 2;
                if (other.body.some(p => (s.x - p.x) ** 2 + (s.y - p.y) ** 2 < r2)) { dead.set(s, other); break; }
            }
        }
        for (const [s, killer] of dead) {
            s.alive = false; s.boosting = false;
            if (killer) killer.kills++;
            for (let i = 0; i < s.body.length && room.foods.size < FOOD_COUNT + 300; i += 4) {
                const p = s.body[i];
                addFood(room, clamp(p.x, 10, WORLD_SIZE - 10), clamp(p.y, 10, WORLD_SIZE - 10), s.color, 3, true, 5);
            }
        }
    }
    // Send only visible game properties, with rounded positions to reduce traffic.
    function snapshot(room) {
        const round = n => Math.round(n * 10) / 10;
        return [...room.snakes.values()].map(s => ({ id: s.id, name: s.name, color: s.color,
            x: round(s.x), y: round(s.y), angle: round(s.angle), radius: round(s.radius),
            alive: s.alive, kills: s.kills, boost: round(s.boost), boosting: s.boosting,
            length: s.body.length, body: s.alive ? s.body.map(p => ({ x: round(p.x), y: round(p.y) })) : [] }));
    }
    let tick = 0;
    setInterval(() => {
        tick++;
        const now = Date.now();
        for (const room of rooms.values()) {
            if (!room.started) continue;
            for (const s of room.snakes.values()) updateSnake(room, s, 1 / TICK_RATE, now);
            while (room.replacements > 0) { randomFood(room); room.replacements--; }
            checkCollisions(room);
            if ([...room.snakes.values()].filter(s => s.alive).length <= 1) { finishMatch(room); continue; }
            if (room.added.length || room.removed.length) {
                // A pellet may be added and eaten within the same tick.
                const removed = new Set(room.removed);
                io.to(channel(room)).emit("snake:foodDelta", { added: room.added.filter(f => !removed.has(f.id)), removed: room.removed });
                room.added = []; room.removed = [];
            }
            if (tick % 2 === 0) io.to(channel(room)).volatile.emit("snake:gameState", { snakes: snapshot(room) });
        }
    }, 1000 / TICK_RATE);

    io.on("connection", socket => {
        socket.on("snake:createRoom", (data, cb) => {
            if (typeof cb !== "function") return;
            leaveRoom(socket);
            let code;
            do { code = randomBytes(3).toString("hex").toUpperCase(); } while (rooms.has(code));
            const room = { code, hostId: socket.id, players: new Map(), snakes: new Map(), foods: new Map(), started: false,
                foodId: 0, added: [], removed: [], replacements: 0 };
            rooms.set(code, room); addPlayer(room, socket, data);
            cb({ success: true, code }); broadcastRoom(room);
        });
        socket.on("snake:joinRoom", (data, cb) => {
            if (typeof cb !== "function") return;
            const code = String(data?.code || "").trim().toUpperCase(), room = rooms.get(code);
            if (!room) return cb({ success: false, message: "Room not found." });
            if (room.started) return cb({ success: false, message: "Match already started." });
            if (getRoom(socket) === room) { cb({ success: true, code }); broadcastRoom(room); return; }
            if (room.players.size >= MAX_PLAYERS) return cb({ success: false, message: "Room is full." });
            leaveRoom(socket); addPlayer(room, socket, data);
            cb({ success: true, code }); broadcastRoom(room);
        });
        socket.on("snake:startMatch", cb => {
            if (typeof cb !== "function") return;
            const room = getRoom(socket);
            if (!room || room.hostId !== socket.id || room.started || room.players.size < 2)
                return cb({ success: false, message: "Only the host can start with at least two players." });
            room.snakes.clear(); room.foods.clear(); room.added = []; room.removed = []; room.foodId = 0; room.replacements = 0;
            for (let i = 0; i < FOOD_COUNT; i++) randomFood(room);
            room.added = [];
            [...room.players.values()].forEach((p, i) => room.snakes.set(p.id, createSnake(p, i, room.players.size)));
            room.started = true;
            cb({ success: true }); broadcastRoom(room);
            io.to(channel(room)).emit("snake:matchStarted", { worldSize: WORLD_SIZE, snakes: snapshot(room), foods: [...room.foods.values()] });
        });
        socket.on("snake:input", data => {
            const room = getRoom(socket), s = room?.snakes.get(socket.id);
            if (!room?.started || !s?.alive || !Number.isFinite(data?.angle)) return;
            const now = Date.now();
            if (now - s.lastInput < 15) return;
            s.lastInput = now; s.targetAngle = angleDiff(data.angle, 0); s.wantsBoost = data.boost === true;
        });
        socket.on("snake:leaveRoom", () => leaveRoom(socket));
        socket.on("disconnect", () => leaveRoom(socket));
    });
};
