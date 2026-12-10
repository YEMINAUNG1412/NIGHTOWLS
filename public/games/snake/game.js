
// ==============================
// NIGHT SNAKE - NIGHTOWLS
// ==============================

const $ = id => document.getElementById(id);

const canvas = $("gameCanvas");
const ctx = canvas.getContext("2d");

const previewCanvas = $("skinPreview");
const previewCtx = previewCanvas.getContext("2d");

const menu = $("menu");
const gameScreen = $("gameScreen");

const WORLD_SIZE = 5000;
const MIN_ZOOM = 0.45;
const MAX_ZOOM = 1;
const ZOOM_SMOOTHNESS = 3;

let cameraZoom = 1;
const FOOD_COUNT = 1500;
const BOT_COUNT = 12;
const BOT_VISION = 400;
const BOT_ATTACK_RANGE = 350;
const BOT_BOOST_MULTIPLIER = 1.7;
const BOT_TURN_SPEED = 5;

const BOT_NAMES = [
    "Shadow",
    "Venom",
    "Viper",
    "Ghost",
    "Phantom",
    "Cobra",
    "Reaper",
    "Hydra",
    "Nightmare",
    "Raven",
    "Zero",
    "Spectre"
];

let bots = [];
const RESPAWN_DELAY = 3000;
const NORMAL_SPEED = 160;
const BOOST_SPEED = 290;

const BOOST_DRAIN = 28;
const BOOST_RECOVERY = 16;

const MIN_LENGTH = 25;
const BOOST_LENGTH_COST = 6;

let spaceBoost = false;
let boostPointers = new Set();

let isBoosting = false;
let boostLocked = false;
let boostLossTimer = 0;

const minimapCanvas = $("minimap");
const minimapCtx = minimapCanvas.getContext("2d");

let leaderboardTimer = 0;

let matchStartTime = 0;

const FOOD_COLORS = [
    "#a78bfa",
    "#22d3ee",
    "#4ade80",
    "#f472b6",
    "#facc15",
    "#fb923c",
    "#ef4444"
];

let foods = [];

let highScore = Number(
    localStorage.getItem("nightSnakeHighScore") || 0
);

let selectedColor = "#a78bfa";
let running = false;
let animationId;
let lastTime = 0;

let viewWidth = window.innerWidth;
let viewHeight = window.innerHeight;

let player = null;

let camera = {
    x: 0,
    y: 0
};

let mouse = {
    x: viewWidth / 2 + 100,
    y: viewHeight / 2
};

// ==============================
// SKIN SELECTION
// ==============================

document.querySelectorAll(".skin").forEach(button => {

    button.addEventListener("click", () => {

        document.querySelectorAll(".skin").forEach(skin => {
            skin.classList.remove("active");
        });

        button.classList.add("active");

        selectedColor = button.dataset.color;

        drawPreview();

    });

});

// ==============================
// SNAKE PREVIEW
// ==============================

function drawPreview() {

    previewCtx.clearRect(0, 0, 300, 140);

    const points = [];

    for (let i = 0; i < 25; i++) {

        points.push({
            x: 255 - i * 9,
            y: 70 + Math.sin(i * 0.35) * 30
        });

    }

    drawSnake(
        previewCtx,
        points,
        selectedColor,
        11,
        -0.7
    );

}

drawPreview();

// ==============================
// CANVAS SIZE
// ==============================

function resizeCanvas() {

    viewWidth = window.innerWidth;
    viewHeight = window.innerHeight;

    const dpr = window.devicePixelRatio || 1;

    canvas.width = viewWidth * dpr;
    canvas.height = viewHeight * dpr;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    mouse.x = viewWidth / 2 + 100;
    mouse.y = viewHeight / 2;

}

window.addEventListener("resize", resizeCanvas);

resizeCanvas();

// ==============================
// CREATE PLAYER
// ==============================

function createPlayer() {

    const startX = WORLD_SIZE / 2;
    const startY = WORLD_SIZE / 2;

    const body = [];

    for (let i = 0; i < 25; i++) {

        body.push({
            x: startX - i * 7,
            y: startY
        });

    }

    return {

        name: $("nickname").value.trim() || "Night Owl",

        color: selectedColor,

        x: startX,
        y: startY,

        angle: 0,

        speed: 160,
        radius: 12,
        spacing: 7,

        body: body,

        kills: 0,
        score: 0,

        boost: 100

    };

}

// ==============================
// START GAME
// ==============================

function startGame() {

    notifications = [];
    particles = [];
    initializeAudio();

    cancelAnimationFrame(animationId);

    player = createPlayer();
    cameraZoom = 1;

    player.alive = true;

    resetBoost();

    matchStartTime = performance.now();

    initializeFood();
    initializeBots();

    updatePlayerStats();
    

    menu.hidden = true;
    gameScreen.hidden = false;

    $("gameOver").hidden = true;

    resizeCanvas();

    $("lengthValue").textContent = player.body.length;
    $("killValue").textContent = 0;
    leaderboardTimer = 0;

    updateLeaderboard();

    camera.x = player.x - viewWidth / 2;
    camera.y = player.y - viewHeight / 2;

    running = true;

    lastTime = performance.now();

    animationId = requestAnimationFrame(gameLoop);

}

$("playBtn").addEventListener("click", startGame);

$("nickname").addEventListener("keydown", event => {

    if (event.key === "Enter") {
        startGame();
    }

});

// ==============================
// MOUSE AND TOUCH CONTROLS
// ==============================

canvas.addEventListener("pointermove", event => {

    const rect = canvas.getBoundingClientRect();

    mouse.x = event.clientX - rect.left;
    mouse.y = event.clientY - rect.top;

});

canvas.addEventListener("pointerdown", event => {

    const rect = canvas.getBoundingClientRect();

    mouse.x = event.clientX - rect.left;
    mouse.y = event.clientY - rect.top;

    canvas.setPointerCapture(event.pointerId);

});

// ==============================
// SMOOTH MOVEMENT
// ==============================

function updatePlayer(dt) {

    const dx = mouse.x - viewWidth / 2;
    const dy = mouse.y - viewHeight / 2;

    if (Math.hypot(dx, dy) > 8) {

        const targetAngle = Math.atan2(dy, dx);

        let difference = targetAngle - player.angle;

        while (difference > Math.PI) {
            difference -= Math.PI * 2;
        }

        while (difference < -Math.PI) {
            difference += Math.PI * 2;
        }

        const maxTurn = 5 * dt;

        player.angle += Math.max(
            -maxTurn,
            Math.min(maxTurn, difference)
        );

    }

    // Move the snake head

    player.x += Math.cos(player.angle)
        * player.speed * dt;

    player.y += Math.sin(player.angle)
        * player.speed * dt;

    // Temporary arena boundary

    player.x = Math.max(
        player.radius,
        Math.min(WORLD_SIZE - player.radius, player.x)
    );

    player.y = Math.max(
        player.radius,
        Math.min(WORLD_SIZE - player.radius, player.y)
    );

    player.body[0].x = player.x;
    player.body[0].y = player.y;

    // Each body segment follows the previous segment

    for (let i = 1; i < player.body.length; i++) {

        const previous = player.body[i - 1];
        const current = player.body[i];

        const dx = previous.x - current.x;
        const dy = previous.y - current.y;

        const distance = Math.hypot(dx, dy);

        if (distance > player.spacing) {

            const ratio =
                (distance - player.spacing) / distance;

            current.x += dx * ratio;
            current.y += dy * ratio;

        }

    }

}

// ==============================
// CAMERA TRACKING
// ==============================

function updateCamera(dt) {

    const growth = Math.max(
        0,
        player.body.length - 25
    );

    const targetZoom = Math.max(
        MIN_ZOOM,
        Math.min(
            MAX_ZOOM,
            1 / (1 + Math.sqrt(growth) * 0.025)
        )
    );

    // Smooth camera zoom

    cameraZoom +=
        (targetZoom - cameraZoom) *
        Math.min(1, ZOOM_SMOOTHNESS * dt);

    // Keep the player centered

    camera.x =
        player.x - viewWidth / (2 * cameraZoom);

    camera.y =
        player.y - viewHeight / (2 * cameraZoom);

}

// ==============================
// DRAW ARENA
// ==============================

function drawArena() {

    ctx.fillStyle = "#080a12";

    ctx.fillRect(
        0, 0,
        viewWidth, viewHeight
    );

    ctx.save();

    ctx.scale(cameraZoom, cameraZoom);
    ctx.translate(-camera.x, -camera.y);

    ctx.fillStyle = "#101321";

    ctx.fillRect(
        0, 0,
        WORLD_SIZE, WORLD_SIZE
    );

    // Arena grid

    const gridSize = 50;

    const startX = Math.max(
        0,
        Math.floor(camera.x / gridSize) * gridSize
    );

    const startY = Math.max(
        0,
        Math.floor(camera.y / gridSize) * gridSize
    );

    const endX = Math.min(
        WORLD_SIZE,
        camera.x + viewWidth / cameraZoom + gridSize
    );

const endY = Math.min(
        WORLD_SIZE,
        camera.y + viewHeight / cameraZoom + gridSize
    );

    ctx.strokeStyle = "#25283b";
    ctx.lineWidth = 1;

    ctx.beginPath();

    for (let x = startX; x <= endX; x += gridSize) {

        ctx.moveTo(x, startY);
        ctx.lineTo(x, endY);

    }

    for (let y = startY; y <= endY; y += gridSize) {

        ctx.moveTo(startX, y);
        ctx.lineTo(endX, y);

    }

    ctx.stroke();

    // Arena boundary

    ctx.strokeStyle = "#ef4444";
    ctx.lineWidth = 6;

    ctx.strokeRect(
        0, 0,
        WORLD_SIZE, WORLD_SIZE
    );

    ctx.restore();

}

// ==============================
// DRAW SNAKE
// ==============================

function drawSnake(context, body, color, radius, angle) {

    context.save();

    // Draw from tail to head

    for (let i = body.length - 1; i >= 0; i--) {

        const segment = body[i];

        context.beginPath();

        context.arc(
            segment.x,
            segment.y,
            radius,
            0,
            Math.PI * 2
        );

        const gradient = context.createRadialGradient(
    segment.x - radius * 0.3,
    segment.y - radius * 0.3,
    0,
    segment.x,
    segment.y,
    radius
);

gradient.addColorStop(0, color);
gradient.addColorStop(0.65, color);
gradient.addColorStop(1, color + "99");

context.fillStyle = gradient;

context.shadowColor = color;
context.shadowBlur = 4;

context.fill();

context.shadowBlur = 0;

        // Body highlight

        context.beginPath();

        context.arc(
            segment.x - 2,
            segment.y - 3,
            radius * 0.45,
            0,
            Math.PI * 2
        );

        context.fillStyle = "#ffffff22";

        context.fill();

    }

    // Draw eyes

    const head = body[0];

    context.translate(head.x, head.y);
    context.rotate(angle);

    for (const side of [-1, 1]) {

        context.beginPath();

        context.arc(
            radius * 0.4,
            side * radius * 0.48,
            radius * 0.36,
            0,
            Math.PI * 2
        );

        context.fillStyle = "white";
        context.fill();

        context.beginPath();

        context.arc(
            radius * 0.55,
            side * radius * 0.48,
            radius * 0.17,
            0,
            Math.PI * 2
        );

        context.fillStyle = "#111827";
        context.fill();

    }

    context.restore();

}

// ==============================
// DRAW PLAYER
// ==============================


function drawPlayer() {

    ctx.save();

    ctx.scale(cameraZoom, cameraZoom);
ctx.translate(-camera.x, -camera.y);

    // Glowing aura while boosting

    if (isBoosting) {

        ctx.beginPath();

        ctx.arc(
            player.x,
            player.y,
            player.radius * 2.2,
            0,
            Math.PI * 2
        );

        ctx.fillStyle = player.color + "22";

        ctx.shadowColor = player.color;
        ctx.shadowBlur = 35;

        ctx.fill();

        ctx.shadowBlur = 0;

    }

    drawSnake(
        ctx,
        player.body,
        player.color,
        player.radius,
        player.angle
    );

    // Player nickname

    ctx.font = "bold 14px Segoe UI";

    ctx.textAlign = "center";

    ctx.fillStyle = "#ffffff";

    ctx.fillText(
        player.name,
        player.x,
        player.y - player.radius - 15
    );

    // Boost indicator

    if (isBoosting) {

        ctx.font = "bold 11px Segoe UI";

        ctx.fillStyle = "#facc15";

        ctx.fillText(
            "⚡ BOOSTING",
            player.x,
            player.y - player.radius - 32
        );

    }

    ctx.restore();

}


// ==============================
// GAME LOOP
// ==============================


function gameLoop(time) {

    if (!running) return;

    const dt = Math.min(
        (time - lastTime) / 1000,
        0.05
    );

    lastTime = time;

    // Update gameplay

    updateBoost(dt);

    updatePlayer(dt);

    checkFoodCollision();

    updateBots(dt);

    checkSnakeCollisions();

    updateCamera(dt);

    updateNotifications(dt);

    updateParticles(dt);

    if (running) {

        updateRespawns();

        updateLeaderboardTimer(dt);

    }

    // Draw the world

    drawArena();

    drawFood(time);

    drawBots();

    if (player.alive) {
        drawPlayer();
    }

    // Draw minimap

    drawMinimap();
    drawParticles();
    drawNotifications();

    // Continue while alive

    if (running) {

        animationId =
            requestAnimationFrame(gameLoop);

    }

}


// ==============================
// EXIT GAME
// ==============================

function returnToMenu() {

    running = false;

    cancelAnimationFrame(animationId);

    gameScreen.hidden = true;
    $("gameOver").hidden = true;

    menu.hidden = false;

}

$("exitBtn").addEventListener("click", returnToMenu);

$("menuBtn").addEventListener("click", returnToMenu);

$("replayBtn").addEventListener("click", startGame);

// Fullscreen

$("fullscreenBtn").addEventListener("click", async () => {

    try {

        if (!document.fullscreenElement) {

            await gameScreen.requestFullscreen();

        } else {

            await document.exitFullscreen();

        }

    } catch (error) {

        console.log("Fullscreen unavailable:", error);

    }

});

// Escape key

window.addEventListener("keydown", event => {

    if (event.key === "Escape" && running) {

        returnToMenu();

    }

});

// ==============================
// FOOD SYSTEM
// ==============================

function createFood() {

    const radius = 3 + Math.random() * 4;

    return {

        x: 30 + Math.random() * (WORLD_SIZE - 60),

        y: 30 + Math.random() * (WORLD_SIZE - 60),

        radius: radius,

        color: FOOD_COLORS[
            Math.floor(Math.random() * FOOD_COLORS.length)
        ],

        value: Math.ceil(radius / 2),

        phase: Math.random() * Math.PI * 2

    };

}

// Populate the arena

function initializeFood() {

    foods = [];

    for (let i = 0; i < FOOD_COUNT; i++) {

        foods.push(createFood());

    }

}

// ==============================
// DRAW FOOD
// ==============================

function drawFood(time) {

    ctx.save();

    ctx.scale(cameraZoom, cameraZoom);
ctx.translate(-camera.x, -camera.y);

    for (const food of foods) {

        // Only render visible food

        if (
            food.x < camera.x - 30 ||
            food.x > camera.x + viewWidth / cameraZoom + 30 ||
            food.y < camera.y - 30 ||
            food.y > camera.y + viewHeight / cameraZoom + 30
        ) {
            continue;
        }

        const pulse = 1 + Math.sin(
            time * 0.004 + food.phase
        ) * 0.15;

        const radius = food.radius * pulse;

        // Outer glow

        ctx.beginPath();

        ctx.arc(
            food.x,
            food.y,
            radius * 2.2,
            0,
            Math.PI * 2
        );

        ctx.fillStyle = food.color + "22";

        ctx.fill();

        // Main food particle

        ctx.beginPath();

        ctx.arc(
            food.x,
            food.y,
            radius,
            0,
            Math.PI * 2
        );

        ctx.shadowColor = food.color;
        ctx.shadowBlur = 12;

        ctx.fillStyle = food.color;

        ctx.fill();

        ctx.shadowBlur = 0;

        // Bright center

        ctx.beginPath();

        ctx.arc(
            food.x - radius * 0.2,
            food.y - radius * 0.2,
            radius * 0.35,
            0,
            Math.PI * 2
        );

        ctx.fillStyle = "#ffffff88";

        ctx.fill();

    }

    ctx.restore();

}

// ==============================
// FOOD COLLECTION
// ==============================

function checkFoodCollision() {

    for (let i = foods.length - 1; i >= 0; i--) {

        const food = foods[i];

        const distance = Math.hypot(
            player.x - food.x,
            player.y - food.y
        );

        if (distance < player.radius + food.radius) {

            growSnake(food.value);
            
            playSound(500 + food.value * 100, 0.08, "sine", 0.05);

            foods.splice(i, 1);

            if (!food.dropped) {

                foods.push(createFood());

            }

        }

    }

}

// ==============================
// SNAKE GROWTH
// ==============================

function growSnake(amount) {

    for (let i = 0; i < amount; i++) {

        const tail =
            player.body[player.body.length - 1];

        player.body.push({

            x: tail.x,
            y: tail.y

        });

    }

    player.score += amount;

    // Increase thickness gradually

    player.radius = Math.min(
        38,
        12 + Math.sqrt(player.score) * 0.35
    );

    player.spacing = player.radius * 0.58;

    updatePlayerStats();

}

// ==============================
// SCORE SYSTEM
// ==============================

function updatePlayerStats() {

    const length = player.body.length;

    $("lengthValue").textContent =
        length.toLocaleString();

    $("killValue").textContent =
        player.kills;

    if (length > highScore) {

        highScore = length;

        localStorage.setItem(
            "nightSnakeHighScore",
            highScore
        );

        $("highScore").textContent =
            highScore.toLocaleString();

    }

}

// Load saved personal best

$("highScore").textContent =
    highScore.toLocaleString();

// ==============================
// AI SNAKE SYSTEM
// ==============================

function createBot(index) {

    const angle = Math.random() * Math.PI * 2;

    const distance = 300 + Math.random() * 1700;

    const x = Math.max(
        300,
        Math.min(
            WORLD_SIZE - 300,
            player.x + Math.cos(angle) * distance
        )
    );

    const y = Math.max(
        300,
        Math.min(
            WORLD_SIZE - 300,
            player.y + Math.sin(angle) * distance
        )
    );

    const length = 25 + Math.floor(Math.random() * 35);

    const radius = 12 + Math.sqrt(length - 25) * 0.35;

    const spacing = radius * 0.58;

    const body = [];

    for (let i = 0; i < length; i++) {

        body.push({
            x: x - Math.cos(angle) * i * spacing,
            y: y - Math.sin(angle) * i * spacing
        });

    }

    return {

        name: BOT_NAMES[index % BOT_NAMES.length],

        color: FOOD_COLORS[index % FOOD_COLORS.length],

        x: x,
        y: y,

        angle: angle,
        targetAngle: angle,

        speed: 125 + Math.random() * 45,

        radius: radius,
        spacing: spacing,

        body: body,

        score: length - 25,
        kills: 0,

        thinkTimer: 0,

        targetFood: null,

        alive: true

    };

}

// Populate the arena with AI snakes

function initializeBots() {

    bots = [];

    for (let i = 0; i < BOT_COUNT; i++) {

        const bot = createSafeBot(i);

        bots.push(bot || {
            alive: false,
            respawnAt: performance.now() + 500
        });

    }

}
// ==============================
// AI FOOD SEARCH
// ==============================

function findNearestFood(bot) {

    let nearest = null;

    let nearestDistance = 550 * 550;

    for (const food of foods) {

        const dx = food.x - bot.x;
        const dy = food.y - bot.y;

        const distance = dx * dx + dy * dy;

        if (distance < nearestDistance) {

            nearestDistance = distance;
            nearest = food;

        }

    }

    return nearest;

}

// ==============================
// AI DECISION MAKING
// ==============================


function thinkBot(bot) {

    const obstacles = getNearbyObstacles(bot);

    // Give each bot a personality

    if (bot.aggressive === undefined) {

        bot.aggressive = Math.random() < 0.45;

    }

    let desiredAngle = bot.angle;

    let hunting = false;

    const margin = 250;

    // Priority 1: Stay inside the arena

    if (
        bot.x < margin ||
        bot.x > WORLD_SIZE - margin ||
        bot.y < margin ||
        bot.y > WORLD_SIZE - margin
    ) {

        desiredAngle = Math.atan2(

            WORLD_SIZE / 2 - bot.y,

            WORLD_SIZE / 2 - bot.x

        );

    } else {

        // Priority 2: Hunt vulnerable opponents

        const target = bot.aggressive
            ? findAttackTarget(bot)
            : null;

        if (target && bot.body.length > 50) {

            const prediction = 0.9;

            const targetX = target.x +
                Math.cos(target.angle) *
                target.speed * prediction;

            const targetY = target.y +
                Math.sin(target.angle) *
                target.speed * prediction;

            desiredAngle = Math.atan2(

                targetY - bot.y,

                targetX - bot.x

            );

            hunting = true;

        } else {

            // Priority 3: Collect food

            bot.targetFood = findNearestFood(bot);

            if (bot.targetFood) {

                desiredAngle = Math.atan2(

                    bot.targetFood.y - bot.y,

                    bot.targetFood.x - bot.x

                );

            } else {

                desiredAngle =
                    bot.angle +
                    (Math.random() - 0.5) * 1.5;

            }

        }

    }

    // Choose the safest available direction

    bot.targetAngle = chooseSafeDirection(

        bot,

        desiredAngle,

        obstacles

    );

    const currentDanger = evaluateDanger(

        bot,

        bot.angle,

        obstacles

    );

    const selectedDanger = evaluateDanger(

        bot,

        bot.targetAngle,

        obstacles

    );

    // Boost during safe attacks or escapes

    bot.wantsBoost =

        (hunting || currentDanger > 1) &&

        selectedDanger < 0.5 &&

        bot.body.length > 35;

}


// ==============================
// AI MOVEMENT
// ==============================

function updateBots(dt) {

    for (const bot of bots) {

        if (!bot.alive) continue;

        bot.thinkTimer -= dt;

        // Update decisions periodically

        if (bot.thinkTimer <= 0) {

            thinkBot(bot);

            bot.thinkTimer =
                0.15 + Math.random() * 0.15;

        }

        // Smooth turning

        const difference = Math.atan2(

            Math.sin(bot.targetAngle - bot.angle),

            Math.cos(bot.targetAngle - bot.angle)

        );

        const maxTurn = BOT_TURN_SPEED * dt;

        bot.angle += Math.max(
            -maxTurn,
            Math.min(maxTurn, difference)
        );

        // Move the head

        const currentSpeed = updateBotBoost(bot, dt);

        bot.x += Math.cos(bot.angle)
            * currentSpeed * dt;

        bot.y += Math.sin(bot.angle)
            * currentSpeed * dt;

        // Keep the bot inside the arena

        bot.x = Math.max(
            bot.radius,
            Math.min(WORLD_SIZE - bot.radius, bot.x)
        );

        bot.y = Math.max(
            bot.radius,
            Math.min(WORLD_SIZE - bot.radius, bot.y)
        );

        bot.body[0].x = bot.x;
        bot.body[0].y = bot.y;

        // Body-following movement

        for (let i = 1; i < bot.body.length; i++) {

            const previous = bot.body[i - 1];
            const current = bot.body[i];

            const dx = previous.x - current.x;
            const dy = previous.y - current.y;

            const distance = Math.hypot(dx, dy);

            if (distance > bot.spacing) {

                const ratio =
                    (distance - bot.spacing) / distance;

                current.x += dx * ratio;
                current.y += dy * ratio;

            }

        }

        checkBotFoodCollision(bot);

    }

}

// ==============================
// AI FOOD COLLECTION
// ==============================

function checkBotFoodCollision(bot) {

    for (let i = foods.length - 1; i >= 0; i--) {

        const food = foods[i];

        const dx = bot.x - food.x;
        const dy = bot.y - food.y;

        const radius = bot.radius + food.radius;

        if (dx * dx + dy * dy < radius * radius) {

            growBot(bot, food.value);

            foods.splice(i, 1);

            if (!food.dropped) {

                foods.push(createFood());

            }

            bot.targetFood = null;
            bot.thinkTimer = 0.15 + Math.random() * 0.15;

        }

    }

}

// ==============================
// AI GROWTH
// ==============================

function growBot(bot, amount) {

    for (let i = 0; i < amount; i++) {

        const tail = bot.body[bot.body.length - 1];

        bot.body.push({
            x: tail.x,
            y: tail.y
        });

    }

    bot.score += amount;

    bot.radius = Math.min(
        38,
        12 + Math.sqrt(bot.score) * 0.35
    );

    bot.spacing = bot.radius * 0.58;

}

// ==============================
// DRAW AI SNAKES
// ==============================

function drawBots() {

    ctx.save();

    ctx.scale(cameraZoom, cameraZoom);
ctx.translate(-camera.x, -camera.y);

    for (const bot of bots) {

        if (!bot.alive) continue;

        // Skip snakes outside the visible screen

        const visible = bot.body.some(segment =>

            segment.x > camera.x - 50 &&

            segment.x < camera.x + viewWidth / cameraZoom + 50 &&

            segment.y > camera.y - 50 &&

            segment.y < camera.y + viewHeight / cameraZoom + 50

        );

        if (!visible) continue;

        if (bot.boosting) {

    ctx.beginPath();

    ctx.arc(
        bot.x,
        bot.y,
        bot.radius * 2.2,
        0,
        Math.PI * 2
    );

    ctx.fillStyle = bot.color + "33";

    ctx.shadowColor = bot.color;

    ctx.shadowBlur = 30;

    ctx.fill();

    ctx.shadowBlur = 0;

}

        drawSnake(
            ctx,
            bot.body,
            bot.color,
            bot.radius,
            bot.angle
        );

        // Draw bot nickname

        ctx.font = "bold 13px Segoe UI";

        ctx.textAlign = "center";

        ctx.fillStyle = "#ffffff";

        ctx.fillText(
            bot.name,
            bot.x,
            bot.y - bot.radius - 12
        );

    }

    ctx.restore();

}

// ==============================
// COLLISION SYSTEM
// ==============================

function checkSnakeCollisions() {

    const snakes = [player, ...bots]
        .filter(snake => snake.alive);

    const eliminated = new Map();

    for (const snake of snakes) {

        // Check arena boundary

        if (
            snake.x <= snake.radius ||
            snake.x >= WORLD_SIZE - snake.radius ||
            snake.y <= snake.radius ||
            snake.y >= WORLD_SIZE - snake.radius
        ) {

            eliminated.set(snake, null);
            continue;

        }

        // Check collision with other snakes

        for (const other of snakes) {

            // Touching your own body is allowed

            if (snake === other) continue;

            const collisionRadius =
                (snake.radius + other.radius) * 0.85;

            const collisionDistance =
                collisionRadius * collisionRadius;

            for (let i = 0; i < other.body.length; i++) {

                const segment = other.body[i];

                const dx = snake.x - segment.x;
                const dy = snake.y - segment.y;

                if (
                    dx * dx + dy * dy <
                    collisionDistance
                ) {

                    eliminated.set(snake, other);
                    break;

                }

            }

            if (eliminated.has(snake)) break;

        }

    }

    // Apply all eliminations together

    for (const [victim, killer] of eliminated) {

        if (killer) {

    killer.kills++;

    if (killer === player) {
        addNotification(
          `+1 KILL | ${victim.name}`,
           player.x,
           player.y - 45,
           "#facc15"
        );

        playSound(880, 0.15, "triangle", 0.1);

        setTimeout(() => {
            playSound(1200, 0.2, "triangle", 0.08);
        }, 100);

    }

}

        eliminateSnake(victim);

    }

    updatePlayerStats();

    // End match if player dies

    if (eliminated.has(player)) {

        const killer = eliminated.get(player);

        const message = killer
            ? `You collided with ${killer.name}!`
            : "You hit the arena boundary!";

        endGame(message);

    }

}

// ==============================
// ELIMINATE SNAKE
// ==============================

function eliminateSnake(snake) {

    if (!snake.alive) return;

    snake.alive = false;

    for (let i = 0; i < snake.body.length; i += 8) {

    const segment = snake.body[i];

    createExplosion(
        segment.x,
        segment.y,
        snake.color,
        8
    );

}

    // Convert snake body into food

    for (let i = 0; i < snake.body.length; i += 3) {

        if (foods.length >= FOOD_COUNT + 2000) {
            break;
        }

        const segment = snake.body[i];

        foods.push({

            x: Math.max(
                10,
                Math.min(
                    WORLD_SIZE - 10,
                    segment.x + (Math.random() - 0.5) * 20
                )
            ),

            y: Math.max(
                10,
                Math.min(
                    WORLD_SIZE - 10,
                    segment.y + (Math.random() - 0.5) * 20
                )
            ),

            radius: 5 + Math.random() * 3,

            color: snake.color,

            value: 2 + Math.floor(Math.random() * 3),

            phase: Math.random() * Math.PI * 2,

            dropped: true

        });

    }

    // Schedule bot respawn

    if (snake !== player) {

        snake.respawnAt =
            performance.now() + RESPAWN_DELAY;

    }

}

// ==============================
// SAFE BOT SPAWNING
// ==============================

function createSafeBot(index) {

    const activeSnakes = [player, ...bots]
        .filter(snake => snake.alive);

    for (let attempt = 0; attempt < 20; attempt++) {

        const candidate = createBot(index);

        const safe = candidate.body.every(segment => {

            if (
                segment.x < 50 ||
                segment.x > WORLD_SIZE - 50 ||
                segment.y < 50 ||
                segment.y > WORLD_SIZE - 50
            ) {
                return false;
            }

            return activeSnakes.every(other =>

                other.body.every(part =>

                    Math.hypot(
                        segment.x - part.x,
                        segment.y - part.y
                    ) > candidate.radius + other.radius + 40

                )

            );

        });

        if (safe) return candidate;

    }

    return null;

}

// ==============================
// BOT RESPAWN SYSTEM
// ==============================

function updateRespawns() {

    const now = performance.now();

    for (let i = 0; i < bots.length; i++) {

        if (
            !bots[i].alive &&
            now >= bots[i].respawnAt
        ) {

            const replacement = createSafeBot(i);

            if (replacement) {

                bots[i] = replacement;

            } else {

                bots[i].respawnAt = now + 500;

            }

        }

    }

}

// ==============================
// GAME OVER
// ==============================

function endGame(message) {

    playSound(180, 0.5, "sawtooth", 0.08);

setTimeout(() => {
    playSound(90, 0.6, "triangle", 0.1);
}, 200);

    running = false;

    cancelAnimationFrame(animationId);

    const survived = Math.floor(
        (performance.now() - matchStartTime) / 1000
    );

    const minutes = Math.floor(survived / 60);
    const seconds = survived % 60;

    $("deathMessage").textContent = message;

    $("finalLength").textContent =
        player.body.length.toLocaleString();

    $("finalKills").textContent =
        player.kills;

    $("survivalTime").textContent =
        minutes > 0
            ? `${minutes}m ${seconds}s`
            : `${seconds}s`;

    updatePlayerStats();

    // Leave fullscreen so the result is visible

    if (document.fullscreenElement) {
        document.exitFullscreen().catch(() => {});
    }

    $("gameOver").hidden = false;

}

// ==============================
// SPEED BOOST SYSTEM
// ==============================

function updateBoost(dt) {

    const requested =
        spaceBoost || boostPointers.size > 0;

    if (!requested) {
        boostLocked = false;
    }

    if (
        player.boost <= 0 ||
        player.body.length <= MIN_LENGTH
    ) {

        if (requested) {
            boostLocked = true;
        }

    }

    isBoosting =
        requested &&
        !boostLocked &&
        player.boost > 0 &&
        player.body.length > MIN_LENGTH;

    if (isBoosting) {

        // Increase movement speed

        player.speed = BOOST_SPEED;

        // Consume boost energy

        player.boost -= BOOST_DRAIN * dt;

        player.boost = Math.max(
            0,
            player.boost
        );

        // Sacrifice snake length

        boostLossTimer += BOOST_LENGTH_COST * dt;

        while (
            boostLossTimer >= 1 &&
            player.body.length > MIN_LENGTH
        ) {

            sacrificeLength();

            boostLossTimer -= 1;

        }

        if (
            player.boost <= 0 ||
            player.body.length <= MIN_LENGTH
        ) {
            boostLocked = true;
        }

    } else {

        // Return to normal movement speed

        player.speed = NORMAL_SPEED;

        boostLossTimer = 0;

        // Recover boost energy

        player.boost += BOOST_RECOVERY * dt;

        player.boost = Math.min(
            100,
            player.boost
        );

    }

    updateBoostUI();

}

// ==============================
// SACRIFICE LENGTH
// ==============================

function sacrificeLength() {

    if (player.body.length <= MIN_LENGTH) {
        return;
    }

    const tail = player.body.pop();

    player.score = Math.max(
        0,
        player.score - 1
    );

    // Adjust snake thickness

    player.radius = Math.min(
        38,
        12 + Math.sqrt(player.score) * 0.35
    );

    player.spacing = player.radius * 0.58;

    // Leave energy behind the snake

    if (foods.length < FOOD_COUNT + 2000) {

        foods.push({

            x: tail.x,

            y: tail.y,

            radius: 3,

            color: player.color,

            value: 1,

            phase: Math.random() * Math.PI * 2,

            dropped: true

        });

    }

}

// ==============================
// BOOST INTERFACE
// ==============================

function updateBoostUI() {

    const fill = $("boostFill");

    fill.style.width = `${player.boost}%`;

    $("boostBtn").classList.toggle(
        "boosting",
        isBoosting
    );

    if (player.boost < 25) {

        fill.style.background = "#ef4444";

    } else if (player.boost < 50) {

        fill.style.background = "#facc15";

    } else {

        fill.style.background =
            "linear-gradient(90deg, #7c3aed, #22d3ee)";

    }

}

// ==============================
// BOOST CONTROLS
// ==============================

// Spacebar boost

window.addEventListener("keydown", event => {

    if (event.code === "Space" && running) {

        event.preventDefault();

        spaceBoost = true;

    }

});

window.addEventListener("keyup", event => {

    if (event.code === "Space") {

        spaceBoost = false;

    }

});

// Left mouse button boost

canvas.addEventListener("pointerdown", event => {

    if (
        running &&
        event.pointerType === "mouse" &&
        event.button === 0
    ) {

        boostPointers.add(event.pointerId);

    }

});

// Mobile and desktop boost button

$("boostBtn").addEventListener("pointerdown", event => {

    if (!running) return;

    event.preventDefault();

    boostPointers.add(event.pointerId);

    $("boostBtn").setPointerCapture(
        event.pointerId
    );

});

function releaseBoostPointer(event) {

    boostPointers.delete(event.pointerId);

}

window.addEventListener(
    "pointerup",
    releaseBoostPointer
);

window.addEventListener(
    "pointercancel",
    releaseBoostPointer
);

canvas.addEventListener(
    "lostpointercapture",
    releaseBoostPointer
);

$("boostBtn").addEventListener(
    "lostpointercapture",
    releaseBoostPointer
);

// Prevent stuck boost when switching windows

window.addEventListener("blur", () => {

    spaceBoost = false;

    boostPointers.clear();

});

// ==============================
// RESET BOOST
// ==============================

function resetBoost() {

    spaceBoost = false;

    boostPointers.clear();

    isBoosting = false;

    boostLocked = false;

    boostLossTimer = 0;

    player.boost = 100;

    player.speed = NORMAL_SPEED;

    updateBoostUI();

}

// ==============================
// LIVE LEADERBOARD
// ==============================

function updateLeaderboard() {

    const snakes = [player, ...bots]
        .filter(snake => snake.alive);

    // Rank snakes by length

    snakes.sort(
        (a, b) => b.body.length - a.body.length
    );

    const playerRank =
        snakes.indexOf(player) + 1;

    $("rankValue").textContent =
        playerRank > 0
            ? `#${playerRank}`
            : "--";

    const list = $("leaderboardList");

    list.replaceChildren();

    // Display top eight snakes

    snakes.slice(0, 8).forEach((snake, index) => {

        const row = document.createElement("div");

        row.className = "leaderboard-row";

        if (snake === player) {
            row.classList.add("me");
        }

        // Rank

        const rank = document.createElement("span");

        rank.className = "rank";

        rank.textContent = index + 1 + ".";

        // Snake color indicator

        const dot = document.createElement("span");

        dot.className = "snake-dot";

        dot.style.backgroundColor = snake.color;

        // Snake nickname

        const name = document.createElement("span");

        name.className = "name";

        name.textContent =
            snake === player
                ? `${snake.name} (You)`
                : snake.name;

        // Snake length

        const score = document.createElement("span");

        score.className = "score";

        score.textContent =
            snake.body.length.toLocaleString();

        row.append(rank, dot, name, score);

        list.appendChild(row);

    });

}

// ==============================
// LEADERBOARD TIMER
// ==============================

function updateLeaderboardTimer(dt) {

    leaderboardTimer += dt;

    if (leaderboardTimer >= 0.3) {

        updateLeaderboard();

        leaderboardTimer = 0;

    }

}

// ==============================
// LIVE MINIMAP
// ==============================

function drawMinimap() {

    const width = minimapCanvas.width;
    const height = minimapCanvas.height;

    const centerX = width / 2;
    const centerY = height / 2;

    const margin = 23;

    const mapSize = width - margin * 2;

    const scale = mapSize / WORLD_SIZE;

    minimapCtx.clearRect(
        0, 0, width, height
    );

    minimapCtx.save();

    // Circular minimap background

    minimapCtx.beginPath();

    minimapCtx.arc(
        centerX,
        centerY,
        width / 2 - 1,
        0,
        Math.PI * 2
    );

    minimapCtx.clip();

    minimapCtx.fillStyle = "#090b15";

    minimapCtx.fillRect(
        0, 0, width, height
    );

    // Arena outline

    minimapCtx.strokeStyle = "#a78bfa55";

    minimapCtx.lineWidth = 1;

    minimapCtx.strokeRect(
        margin,
        margin,
        mapSize,
        mapSize
    );

    // Minimap grid

    minimapCtx.strokeStyle = "#ffffff12";

    minimapCtx.beginPath();

    for (let i = 1; i < 5; i++) {

        const position =
            margin + i * mapSize / 5;

        minimapCtx.moveTo(position, margin);

        minimapCtx.lineTo(
            position,
            margin + mapSize
        );

        minimapCtx.moveTo(margin, position);

        minimapCtx.lineTo(
            margin + mapSize,
            position
        );

    }

    minimapCtx.stroke();

    // Draw visible camera area

    minimapCtx.save();

    minimapCtx.beginPath();

    minimapCtx.rect(
        margin,
        margin,
        mapSize,
        mapSize
    );

    minimapCtx.clip();

    minimapCtx.fillStyle = "#a78bfa15";

    minimapCtx.fillRect(

        margin + camera.x * scale,

        margin + camera.y * scale,

        (viewWidth / cameraZoom) * scale,
        (viewHeight / cameraZoom) * scale

    );

    minimapCtx.strokeStyle = "#a78bfa88";

    minimapCtx.strokeRect(

        margin + camera.x * scale,

        margin + camera.y * scale,

        (viewWidth / cameraZoom) * scale,
        (viewHeight / cameraZoom) * scale

    );

    minimapCtx.restore();

    // Draw AI opponents

    for (const bot of bots) {

        if (!bot.alive) continue;

        const x = margin + bot.x * scale;
        const y = margin + bot.y * scale;

        minimapCtx.beginPath();

        minimapCtx.arc(
            x,
            y,
            Math.min(4, 2 + bot.radius * 0.04),
            0,
            Math.PI * 2
        );

        minimapCtx.fillStyle = bot.color;

        minimapCtx.fill();

    }

    // Draw player position

    if (player.alive) {

        const x = margin + player.x * scale;
        const y = margin + player.y * scale;

        minimapCtx.beginPath();

        minimapCtx.arc(
            x,
            y,
            7,
            0,
            Math.PI * 2
        );

        minimapCtx.fillStyle = player.color + "33";

        minimapCtx.fill();

        minimapCtx.beginPath();

        minimapCtx.arc(
            x,
            y,
            3.5,
            0,
            Math.PI * 2
        );

        minimapCtx.fillStyle = player.color;

        minimapCtx.fill();

        minimapCtx.strokeStyle = "#ffffff";

        minimapCtx.lineWidth = 1.5;

        minimapCtx.stroke();

        // Player direction indicator

        minimapCtx.beginPath();

        minimapCtx.moveTo(
            x + Math.cos(player.angle) * 5,
            y + Math.sin(player.angle) * 5
        );

        minimapCtx.lineTo(
            x + Math.cos(player.angle) * 10,
            y + Math.sin(player.angle) * 10
        );

        minimapCtx.stroke();

    }

    minimapCtx.restore();

}

// ==============================
// ADVANCED AI - DANGER DETECTION
// ==============================

function normalizeAngle(angle) {

    return Math.atan2(
        Math.sin(angle),
        Math.cos(angle)
    );

}

// Detect nearby snake bodies

function getNearbyObstacles(bot) {

    const obstacles = [];

    const snakes = [player, ...bots];

    for (const other of snakes) {

        if (
            !other.alive ||
            other === bot
        ) {
            continue;
        }

        for (let i = 0; i < other.body.length; i += 2) {

            const segment = other.body[i];

            const dx = segment.x - bot.x;
            const dy = segment.y - bot.y;

            if (
                dx * dx + dy * dy <
                BOT_VISION * BOT_VISION
            ) {

                obstacles.push({

                    x: segment.x,

                    y: segment.y,

                    radius: other.radius

                });

            }

        }

        // Predict the opponent's head movement

        const prediction = 0.35;

        obstacles.push({

            x: other.x +
                Math.cos(other.angle) *
                other.speed * prediction,

            y: other.y +
                Math.sin(other.angle) *
                other.speed * prediction,

            radius: other.radius + 8

        });

    }

    return obstacles;

}

// Evaluate whether a direction is dangerous

function evaluateDanger(bot, angle, obstacles) {

    let danger = 0;

    const distances = [30, 60, 100, 150, 200];

    for (const distance of distances) {

        const x =
            bot.x + Math.cos(angle) * distance;

        const y =
            bot.y + Math.sin(angle) * distance;

        const margin = bot.radius + 35;

        // Check predicted boundary collision

        if (
            x < margin ||
            y < margin ||
            x > WORLD_SIZE - margin ||
            y > WORLD_SIZE - margin
        ) {

            danger += 5;

        }

        // Check predicted snake collisions

        let closestDanger = 0;

        for (const obstacle of obstacles) {

            const dx = x - obstacle.x;
            const dy = y - obstacle.y;

            const safeDistance =
                bot.radius + obstacle.radius + 25;

            const distanceSquared =
                dx * dx + dy * dy;

            if (
                distanceSquared <
                safeDistance * safeDistance
            ) {

                const risk = 1 -
                    Math.sqrt(distanceSquared) /
                    safeDistance;

                closestDanger = Math.max(
                    closestDanger,
                    risk
                );

            }

        }

        danger += closestDanger * 4;

    }

    return danger;

}

// Choose a direction that balances safety
// and movement toward the target

function chooseSafeDirection(
    bot,
    desiredAngle,
    obstacles
) {

    let bestAngle = bot.angle;
    let bestScore = -Infinity;

    const offsets = [
        -1.5, -1.1, -0.7, -0.35,
        0,
        0.35, 0.7, 1.1, 1.5
    ];

    for (const offset of offsets) {

        const angle = bot.angle + offset;

        const danger = evaluateDanger(
            bot,
            angle,
            obstacles
        );

        const alignment = Math.cos(
            normalizeAngle(angle - desiredAngle)
        );

        const score =
            alignment * 2 -
            danger * 3 -
            Math.abs(offset) * 0.15;

        if (score > bestScore) {

            bestScore = score;
            bestAngle = angle;

        }

    }

    return bestAngle;

}

// ==============================
// ADVANCED AI - OPPONENT HUNTING
// ==============================

function findAttackTarget(bot) {

    let target = null;

    let nearestDistance = BOT_ATTACK_RANGE;

    const snakes = [player, ...bots];

    for (const other of snakes) {

        if (
            !other.alive ||
            other === bot
        ) {
            continue;
        }

        // Prefer smaller opponents

        if (
            other.body.length >
            bot.body.length * 0.85
        ) {
            continue;
        }

        const distance = Math.hypot(
            other.x - bot.x,
            other.y - bot.y
        );

        if (distance < nearestDistance) {

            nearestDistance = distance;

            target = other;

        }

    }

    return target;

}

// ==============================
// ADVANCED AI - BOT BOOST
// ==============================

function updateBotBoost(bot, dt) {

    if (bot.boostEnergy === undefined) {

        bot.boostEnergy = 100;

        bot.boostLossTimer = 0;

        bot.boostCooldown = 0;

    }

    bot.boostCooldown = Math.max(

        0,

        bot.boostCooldown - dt

    );

    const turnDifference = Math.abs(

        normalizeAngle(
            bot.targetAngle - bot.angle
        )

    );

    bot.boosting =

        bot.wantsBoost &&

        bot.boostCooldown === 0 &&

        bot.boostEnergy > 0 &&

        bot.body.length > MIN_LENGTH &&

        turnDifference < 0.4;

    if (bot.boosting) {

        bot.boostEnergy = Math.max(

            0,

            bot.boostEnergy - BOOST_DRAIN * dt

        );

        bot.boostLossTimer +=
            BOOST_LENGTH_COST * dt;

        while (

            bot.boostLossTimer >= 1 &&

            bot.body.length > MIN_LENGTH

        ) {

            const tail = bot.body.pop();

            bot.score = Math.max(
                0,
                bot.score - 1
            );

            bot.boostLossTimer -= 1;

            if (foods.length < FOOD_COUNT + 2000) {

                foods.push({

                    x: tail.x,

                    y: tail.y,

                    radius: 3,

                    color: bot.color,

                    value: 1,

                    phase: Math.random() * Math.PI * 2,

                    dropped: true

                });

            }

        }

        bot.radius = Math.min(

            38,

            12 + Math.sqrt(bot.score) * 0.35

        );

        bot.spacing = bot.radius * 0.58;

        if (bot.boostEnergy <= 0) {

            bot.boostCooldown = 3;

        }

        return bot.speed * BOT_BOOST_MULTIPLIER;

    }

    // Recover energy

    bot.boostEnergy = Math.min(

        100,

        bot.boostEnergy + BOOST_RECOVERY * dt

    );

    return bot.speed;

}
// ==============================
// SOUND ENGINE
// ==============================

let audioContext = null;
let soundEnabled = true;

function initializeAudio() {

    if (!audioContext) {

        audioContext = new (
            window.AudioContext ||
            window.webkitAudioContext
        )();

    }

    if (audioContext.state === "suspended") {
        audioContext.resume().catch(() => {});
    }

}

function playSound(frequency, duration, type = "sine", volume = 0.08) {

    if (!soundEnabled || !audioContext) return;

    if (audioContext.state !== "running") return;

    const oscillator = audioContext.createOscillator();
    const gain = audioContext.createGain();

    oscillator.type = type;
    oscillator.frequency.value = frequency;

    const now = audioContext.currentTime;

    gain.gain.setValueAtTime(volume, now);

    gain.gain.exponentialRampToValueAtTime(
        0.001,
        now + duration
    );

    oscillator.connect(gain);
    gain.connect(audioContext.destination);

    oscillator.start(now);
    oscillator.stop(now + duration);

}

// Sound toggle

$("soundBtn").addEventListener("click", () => {

    soundEnabled = !soundEnabled;

    $("soundBtn").textContent =
        soundEnabled ? "🔊" : "🔇";

    if (soundEnabled) {
        initializeAudio();
        playSound(600, 0.1);
    }

});
// ==============================
// KILL NOTIFICATIONS
// ==============================

let notifications = [];

function addNotification(text, x, y, color) {

    notifications.push({
        text: text,
        x: x,
        y: y,
        color: color,
        life: 2
    });

}

function updateNotifications(dt) {

    for (const notification of notifications) {

        notification.y -= 35 * dt;
        notification.life -= dt;

    }

    notifications = notifications.filter(
        notification => notification.life > 0
    );

}

function drawNotifications() {

    ctx.save();

    ctx.scale(cameraZoom, cameraZoom);
ctx.translate(-camera.x, -camera.y);

    ctx.font = "bold 18px Segoe UI";
    ctx.textAlign = "center";

    for (const notification of notifications) {

        ctx.globalAlpha = Math.min(
            1,
            notification.life
        );

        ctx.fillStyle = notification.color;

        ctx.shadowColor = notification.color;
        ctx.shadowBlur = 12;

        ctx.fillText(
            notification.text,
            notification.x,
            notification.y
        );

    }

    ctx.restore();

}
// ==============================
// PARTICLE EFFECTS
// ==============================

let particles = [];

function createExplosion(x, y, color, amount = 20) {

    for (let i = 0; i < amount; i++) {

        const angle = Math.random() * Math.PI * 2;
        const speed = 40 + Math.random() * 150;

        particles.push({
            x: x,
            y: y,

            vx: Math.cos(angle) * speed,
            vy: Math.sin(angle) * speed,

            radius: 2 + Math.random() * 5,

            color: color,

            life: 1,
            maxLife: 1
        });

    }

    // Prevent excessive particles and FPS drops

    if (particles.length > 800) {
        particles.splice(0, particles.length - 800);
    }

}

function updateParticles(dt) {

    for (const particle of particles) {

        particle.x += particle.vx * dt;
        particle.y += particle.vy * dt;

        particle.vx *= Math.pow(0.95, dt * 60);
        particle.vy *= Math.pow(0.95, dt * 60);

        particle.life -= dt;

    }

    particles = particles.filter(
        particle => particle.life > 0
    );

}

function drawParticles() {

    ctx.save();

    ctx.scale(cameraZoom, cameraZoom);
ctx.translate(-camera.x, -camera.y);

    for (const particle of particles) {

        ctx.globalAlpha =
            particle.life / particle.maxLife;

        ctx.beginPath();

        ctx.arc(
            particle.x,
            particle.y,
            particle.radius,
            0,
            Math.PI * 2
        );

        ctx.fillStyle = particle.color;

        ctx.shadowColor = particle.color;
        ctx.shadowBlur = 12;

        ctx.fill();

    }

    ctx.restore();

}