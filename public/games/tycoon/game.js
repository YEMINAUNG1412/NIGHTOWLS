/* Isometric canvas renderer and browser controls for NIGHT TYCOON. */
'use strict';

const $ = id => document.getElementById(id);
const canvas = $('board');
const ctx = canvas.getContext('2d');
let world = null;
let use3D = false;
try {
    world = new Tycoon3D($('world3d'), canvas);
    use3D = true;
    $('world3d').hidden = false;
    document.body.classList.add('world-3d');
    $('cameraControls').hidden = false;
} catch (error) {
    console.warn('Using the original 2D renderer:', error);
}

const characters = [
    { icon: '🦉', name: 'Owl' },
    { icon: '🦊', name: 'Fox' },
    { icon: '🐼', name: 'Panda' },
    { icon: '🐱', name: 'Cat' },
    { icon: '🐸', name: 'Frog' },
    { icon: '🐻', name: 'Bear' }
];
let selectedCharacter = 0;
let avatars = characters.slice(0, 4).map(c => c.icon);
let toastTimer;

function chooseCharacter(index) {
    selectedCharacter = index;
    for (const [i, button] of [...$('characterChoices').children].entries()) {
        button.setAttribute('aria-pressed', String(i === index));
    }
}

function setupCharacters() {
    characters.forEach((character, index) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'character-choice';
        const icon = document.createElement('span');
        icon.textContent = character.icon;
        const name = document.createElement('small');
        name.textContent = character.name;
        button.append(icon, name);
        button.onclick = () => chooseCharacter(index);
        $('characterChoices').append(button);
    });
    chooseCharacter(0);
}

function notify(title, detail, color) {
    const toast = $('toast');
    clearTimeout(toastTimer);
    const heading = document.createElement('strong');
    heading.textContent = title;
    const sub = document.createElement('span');
    sub.textContent = detail;
    toast.replaceChildren(heading, sub);
    toast.style.setProperty('--accent', color || '#42a6d6');
    toast.hidden = false;
    toast.classList.remove('pop');
    void toast.offsetWidth;
    toast.classList.add('pop');
    toastTimer = setTimeout(() => { toast.hidden = true; }, 2300);
}
let onlineMode = false;
let localSeat = 0;
let onlinePaused = false;
let game = new Tycoon('Night Owl', 3);
let started = false;
let busy = false;
let paused = false;
let generation = 0;
let W, H, scale, centerX, centerY;
let polygons = [];
let hover = -1;
let moving = null;
let audio = null;
let soundEnabled = true;
let speed = 1;
let turnLimit = 0;
let turnRemaining = 0;
let clockKey = '';
let clockTime = performance.now();
let effectFrame = 0;
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

function applySettings() {
    speed = Number($('speed').value) || 1;
    turnLimit = Number($('turnLimit').value) || 0;
    if (world) world.followCamera = $('followCamera').checked && !reducedMotion;
    clockKey = '';
}

function animateEffect(tile, player) {
    if (!world || !use3D || reducedMotion) return;
    const start = performance.now();
    if (tile !== null) world.buildEffect = { tile, start };
    world.reaction = { player, start };
    cancelAnimationFrame(effectFrame);
    let last = 0;
    const token = generation;
    function frame(now) {
        if (generation !== token) return;
        if (now-last >= 33) { draw(); last = now; }
        if (now-start < 920) effectFrame = requestAnimationFrame(frame);
        else { world.buildEffect = null; world.reaction = null; draw(); }
    }
    effectFrame = requestAnimationFrame(frame);
}

function tickClock() {
    const now = performance.now();
    const elapsed = Math.max(0, now - clockTime);
    clockTime = now;
    const active = !onlineMode && started && !paused && !busy && game.turn === localSeat && game.phase !== 'finished' && !document.hidden;
    const clock = $('turnClock');
    clock.hidden = !turnLimit || !active;
    if (!turnLimit || !active) { clockKey = ''; return; }
    const key = `${generation}:${game.round}:${game.phase}:${game.player.pos}`;
    if (key !== clockKey) { clockKey = key; turnRemaining = turnLimit * 1000; }
    else turnRemaining -= elapsed;
    const remaining = Math.max(0, Math.ceil(turnRemaining / 1000));
    clock.textContent = `TIME ${remaining}s`;
    clock.classList.toggle('urgent', remaining <= 5);
    if (remaining > 0) return;
    clockKey = '';
    if (game.phase === 'roll') roll();
    else {
        // A timeout never spends the human player's money voluntarily.
        const option = game.options().find(o => !o.disabled && ['skip', 'wait'].includes(o.id));
        if (option) act(option);
    }
}
setInterval(tickClock, 200);

function enableAudio() {
    try {
        const Audio = window.AudioContext || window.webkitAudioContext;
        if (Audio && !audio) audio = new Audio();
        if (audio?.state === 'suspended') audio.resume().catch(() => {});
    } catch { /* Audio is optional. */ }
}

// Synthesized arcade sound effects, no external assets needed.
function sound(kind) {
    if (!soundEnabled || !audio || audio.state !== 'running') return;
    const notes = { dice: [230, 310], step: [390], buy: [523, 659, 784], rent: [330, 247], win: [523, 659, 784, 1047] };
    (notes[kind] || []).forEach((frequency, i) => {
        const t = audio.currentTime + i * .07;
        const oscillator = audio.createOscillator();
        const gain = audio.createGain();
        oscillator.type = 'triangle';
        oscillator.frequency.value = frequency;
        gain.gain.setValueAtTime(.035, t);
        gain.gain.exponentialRampToValueAtTime(.001, t + .12);
        oscillator.connect(gain).connect(audio.destination);
        oscillator.start(t);
        oscillator.stop(t + .13);
    });
}

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const money = amount => '$' + amount.toLocaleString() + 'K';

function project(x, y, z = 0) {
    return [centerX + (x - y) * scale, centerY + (x + y - 9) * scale * .48 - z * scale];
}

function polygon(points, fill, stroke) {
    ctx.beginPath();
    points.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y));
    ctx.closePath();
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 1; ctx.stroke(); }
}

function flat(x, y, w, h, z, fill, stroke) {
    const points = [project(x, y, z), project(x + w, y, z), project(x + w, y + h, z), project(x, y + h, z)];
    polygon(points, fill, stroke);
    return points;
}

function box(x, y, w, h, z, height, colors) {
    const top = z + height;
    polygon([project(x + w, y, top), project(x + w, y + h, top), project(x + w, y + h, z), project(x + w, y, z)], colors[1]);
    polygon([project(x, y + h, top), project(x + w, y + h, top), project(x + w, y + h, z), project(x, y + h, z)], colors[2]);
    flat(x, y, w, h, top, colors[0], '#ffffff45');
}

function tileXY(i) {
    if (i < 8) return [8 - i, 8];
    if (i < 16) return [0, 16 - i];
    if (i < 24) return [i - 16, 0];
    return [8, i - 24];
}

function textAt(text, x, y, z, size, color, bold = true) {
    const [sx, sy] = project(x, y, z);
    ctx.font = `${bold ? '800' : '500'} ${size * scale}px Arial, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = color;
    ctx.fillText(text, sx, sy);
}

function tileText(text, x, y, size, color, side) {
    const [sx, sy] = project(x, y, .035);
    ctx.save();
    ctx.translate(sx, sy);
    ctx.transform(1, side % 2 ? .48 : -.48, 0, .85, 0, 0);
    ctx.font = `800 ${size * scale}px Arial, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = color;
    ctx.fillText(text, 0, 0);
    ctx.restore();
}

function building(x, y, t) {
    const owner = game.players[t.owner];
    const color = owner.color;
    if (t.type === 'resort') {
        box(x + .29, y + .24, .43, .48, .04, .19, [color, '#c5a277', '#e4c399']);
        textAt('🌴', x + .48, y + .49, .38, .32, '#245840');
        return;
    }
    if (!t.level) {
        box(x + .22, y + .2, .56, .45, .03, .05, [color, '#aab5a0', '#bdc9b3']);
        textAt('⚑', x + .5, y + .4, .18, .25, '#fff');
        return;
    }
    const count = t.level === 4 ? 1 : t.level;
    for (let j = 0; j < count; j++) {
        const bx = x + .15 + (j % 2) * .33;
        const by = y + .13 + Math.floor(j / 2) * .30;
        const h = t.level === 4 ? .72 : .23 + j * .09;
        const width = t.level === 4 ? .65 : .28;
        box(bx, by, width, width, .03, h, [color, '#c4d1d4', '#edf4eb']);
        flat(bx + .025, by + .025, width - .05, width - .05, .03 + h + .005, color);
        // Windows on the two visible facades.
        for (let k = 0; k < Math.max(1, Math.floor(h / .13)); k++) {
            const z = .08 + k * .13;
            polygon([project(bx + width + .002, by + .07, z), project(bx + width + .002, by + .15, z), project(bx + width + .002, by + .15, z + .065), project(bx + width + .002, by + .07, z + .065)], '#6b9db9');
            polygon([project(bx + .07, by + width + .002, z), project(bx + .15, by + width + .002, z), project(bx + .15, by + width + .002, z + .065), project(bx + .07, by + width + .002, z + .065)], '#6b9db9');
        }
    }
}

function drawToken(p, i) {
    if (p.out) return;
    let [x, y] = tileXY(p.pos);
    let lift = 0;
    if (moving?.player === i) {
        const t = moving.progress;
        x = moving.from[0] + (moving.to[0] - moving.from[0]) * t;
        y = moving.from[1] + (moving.to[1] - moving.from[1]) * t;
        lift = Math.sin(t * Math.PI) * .20;
    }
    const [sx, sy] = project(x + .34 + (i % 2) * .30, y + .25 + Math.floor(i / 2) * .29, .08 + lift);
    const r = scale * .18;
    ctx.fillStyle = '#334e3e40';
    ctx.beginPath(); ctx.ellipse(sx + 2, sy + 2, r * 1.3, r * .55, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = p.color;
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.roundRect(sx - r * .7, sy - r * 1.7, r * 1.4, r * 1.9, r * .4); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#ffe0b6';
    ctx.beginPath(); ctx.arc(sx, sy - r * 2.0, r * .95, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.font = `${r * 1.65}px Arial`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(avatars[i], sx, sy - r * 2.02);
    if (started && game.turn === i && game.phase !== 'finished') {
        polygon([[sx, sy - r * 3.2], [sx - r * .55, sy - r * 4.2], [sx + r * .55, sy - r * 4.2]], p.color, '#fff');
    }
}

// Decorative park inside the property circuit.
function tree(x, y) {
    const [sx, sy] = project(x, y, .02);
    const r = scale * .18;
    ctx.fillStyle = '#315e3730';
    ctx.beginPath();
    ctx.ellipse(sx, sy, r * 1.4, r * .5, 0, 0, Math.PI * 2);
    ctx.fill();
    box(x - .035, y - .035, .07, .07, .02, .24, ['#c49b5e', '#926c43', '#b98c4b']);
    for (const [dx, dy, k, color] of [[-.35, -.1, .85, '#32965d'], [.37, -.12, .82, '#46b976'], [0, -.65, 1, '#6bc981']]) {
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(sx + dx * r, sy - .26 * scale + dy * r, r * k, 0, Math.PI * 2);
        ctx.fill();
    }
}

function park() {
    flat(1.18, 1.18, 6.64, 6.64, .013, '#e1dfb1');
    flat(1.48, 1.48, 6.04, 6.04, .015, '#8bc968');
    flat(1.6, 1.6, 5.8, 5.8, .017, '#a6d87b', '#cde6a3');
    for (const [x, y] of [[1.83,2.3],[2.3,1.83],[6.7,1.83],[7.17,2.3],[1.83,6.7],[2.3,7.17],[6.7,7.17],[7.17,6.7]]) {
        flat(x - .22, y - .22, .44, .44, .019, '#77b65f');
        tree(x, y);
    }
    for (const [x, y] of [[2.35,2.35],[6.65,6.65]]) {
        box(x - .40, y - .40, .8, .8, .02, .09, ['#f9efd9','#adbdad','#ced6c6']);
        flat(x - .30, y - .30, .6, .6, .115, '#53c5dd');
        box(x - .08, y - .08, .16, .16, .12, .19, ['#edf7f6','#b8d9d8','#d9eded']);
        const [sx, sy] = project(x, y, .35);
        ctx.strokeStyle = '#d8faff';
        ctx.lineWidth = Math.max(1, scale * .025);
        for (const dir of [-1, 1]) {
            ctx.beginPath();
            ctx.moveTo(sx, sy);
            ctx.quadraticCurveTo(sx + dir * scale * .23, sy - scale * .15, sx + dir * scale * .25, sy + scale * .18);
            ctx.stroke();
        }
    }
}

function draw() {
    if (use3D && world) {
        try {
            polygons = world.render(game, moving, avatars, tileXY, hover, started);
            return;
        } catch (error) {
            console.warn('3D rendering failed; switching to 2D:', error);
            use3D = false;
            $('world3d').hidden = true;
            document.body.classList.remove('world-3d');
            $('cameraControls').hidden = true;
        }
    }
    const gradient = ctx.createLinearGradient(0, 0, 0, H);
    gradient.addColorStop(0, '#49b6e5'); gradient.addColorStop(.55, '#98dcec'); gradient.addColorStop(1, '#d0f2dc');
    ctx.fillStyle = gradient; ctx.fillRect(0, 0, W, H);
    // Atmospheric clouds and soft island shadow.
    for (let i = 0; i < 8; i++) {
        const x = W * ((i * .173 + .04) % 1), y = H * (.12 + (i % 3) * .28);
        ctx.fillStyle = '#ffffff30'; ctx.beginPath(); ctx.ellipse(x, y, 75, 17, -.1, 0, Math.PI * 2); ctx.fill();
    }
    const [sx, sy] = project(4.5, 4.5, -.35);
    ctx.fillStyle = '#3b758334'; ctx.beginPath(); ctx.ellipse(sx + 15, sy + 20, scale * 8.3, scale * 4.1, 0, 0, Math.PI * 2); ctx.fill();
    box(-.13, -.13, 9.26, 9.26, -.36, .26, ['#b1c99a', '#60796b', '#839c85']);
    box(0, 0, 9, 9, -.10, .10, ['#a5d36d', '#b0b8ae', '#d1d1ba']);
    flat(1, 1, 7, 7, .006, '#a7d77b', '#d0e7a4');
    // Subtle grass checkerboard and inset pathway.
    for (let x = 1; x < 8; x++) for (let y = 1; y < 8; y++) if ((x + y) % 2) flat(x, y, 1, 1, .009, '#a0cf72');
    flat(1.09, 1.09, 6.82, 6.82, .012, null, '#e0efb9');
    park();
    polygons = [];
    const targets = game.targets();
    for (let i = 0; i < 32; i++) {
        const [x, y] = tileXY(i), t = game.tiles[i];
        const special = {start:'#b7e1ab', island:'#86d8de', expo:'#e6b5db', travel:'#b7d2fa', chance:'#f9e0a8', tax:'#d8d6d1'};
        const fill = game.property(t) ? '#fcf8ea' : special[t.type];
        polygons[i] = flat(x + .025, y + .025, .95, .95, .025, fill, '#c6c8b6');
        if (game.property(t)) {
            flat(x + .04, y + .04, .92, .27, .032, t.color);
            if (t.owner >= 0) flat(x + .04, y + .79, .92, .17, .034, game.players[t.owner].color);
            if (t.festival || game.expo === i) textAt('★', x + .83, y + .23, .07, .19, '#de8e1b');
        }
        if (targets.includes(i) && game.turn === localSeat || i === hover) flat(x + .04, y + .04, .92, .92, .038, '#ffffff38', '#fff');
        const side = Math.floor(i / 8);
        const labelX = x + (side % 2 ? .50 : .43);
        const labelY = y + (side % 2 ? .43 : .50);
        tileText(t.name.toUpperCase(), labelX, labelY, t.name.length > 9 ? .115 : .14, '#37505a', side);
        if (game.property(t)) {
            tileText(money(t.owner >= 0 ? game.rent(t) : t.price), x + (side % 2 ? .50 : .72), y + (side % 2 ? .72 : .50), .145, '#305345', side);
        }
        else if (i % 8 !== 0) textAt(t.type === 'chance' ? '✦' : '▤', x + .30, y + .26, .07, .26, '#d49127');
    }
    // Render the miniature city props from back to front.
    const order = game.tiles.map((t, i) => ({ t, i, xy: tileXY(i) })).sort((a, b) => a.xy[0] + a.xy[1] - b.xy[0] - b.xy[1]);
    for (const {t, i, xy: [x, y]} of order) {
        if (t.owner >= 0) building(x, y, t);
        else if (i % 8 === 0) {
            textAt({start:'🏁', island:'🏝️', expo:'🏟️', travel:'✈️'}[t.type], x + .46, y + .29, .16, .43, '#34555f');
        } else if (t.type === 'resort') textAt('🌴', x + .35, y + .22, .12, .25, '#235e3e');
        game.players.forEach((p, k) => { if (p.pos === i && moving?.player !== k) drawToken(p, k); });
    }
    if (moving) drawToken(game.players[moving.player], moving.player);
}

function resize() {
    W = innerWidth; H = innerHeight;
    const dpr = Math.min(devicePixelRatio || 1, 2);
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (world) world.resize(W, H, dpr);
    scale = Math.min(W * .87 / 18, H * (W < 760 ? .58 : .80) / 9.2);
    centerX = W / 2; centerY = H * (W < 760 ? .39 : .50);
    draw();
}

function dice(values) {
    if (world) world.diceValues = [...values];
    const dots = [[], [4], [0, 8], [0, 4, 8], [0, 2, 6, 8], [0, 2, 4, 6, 8], [0, 2, 3, 5, 6, 8]];
    $('diceResult').textContent = values.join(' + ') + ' = ' + (values[0] + values[1]);
    $('dice').replaceChildren();
    for (const v of values) {
        const die = document.createElement('div'); die.className = 'die'; die.setAttribute('aria-label', String(v));
        for (let i = 0; i < 9; i++) {
            const pip = document.createElement('i'); if (dots[v].includes(i)) pip.className = 'pip'; die.append(pip);
        }
        $('dice').append(die);
    }
}

function button(label, handler, primary = false, disabled = false) {
    const b = document.createElement('button');
    b.textContent = label; b.disabled = disabled;
    if (primary) b.className = 'primary';
    b.onclick = handler;
    $('actions').append(b);
}

// Property information uses the same pricing functions as the rules engine.
function propertyDetails(element, tile) {
    element.replaceChildren();
    const title = document.createElement('strong');
    title.className = 'property-title';
    title.textContent = tile.name;
    element.style.setProperty('--property-color', tile.color || '#7dc9c1');
    const owner = document.createElement('span');
    owner.className = 'property-owner';
    owner.textContent = tile.owner < 0 ? 'AVAILABLE' : game.players[tile.owner].name + ' owns this';
    const facts = document.createElement('div');
    facts.className = 'property-facts';
    const values = [
        ['Land price', money(tile.price)],
        ['Rent', money(game.rent(tile))],
        ['Building', tile.type === 'resort' ? 'Resort' : ['Land', '1 house', '2 houses', '3 houses', 'Hotel'][tile.level]]
    ];
    for (const [label, value] of values) {
        const item = document.createElement('div');
        const caption = document.createElement('small');
        caption.textContent = label;
        const amount = document.createElement('b');
        amount.textContent = value;
        item.append(caption, amount);
        facts.append(item);
    }
    element.append(title, owner, facts);
    if (tile.festival || game.expo === game.tiles.indexOf(tile)) {
        const event = document.createElement('small');
        event.className = 'property-event';
        event.textContent = [tile.festival ? '★ Festival' : '', game.expo === game.tiles.indexOf(tile) ? '★ Expo' : ''].filter(Boolean).join(' · ');
        element.append(event);
    }
}

function render() {
    if (world) world.diceValues = [...game.dice];
    draw();
    if (!started) return;
    $('controls').hidden = false; $('round').hidden = false;
    $('round').textContent = `ROUND ${Math.min(game.round, 50)} / 50`;
    $('players').replaceChildren();
    game.players.forEach((p, i) => {
        const el = document.createElement('div');
        el.className = 'player' + (game.turn === i && game.phase !== 'finished' ? ' active' : '') + (p.out ? ' out' : '');
        el.style.setProperty('--color', p.color);
        el.style.order = (i - localSeat + game.players.length) % game.players.length;
        el.dataset.seat = (i - localSeat + game.players.length) % game.players.length;
        const avatar = document.createElement('div'); avatar.className = 'avatar'; avatar.textContent = avatars[i];
        const stats = document.createElement('div'); stats.className = 'stats';
        const name = document.createElement('b'); name.textContent = onlineMode ? p.name + (i === localSeat ? ' · You' : '') : i ? p.name + ' · AI' : p.name;
        const cash = document.createElement('strong'); cash.textContent = money(p.cash);
        const worth = document.createElement('small'); worth.textContent = p.out ? 'BANKRUPT' : `Net worth ${money(game.net(i))}`;
        const holdings = document.createElement('small');
        holdings.className = 'holdings';
        holdings.textContent = game.tiles.filter(t => t.owner === i).length + ' properties';
        stats.append(name, cash, worth, holdings); el.append(avatar, stats); $('players').append(el);
    });
    $('turn').textContent = game.phase === 'finished' ? 'GAME OVER' : game.turn === localSeat ? 'YOUR TURN' : game.player.name + ' is playing';
    $('message').textContent = onlineMode && onlinePaused ? 'Waiting for players to reconnect…' : game.message;
    dice(game.dice);
    $('actions').replaceChildren();
    const propertyCard = $('propertyCard');
    const tile = game.tiles[game.player.pos];
    propertyCard.hidden = game.phase !== 'decision' || !game.property(tile) || busy;
    if (!propertyCard.hidden) propertyDetails(propertyCard, tile);
    if (game.phase === 'finished') { button('PLAY AGAIN', openMenu, true); return; }
    if (game.turn !== localSeat || busy || paused || onlinePaused) return;
    if (game.phase === 'roll') button('ROLL DICE', roll, true);
    else {
        if (game.phase === 'travel' || game.phase === 'expo') {
            const select = document.createElement('select');
            select.setAttribute('aria-label', 'Choose city');
            for (const i of game.targets()) { const o = document.createElement('option'); o.value = i; o.textContent = game.tiles[i].name; select.append(o); }
            if (select.options.length) { $('actions').append(select); button('Select', () => pick(Number(select.value)), true); }
        }
        for (const o of game.options()) button(o.label, () => act(o), o.id !== 'skip', o.disabled);
    }
}

function animateStep(player, from, to, token) {
    return new Promise(resolve => {
        const begin = performance.now();
        function frame(now) {
            if (token !== generation) {
                moving = null;
                resolve();
                return;
            }
            const progress = Math.min(1, (now - begin) / (175 / speed));
            moving = { player, from, to, progress };
            draw();
            if (progress < 1) requestAnimationFrame(frame);
            else {
                moving = null;
                draw();
                resolve();
            }
        }
        requestAnimationFrame(frame);
    });
}

async function roll() {
    if (busy || paused || game.phase !== 'roll') return;
    if (onlineMode) return onlineAction({ kind: 'roll' });
    const g = game, token = generation;
    busy = true; render();
    sound('dice');
    $('dice').classList.add('rolling');
    if (world) {
        world.rollingSince = performance.now();
        function animateDice(now) {
            if (world.rollingSince === null || token !== generation) return;
            if (now - lastFrame >= 32) { draw(); lastFrame = now; }
            requestAnimationFrame(animateDice);
        }
        let lastFrame = 0;
        requestAnimationFrame(animateDice);
    }
    for (let i = 0; i < 8; i++) {
        dice([1 + Math.floor(Math.random() * 6), 1 + Math.floor(Math.random() * 6)]);
        await sleep((65 + i * 8) / speed);
        if (token !== generation) return;
    }
    $('dice').classList.remove('rolling');
    if (world) world.rollingSince = null;
    const result = g.roll();
    if (!result) { busy = false; render(); return; }
    dice(result.dice);
    draw();
    for (let i = 0; i < result.steps; i++) {
        const player = g.turn;
        const from = tileXY(g.players[player].pos);
        g.step();
        const to = tileXY(g.players[player].pos);
        sound('step');
        await animateStep(player, from, to, token);
        if (token !== generation) return;
    }
    const landedPlayer = g.turn;
    const landedTile = g.tiles[g.players[landedPlayer].pos];
    const beforeCash = g.players[landedPlayer].cash;
    const rentOwner = g.property(landedTile) && landedTile.owner >= 0 && landedTile.owner !== landedPlayer;
    g.land();
    if (result.steps && rentOwner) {
        const loss = Math.max(0, beforeCash - g.players[landedPlayer].cash);
        notify('RENT PAYMENT', g.players[landedPlayer].name + ' · ' + landedTile.name + (loss ? ' · −' + money(loss) + ' cash' : ''), '#e87564');
        sound('rent');
        if (!busy || loss) animateEffect(null, landedTile.owner);
    } else if (result.steps && !g.property(landedTile) && landedTile.type !== 'start') {
        notify(landedTile.name, g.message, '#e7a029');
    }
    if (g.phase === 'finished') sound('win');
    busy = false; render(); schedule();
}

function act(o) {
    if (busy || paused) return;
    if (onlineMode) return onlineAction({ kind: 'act', id: o.id, level: o.level ?? 0 });
    const player = game.player;
    const tile = game.tiles[player.pos];
    const beforeCash = player.cash;
    if (!game.act(o.id, o.level)) return;
    if (['buy', 'upgrade', 'takeover'].includes(o.id)) {
        const title = { buy: 'PROPERTY PURCHASED', upgrade: 'BUILDING UPGRADED', takeover: 'PROPERTY TAKEOVER' }[o.id];
        notify(title, player.name + ' · ' + tile.name + ' · −' + money(beforeCash - player.cash), player.color);
        sound('buy');
        animateEffect(game.tiles.indexOf(tile), game.players.indexOf(player));
    }
    if (game.phase === 'finished') sound('win');
    render(); schedule();
}

function pick(i) {
    if (busy || paused) return;
    if (onlineMode) return onlineAction({ kind: 'select', target: i });
    if (game.select(i)) { render(); schedule(); }
}

let timer;
function schedule() {
    clearTimeout(timer);
    if (onlineMode || !started || paused || busy || game.turn === localSeat || game.phase === 'finished') return;
    timer = setTimeout(() => {
        if (game.phase === 'roll') roll();
        else {
            const o = game.botChoice();
            if (!o) return;
            if (o.target !== undefined) pick(o.target); else act(o);
        }
    }, 850 / speed);
}

function tileHit(event) {
    const x = event.clientX, y = event.clientY;
    return polygons.findIndex(poly => {
        let inside = false;
        for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
            const [xi, yi] = poly[i], [xj, yj] = poly[j];
            if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
        }
        return inside;
    });
}
canvas.addEventListener('pointermove', event => {
    hover = tileHit(event); draw();
    if (hover < 0 || !started) { $('inspect').hidden = true; return; }
    const t = game.tiles[hover];
    $('inspect').hidden = false;
    if (game.property(t)) propertyDetails($('inspect'), t);
    else $('inspect').textContent = t.name;
});
canvas.addEventListener('pointerdown', event => { if (started && game.turn === localSeat) pick(tileHit(event)); });

function openMenu() {
    if (busy) return;
    paused = true; clearTimeout(timer);
    $('resume').hidden = !started || game.phase === 'finished';
    if (typeof syncOnlineMenu === 'function') syncOnlineMenu();
    $('setup').showModal();
}
$('menu').onclick = openMenu;
$('sound').onclick = () => {
    enableAudio();
    soundEnabled = !soundEnabled;
    $('sound').textContent = soundEnabled ? '♫ Sound on' : '♪ Sound off';
    $('sound').setAttribute('aria-pressed', String(soundEnabled));
};
$('resume').onclick = () => { applySettings(); $('setup').close(); paused = false; render(); schedule(); };
$('setup').addEventListener('cancel', e => { e.preventDefault(); if (!$('resume').hidden) $('resume').click(); });
$('start').onclick = () => {
    if (onlineMode) return;
    localSeat = 0; onlinePaused = false;
    enableAudio();
    applySettings();
    cancelAnimationFrame(effectFrame);
    if (world) { world.buildEffect = null; world.reaction = null; }
    moving = null;
    if (world) world.rollingSince = null;
    generation++; clearTimeout(timer); busy = false; paused = false;
    game = new Tycoon($('name').value, $('bots').value);
    avatars = [characters[selectedCharacter].icon, ...characters.filter((_, i) => i !== selectedCharacter).map(c => c.icon)].slice(0, 4);
    clearTimeout(toastTimer);
    $('toast').hidden = true;
    started = true; $('setup').close(); render();
};
// Camera controls affect only the renderer, not gameplay.
function cameraChange(change) {
    if (!world || !use3D) return;
    change(world);
    draw();
}
$('rotateLeft').onclick = () => cameraChange(w => { w.angle -= Math.PI / 12; });
$('rotateRight').onclick = () => cameraChange(w => { w.angle += Math.PI / 12; });
$('zoomOut').onclick = () => cameraChange(w => { w.zoom = Math.max(.7, w.zoom - .1); });
$('zoomIn').onclick = () => cameraChange(w => { w.zoom = Math.min(1.3, w.zoom + .1); });
$('resetCamera').onclick = () => cameraChange(w => { w.angle = Math.PI / 4; w.zoom = 1; });
$('viewMode').onclick = () => {
    use3D = !use3D;
    $('world3d').hidden = !use3D;
    document.body.classList.toggle('world-3d', use3D);
    $('viewMode').textContent = use3D ? '2D' : '3D';
    draw();
};
$('world3d').addEventListener('webglcontextlost', event => {
    event.preventDefault();
    use3D = false;
    $('world3d').hidden = true;
    document.body.classList.remove('world-3d');
    $('cameraControls').hidden = true;
    draw();
});
window.addEventListener('resize', resize);
setupCharacters();
resize(); openMenu();
