'use strict';

// ==================================================
// INITIALIZATION
// ==================================================

const $ = id => document.getElementById(id);

const socket = typeof io === 'function' ? io() : null;

let state = null;
let armed = false;
let busy = false;
let pendingWild = null;

let mode = 'online';
let onlineConnected = false;

const local = new LocalUno(s => receive(s));

const me = () => mode === 'solo' ? local.id : socket?.id;

const colors = ['red', 'yellow', 'green', 'blue'];

const label = v => ({
    skip: '⊘',
    reverse: '⇄',
    wild: 'WILD'
}[v] || v);


// ==================================================
// GAME REQUEST HANDLER
// ==================================================

function request(event, data = {}, done) {

    // Local AI mode
    if (mode === 'solo') {

        const res = local.act(event, data);

        if (!res.ok) {
            $('message').textContent = res.message;
        } else {
            done?.();
        }

        return;
    }

    // Online multiplayer mode
    if (busy || !socket?.connected) {
        return;
    }

    busy = true;

    socket.timeout(5000).emit(
        'uno:' + event,
        data,
        (err, res) => {

            busy = false;

            if (err || !res?.ok) {
                $('message').textContent =
                    res?.message ||
                    'Connection timed out. Try again.';

                return;
            }

            done?.();
        }
    );
}


// ==================================================
// RESET GAME
// ==================================================

function reset() {

    local.stop();

    mode = 'online';

    $('connection').textContent = onlineConnected
        ? '● CONNECTED'
        : '● OFFLINE';

    $('connection').style.color = onlineConnected
        ? '#4ade80'
        : '#f87171';

    $('create').disabled = !onlineConnected;
    $('join').disabled = !onlineConnected;

    state = null;
    armed = false;
    pendingWild = null;

    if ($('picker').open) {
        $('picker').close();
    }

    $('lobby').hidden = false;
    $('room').hidden = true;
}


// ==================================================
// SOCKET CONNECTION
// ==================================================

socket?.on('connect', () => {

    onlineConnected = true;

    if (mode === 'solo') {
        return;
    }

    $('connection').textContent = '● CONNECTED';
    $('connection').style.color = '#4ade80';

    $('create').disabled = false;
    $('join').disabled = false;
});


socket?.on('disconnect', () => {

    onlineConnected = false;
    busy = false;

    if (mode === 'solo') {
        return;
    }

    reset();

    $('connection').textContent = '● DISCONNECTED';
    $('connection').style.color = '#f87171';

    $('create').disabled = true;
    $('join').disabled = true;

    $('message').textContent =
        'Disconnected. Rejoin or create a room after reconnecting.';
});


// Disable multiplayer buttons before connecting
$('create').disabled = true;
$('join').disabled = true;


// ==================================================
// SOLO AI MODE
// ==================================================

$('solo').onclick = () => {

    if (busy) {
        return;
    }

    mode = 'solo';
    armed = false;
    state = null;

    $('connection').textContent = '● SOLO MODE';
    $('connection').style.color = '#fde68a';

    local.start(
        $('name').value,
        $('botCount').value
    );
};


// ==================================================
// RULES DIALOG
// ==================================================

$('rulesButton').onclick = () => {
    $('rules').showModal();
};


$('closeRules').onclick = () => {
    $('rules').close();
};


// ==================================================
// MULTIPLAYER ROOM CONTROLS
// ==================================================

$('create').onclick = () => {

    request('create', {
        name: $('name').value
    });
};


$('join').onclick = () => {

    request('join', {
        name: $('name').value,
        code: $('code').value
    });
};


$('code').onkeydown = e => {

    if (e.key === 'Enter') {
        $('join').click();
    }
};


$('leave').onclick = () => {

    request('leave', {}, () => {

        reset();

        $('message').textContent = 'You left the room.';
    });
};


$('copy').onclick = async () => {

    if (!state) {
        return;
    }

    try {

        await navigator.clipboard.writeText(state.code);

        $('message').textContent = 'Room code copied!';

    } catch {

        $('message').textContent = 'Room code: ' + state.code;
    }
};


// ==================================================
// GAME CONTROL BUTTONS
// ==================================================

$('start').onclick = () => {
    request('start');
};


$('draw').onclick = () => {
    request('draw');
};


$('pass').onclick = () => {
    request('pass');
};


$('catch').onclick = () => {
    request('catch');
};


// ==================================================
// UNO BUTTON
// ==================================================

$('uno').onclick = () => {

    if (state?.hand.length === 2) {

        armed = !armed;

        render();

    } else {

        request('call');
    }
};


// ==================================================
// PLAYING CARDS
// ==================================================

function play(c, color) {

    const called = armed;

    armed = false;

    request('play', {
        id: c.id,
        color,
        callUno: called
    });
}


function choose(c) {

    // Regular cards can be played immediately
    if (c.color !== 'wild') {
        return play(c);
    }

    // Wild cards require color selection
    pendingWild = c;

    $('picker').showModal();
}


// ==================================================
// WILD CARD COLOR SELECTION
// ==================================================

for (const color of colors) {

    const b = document.createElement('button');

    b.className = color;
    b.textContent = color.toUpperCase();

    b.onclick = () => {

        const c = pendingWild;

        pendingWild = null;

        $('picker').close();

        if (c) {
            play(c, color);
        }
    };

    $('colors').append(b);
}


$('cancelColor').onclick = () => {

    pendingWild = null;

    $('picker').close();
};


$('picker').addEventListener('cancel', () => {

    pendingWild = null;
});


// ==================================================
// CARD VISUAL REPRESENTATION
// ==================================================

function card(el, c) {

    el.className = 'playing ' + c.color;

    el.replaceChildren();

    // Small symbol in the card corner
    const small = document.createElement('span');

    small.className = 'corner';
    small.textContent = label(c.value);

    // Main card number or symbol
    const value = document.createElement('span');

    value.textContent = label(c.value);

    el.append(small, value);

    el.setAttribute(
        'aria-label',
        c.color + ' ' + c.value
    );
}


// ==================================================
// MAIN GAME RENDERING
// ==================================================

function render() {

    if (!state) {
        return;
    }

    const s = state;

    const playing = s.phase === 'playing';
    const mine = s.turnId === me();
    const host = s.hostId === me();


    // ----------------------------------------------
    // Game screen visibility
    // ----------------------------------------------

    $('lobby').hidden = true;
    $('room').hidden = false;

    $('roomCode').textContent = s.code;

    $('copy').hidden = mode === 'solo';

    $('arena').classList.toggle(
        'in-match',
        s.phase !== 'lobby'
    );


    // ----------------------------------------------
    // Player arrangement
    // ----------------------------------------------

    $('players').replaceChildren();

    const ordered = s.players
        .slice(s.players.findIndex(p => p.id === me()))
        .concat(
            s.players.slice(
                0,
                s.players.findIndex(p => p.id === me())
            )
        );

    const opponents = ordered.filter(p => p.id !== me());

    $('players').style.setProperty(
        '--opponents',
        opponents.length
    );


    // ----------------------------------------------
    // Render each player
    // ----------------------------------------------

    for (const [i, p] of ordered.entries()) {

        const row = document.createElement('div');

        row.className =
            'person' +
            (playing && p.id === s.turnId ? ' active' : '') +
            (p.id === me() ? ' self' : ' opponent');

        row.style.setProperty(
            '--seat',
            Math.max(0, i - 1)
        );


        // ------------------------------------------
        // Opponent card backs
        // ------------------------------------------

        if (p.id !== me()) {

            const backs = document.createElement('div');

            backs.className = 'mini-hand';

            for (let k = 0; k < Math.min(p.count, 9); k++) {

                const mini = document.createElement('i');

                mini.style.setProperty('--i', k);

                mini.style.setProperty(
                    '--n',
                    Math.min(p.count, 9)
                );

                backs.append(mini);
            }

            row.append(backs);
        }


        // ------------------------------------------
        // Player avatar
        // ------------------------------------------

        const avatar = document.createElement('span');

        avatar.className = 'avatar';

        avatar.textContent = p.id === me()
            ? '🦉'
            : ['🦊', '🐼', '🐱', '🐸', '🐻'][
                Math.max(0, i - 1) % 5
            ];

        row.append(avatar);


        // ------------------------------------------
        // Player name
        // ------------------------------------------

        const title = document.createElement('b');

        title.textContent =
            p.name + (p.id === me() ? ' (You)' : '');


        // ------------------------------------------
        // Player information
        // ------------------------------------------

        const detail = document.createElement('small');

        detail.textContent =
            (p.id === s.hostId ? 'HOST · ' : '') +
            (
                s.phase === 'lobby'
                    ? 'Ready'
                    : p.count + ' cards' +
                      (p.called ? ' · UNO!' : '')
            );

        row.append(title, detail);

        $('players').append(row);
    }


    // ----------------------------------------------
    // Lobby and match status
    // ----------------------------------------------

    $('waiting').hidden = playing;

    $('table').hidden = s.phase === 'lobby';

    $('waitingTitle').textContent =
        s.phase === 'finished'
            ? s.winner + ' wins!'
            : 'Waiting for friends';

    $('waitingText').textContent = host
        ? (
            s.players.length < 2
                ? 'Invite at least one friend.'
                : 'Ready to start.'
        )
        : 'Waiting for host.';

    $('start').textContent =
        s.phase === 'finished'
            ? 'PLAY AGAIN'
            : 'START MATCH';

    $('start').disabled =
        !host || s.players.length < 2;

    $('message').textContent =
        s.phase === 'lobby'
            ? s.message || ''
            : '';

    $('roundMessage').textContent = s.message || '';


    // Stop rendering the game table in the lobby
    if (s.phase === 'lobby') {
        return;
    }


    // ----------------------------------------------
    // Discard pile
    // ----------------------------------------------

    if (s.top) {
        card($('top'), s.top);
    }


    // ----------------------------------------------
    // Active card color
    // ----------------------------------------------

    $('activeColor').className = s.color || '';

    $('activeColor').textContent = s.color || '';


    // ----------------------------------------------
    // Current player turn
    // ----------------------------------------------

    $('turn').textContent = playing
        ? (
            mine
                ? 'YOUR TURN'
                : (
                    s.players.find(p => p.id === s.turnId)?.name ||
                    ''
                ) + '’s turn'
        )
        : 'ROUND OVER';


    // ----------------------------------------------
    // Game direction
    // ----------------------------------------------

    $('direction').textContent = s.dir === 1
        ? '↻ Clockwise'
        : '↺ Counterclockwise';


    // ----------------------------------------------
    // Draw pile
    // ----------------------------------------------

    $('deckCount').textContent = s.deckCount + ' cards';


    // ----------------------------------------------
    // Draw and pass buttons
    // ----------------------------------------------

    $('draw').disabled =
        !playing ||
        !mine ||
        s.drawn !== null;

    $('pass').disabled =
        !playing ||
        !mine ||
        s.drawn === null;


    // ----------------------------------------------
    // UNO button status
    // ----------------------------------------------

    $('uno').disabled =
        !playing ||
        ![1, 2].includes(s.hand.length) ||
        s.players.find(p => p.id === me())?.called;

    $('uno').textContent = armed
        ? 'UNO ARMED ✓'
        : 'CALL UNO';

    $('uno').classList.toggle('armed', armed);


    // ----------------------------------------------
    // Catch UNO button
    // ----------------------------------------------

    $('catch').disabled =
        !playing ||
        !s.catchId ||
        s.catchId === me();


    // ----------------------------------------------
    // Player hand
    // ----------------------------------------------

    $('handCount').textContent = s.hand.length + ' cards';

    $('hand').replaceChildren();

    $('hand').style.setProperty(
        '--count',
        s.hand.length
    );


    // ----------------------------------------------
    // Render each playable card
    // ----------------------------------------------

    for (const [i, c] of s.hand.entries()) {

        const b = document.createElement('button');

        card(b, c);

        b.style.setProperty('--i', i);

        b.style.setProperty(
            '--middle',
            (s.hand.length - 1) / 2
        );

        b.disabled =
            !playing ||
            !s.playable.includes(c.id);

        b.onclick = () => {
            choose(c);
        };

        $('hand').append(b);
    }
}


// ==================================================
// RECEIVE UPDATED GAME STATE
// ==================================================

function receive(s) {

    if (
        !state ||
        state.phase !== s.phase ||
        s.hand.length !== 2
    ) {
        armed = false;
    }

    state = s;


    // Close the wild card picker if the card
    // is no longer playable
    if (
        pendingWild &&
        (
            !s.playable.includes(pendingWild.id) ||
            s.phase !== 'playing'
        )
    ) {

        pendingWild = null;

        if ($('picker').open) {
            $('picker').close();
        }
    }

    render();
}


// ==================================================
// ONLINE MULTIPLAYER STATE UPDATES
// ==================================================

socket?.on('uno:state', s => {

    if (mode === 'online') {
        receive(s);
    }
});