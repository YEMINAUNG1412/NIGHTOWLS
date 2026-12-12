/* Online adapter: the server runs the same rules engine as solo mode. */
'use strict';

const tycoonSocket = typeof io === 'function' ? io() : null;
let onlineRoom = null;
let onlinePending = false;
let onlineRevision = -1;
let onlineMotion = 0;
const sessionKey = 'night-tycoon-room-v7';

function status(message) {
    $('onlineStatus').textContent = message;
    if (onlineMode && started) $('message').textContent = message;
}

function saveSession(data) {
    try {
        if (data) sessionStorage.setItem(sessionKey, JSON.stringify({ code: data.code, token: data.token }));
        else sessionStorage.removeItem(sessionKey);
    } catch { /* Private browsing may prevent storage. */ }
}

function syncOnlineMenu() {
    const selected = $('mode').value === 'online';
    const inRoom = !!onlineRoom;
    $('mode').disabled = inRoom;
    $('onlinePanel').hidden = !selected;
    $('botsLabel').hidden = selected;
    $('turnLimit').parentElement.hidden = selected;
    $('start').hidden = selected;
    $('roomEntry').hidden = inRoom;
    $('roomLobby').hidden = !inRoom;
    $('createRoom').disabled = $('joinRoom').disabled = onlinePending || !tycoonSocket?.connected;
    if (inRoom) {
        $('roomCode').textContent = onlineRoom.code;
        $('roomMembers').replaceChildren();
        onlineRoom.seats.forEach((seat, i) => {
            const row = document.createElement('div');
            row.textContent = `${seat.avatar} ${seat.name}${i === 0 ? ' · HOST' : ''}${i === localSeat ? ' · You' : ''}${seat.connected ? '' : ' · Offline'}`;
            $('roomMembers').append(row);
        });
        const playing = onlineRoom.game && onlineRoom.game.phase !== 'finished';
        $('startOnline').hidden = !!playing;
        $('startOnline').textContent = onlineRoom.game ? 'PLAY AGAIN' : 'START MATCH';
        $('startOnline').disabled = !onlineRoom.host || onlineRoom.seats.length < 2 || onlineRoom.paused || onlinePending;
        $('leaveOnline').disabled = onlinePending || !tycoonSocket?.connected;
    }
}

function requestOnline(event, data = {}, done) {
    if (onlinePending || !tycoonSocket?.connected) return;
    onlinePending = true;
    syncOnlineMenu();
    tycoonSocket.timeout(6000).emit('tycoon:' + event, data, (error, result) => {
        onlinePending = false;
        if (error || !result?.ok) {
            const message = result?.message || 'Connection timed out. Try again.';
            if (event === 'resume' && !error) exitOnline(message);
            else {
                if (event === 'create' || event === 'join') onlineMode = false;
                status(message);
            }
        } else if (done) done(result);
        syncOnlineMenu();
    });
}

function onlineAction(data) {
    if (onlinePaused || game.turn !== localSeat || !onlineRoom) return;
    requestOnline('action', { ...data, revision: onlineRevision });
}

function enterOnline(event) {
    if (onlinePending || !tycoonSocket?.connected) return;
    if (busy) return;
    onlineMode = true;
    generation++;
    clearTimeout(timer);
    started = false;
    paused = false;
    onlineRevision = -1;
    enableAudio();
    applySettings();
    requestOnline(event, { name: $('name').value, character: selectedCharacter, code: $('joinCode').value }, saveSession);
}

function exitOnline(message) {
    saveSession(null);
    onlineRoom = null;
    onlineRevision = -1;
    onlineMode = false;
    onlinePaused = false;
    onlinePending = false;
    localSeat = 0;
    started = false;
    busy = false;
    paused = false;
    generation++;
    onlineMotion++;
    moving = null;
    if (world) world.rollingSince = null;
    game = new Tycoon('Night Owl', 3);
    $('players').replaceChildren();
    $('controls').hidden = true;
    $('round').hidden = true;
    $('resume').hidden = true;
    $('mode').value = 'online';
    syncOnlineMenu();
    status(message);
    draw();
    if (!$('setup').open) $('setup').showModal();
}

$('mode').onchange = () => {
    if (!onlineRoom) onlineMode = false;
    syncOnlineMenu();
};
$('createRoom').onclick = () => enterOnline('create');
$('joinRoom').onclick = () => enterOnline('join');
$('startOnline').onclick = () => requestOnline('start');
$('leaveOnline').onclick = () => requestOnline('leave', {}, () => exitOnline('You left the room.'));
$('copyRoom').onclick = async () => {
    if (!onlineRoom) return;
    try { await navigator.clipboard.writeText(onlineRoom.code); status('Room code copied!'); }
    catch { status('Room code: ' + onlineRoom.code); }
};

if (tycoonSocket) {
    tycoonSocket.on('connect', () => {
        onlinePaused = !!onlineRoom;
        status('Connected · Create or join a room.');
        syncOnlineMenu();
        let saved;
        try { saved = JSON.parse(sessionStorage.getItem(sessionKey)); } catch { /* no saved room */ }
        if (saved?.code && saved?.token) {
            onlineMode = true;
            $('mode').value = 'online';
            onlineRevision = -1;
            requestOnline('resume', saved, saveSession);
        }
    });
    tycoonSocket.on('disconnect', () => {
        onlinePending = false;
        onlinePaused = true;
        syncOnlineMenu();
        if (onlineMode && started) { busy = false; render(); }
        status('Disconnected. Attempting to reconnect…');
    });
    tycoonSocket.on('tycoon:closed', data => exitOnline(data.message));
    tycoonSocket.on('tycoon:state', data => {
        if (!onlineMode || data.revision <= onlineRevision) return;
        const previous = onlineRoom?.game;
        onlineRoom = data;
        onlineRevision = data.revision;
        localSeat = data.you;
        onlinePaused = data.paused;
        syncOnlineMenu();
        status(data.paused ? 'Waiting for a disconnected player…' : `Room ${data.code} · ${data.seats.length}/4 players`);
        if (!data.game) return;
        const newMatch = !started || !previous || previous.phase === 'finished' && data.game.phase !== 'finished';
        // Restore methods on a read-only-for-gameplay local snapshot for drawing.
        game = Object.assign(Object.create(Tycoon.prototype), data.game);
        avatars = data.seats.map(seat => seat.avatar);
        started = true;
        if (newMatch) {
            paused = false;
            $('setup').close();
            $('resume').hidden = false;
            applySettings();
        }
        busy = game.phase === 'moving';
        const motion = ++onlineMotion;
        moving = null;
        if (world) world.rollingSince = null;
        if (game.phase === 'moving' && !data.move && world) world.rollingSince = performance.now();
        if (previous && previous.phase === 'roll' && game.phase === 'moving') sound('dice');
        render();
        if (data.move) {
            sound('step');
            const start = performance.now();
            const from = tileXY(data.move.from), to = tileXY(data.move.to);
            function frame(now) {
                if (motion !== onlineMotion) return;
                const progress = Math.min(1, (now - start) / 170);
                moving = progress < 1 ? { player: data.move.player, from, to, progress } : null;
                draw();
                if (progress < 1) requestAnimationFrame(frame);
            }
            requestAnimationFrame(frame);
        }
        if (previous && game.phase === 'finished' && previous.phase !== 'finished') sound('win');
        if (previous) {
            const changed = game.tiles.findIndex((tile, i) => tile.owner >= 0 && (tile.owner !== previous.tiles[i].owner || tile.level !== previous.tiles[i].level));
            if (changed >= 0) { sound('buy'); animateEffect(changed, game.tiles[changed].owner); }
        }
    });
} else status('Online server unavailable. VS AI still works.');
syncOnlineMenu();
