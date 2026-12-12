'use strict';

const { randomBytes, randomInt } = require('crypto');
const Tycoon = require('../public/games/tycoon/engine');

// Each room owns a single authoritative game. Clients submit intentions only.
module.exports = function setupTycoonMultiplayer(io, settings = {}) {
    const rooms = new Map();
    const memberships = new Map();
    const grace = settings.grace ?? 120000;
    const stepDelay = settings.stepDelay ?? 230;
    const roomLimit = 200;
    const random = () => randomInt(1000000) / 1000000;
    const icons = ['🦉', '🦊', '🐼', '🐱', '🐸', '🐻'];
    const cleanName = name => String(name ?? '').trim().slice(0, 16) || 'Night Owl';
    const character = value => Number.isInteger(value) && value >= 0 && value < icons.length ? value : 0;
    const fail = message => ({ ok: false, message });

    function code() {
        let result;
        do { result = randomBytes(3).toString('hex').toUpperCase(); } while (rooms.has(result));
        return result;
    }

    function snapshot(game) {
        if (!game) return null;
        const keys = ['tiles', 'players', 'turn', 'round', 'phase', 'message', 'winner', 'doubles', 'dice', 'extra', 'expo'];
        return Object.fromEntries(keys.map(key => [key, game[key]]));
    }

    function broadcast(room, move = null) {
        room.revision++;
        for (const [you, seat] of room.seats.entries()) {
            if (!seat.socket) continue;
            seat.socket.emit('tycoon:state', {
                code: room.code, revision: room.revision, you,
                host: room.seats[0] === seat, paused: room.seats.some(s => !s.socket),
                seats: room.seats.map(s => ({ name: s.name, avatar: icons[s.character], connected: !!s.socket })),
                game: snapshot(room.game), move
            });
        }
    }

    function close(room, reason) {
        clearTimeout(room.motion);
        rooms.delete(room.code);
        for (const seat of room.seats) {
            clearTimeout(seat.expiry);
            if (seat.socket) {
                memberships.delete(seat.socket.id);
                seat.socket.emit('tycoon:closed', { message: reason });
            }
        }
    }

    function remove(room, seat, reason) {
        clearTimeout(seat.expiry);
        if (seat.socket) memberships.delete(seat.socket.id);
        if (room.game) {
            close(room, reason);
        } else {
            room.seats.splice(room.seats.indexOf(seat), 1);
            if (!room.seats.length) close(room, reason);
            else broadcast(room);
        }
    }

    function attach(room, socket, data) {
        const seat = { name: cleanName(data.name), character: character(data.character), token: randomBytes(24).toString('hex'), socket, expiry: null };
        room.seats.push(seat);
        memberships.set(socket.id, { room, seat });
        broadcast(room);
        return { ok: true, code: room.code, token: seat.token };
    }

    function roll(room) {
        const game = room.game;
        const from = game.player.pos;
        const result = game.roll();
        if (!result) return fail('You cannot roll now.');
        broadcast(room, result.island ? { player: game.turn, from, to: game.player.pos } : null);
        if (!result.steps) return { ok: true };
        let remaining = result.steps;
        const advance = () => {
            if (!rooms.has(room.code) || room.game !== game) return;
            if (remaining > 0) {
                const player = game.turn;
                const from = game.player.pos;
                game.step();
                remaining--;
                broadcast(room, { player, from, to: game.player.pos });
                room.motion = setTimeout(advance, stepDelay);
            } else {
                room.motion = null;
                game.land();
                broadcast(room);
            }
        };
        room.motion = setTimeout(advance, 650);
        return { ok: true };
    }

    io.on('connection', socket => {
        function handle(event, fn) {
            socket.on('tycoon:' + event, (data, ack) => {
                if (typeof ack !== 'function') return;
                try { ack(fn(data && typeof data === 'object' ? data : {})); }
                catch (error) { console.error('Tycoon action:', error); ack(fail('Unable to complete action.')); }
            });
        }

        handle('create', data => {
            if (memberships.has(socket.id)) return fail('Leave your current room first.');
            if (rooms.size >= roomLimit) return fail('Too many rooms. Try again later.');
            const room = { code: code(), seats: [], game: null, motion: null, revision: 0 };
            rooms.set(room.code, room);
            return attach(room, socket, data);
        });
        handle('join', data => {
            if (memberships.has(socket.id)) return fail('Leave your current room first.');
            const room = rooms.get(String(data.code ?? '').trim().toUpperCase());
            if (!room) return fail('Room not found.');
            if (room.game || room.seats.length >= 4) return fail('Room is full or already playing.');
            return attach(room, socket, data);
        });
        handle('resume', data => {
            if (memberships.has(socket.id)) return fail('Already in a room.');
            const room = rooms.get(String(data.code ?? '').toUpperCase());
            const seat = room?.seats.find(s => s.token === data.token);
            if (!seat || seat.socket) return fail('Room expired or seat is already connected.');
            clearTimeout(seat.expiry);
            seat.socket = socket;
            memberships.set(socket.id, { room, seat });
            broadcast(room);
            return { ok: true, code: room.code, token: seat.token };
        });
        handle('start', () => {
            const member = memberships.get(socket.id);
            if (!member) return fail('Join a room first.');
            const { room, seat } = member;
            if (room.seats[0] !== seat) return fail('Only the host can start.');
            if (room.seats.length < 2 || room.seats.some(s => !s.socket)) return fail('Wait for at least two connected players.');
            if (room.game && room.game.phase !== 'finished') return fail('Match already running.');
            room.game = new Tycoon(room.seats[0].name, room.seats.length - 1, random);
            room.game.players.forEach((player, i) => { player.name = room.seats[i].name; });
            broadcast(room);
            return { ok: true };
        });
        handle('action', data => {
            const member = memberships.get(socket.id);
            if (!member) return fail('Join a room first.');
            const { room, seat } = member;
            const game = room.game;
            if (!game || room.seats.some(s => !s.socket)) return fail('Match is waiting for players.');
            if (game.players[game.turn].out || room.seats[game.turn] !== seat) return fail('Not your turn.');
            if (room.motion || game.phase === 'moving' || game.phase === 'finished') return fail('Action unavailable.');
            if (data.revision !== room.revision) return fail('Board changed. Try again.');
            if (data.kind === 'roll') return roll(room);
            let ok = false;
            if (data.kind === 'select' && Number.isInteger(data.target)) ok = game.select(data.target);
            if (data.kind === 'act' && typeof data.id === 'string' && Number.isInteger(data.level)) ok = game.act(data.id, data.level);
            if (!ok) return fail('That action is not allowed.');
            broadcast(room);
            return { ok: true };
        });
        handle('leave', () => {
            const member = memberships.get(socket.id);
            if (!member) return { ok: true };
            const { room, seat } = member;
            remove(room, seat, seat.name + ' left the room. Match ended.');
            return { ok: true };
        });
        socket.on('disconnect', () => {
            const member = memberships.get(socket.id);
            if (!member) return;
            const { room, seat } = member;
            memberships.delete(socket.id);
            seat.socket = null;
            broadcast(room);
            seat.expiry = setTimeout(() => remove(room, seat, seat.name + ' did not reconnect. Match ended.'), grace);
            seat.expiry.unref?.();
        });
    });
    return rooms;
};
