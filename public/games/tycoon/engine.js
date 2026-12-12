/* NIGHT TYCOON — original, offline property game rules. */
(function (root) {
    'use strict';

    const cities = [
        ['Seoul', 'Busan', 'Taipei', 'Osaka', 'Tokyo'],
        ['Bangkok', 'Hanoi', 'Singapore', 'Kuala Lumpur', 'Manila'],
        ['Rome', 'Vienna', 'Paris', 'Amsterdam', 'London'],
        ['Toronto', 'Chicago', 'New York', 'Miami', 'San Francisco']
    ];
    const resorts = ['Jeju', 'Bali', 'Santorini', 'Hawaii'];
    const corners = ['START', 'ISLAND', 'EXPO', 'SKY TRAVEL'];
    const groups = ['#f3b552', '#e9807e', '#83c4aa', '#4db8d9', '#b6a0e6', '#f08ab4', '#9bc65e', '#719be3'];
    const playerColors = ['#ef5667', '#35a3e9', '#f6bd36', '#8bc44f'];

    function makeBoard() {
        const tiles = [];
        for (let side = 0; side < 4; side++) {
            tiles.push({ type: ['start', 'island', 'expo', 'travel'][side], name: corners[side] });
            for (let j = 0; j < 7; j++) {
                if (j === 2) {
                    tiles.push({ type: 'resort', name: resorts[side], price: 170 + side * 40, color: '#59d9d0', owner: -1, level: 0 });
                } else if (j === 4) {
                    tiles.push({ type: side === 3 ? 'tax' : 'chance', name: side === 3 ? 'TAX' : 'LUCK' });
                } else {
                    const k = j - (j > 2 ? 1 : 0) - (j > 4 ? 1 : 0);
                    const group = side * 2 + (k < 2 ? 0 : 1);
                    tiles.push({ type: 'city', name: cities[side][k], price: 70 + side * 65 + k * 12, group, color: groups[group], owner: -1, level: 0, festival: false });
                }
            }
        }
        return tiles;
    }

    class Tycoon {
        constructor(name, bots = 3, random = Math.random) {
            this.random = random;
            this.tiles = makeBoard();
            this.players = Array.from({ length: 1 + Math.max(1, Math.min(3, Number(bots) || 1)) }, (_, i) => ({
                name: i ? ['Luna', 'Pip', 'Milo'][i - 1] : String(name || 'Night Owl').trim().slice(0, 16) || 'Night Owl',
                color: playerColors[i], cash: 2000, pos: 0, laps: 0, island: 0, travel: false, out: false
            }));
            this.turn = 0;
            this.round = 1;
            this.phase = 'roll';
            this.message = 'Your adventure begins!';
            this.winner = null;
            this.doubles = 0;
            this.dice = [1, 1];
            this.extra = false;
            this.expo = -1;
            const available = this.tiles.filter(t => t.type === 'city');
            for (let i = 0; i < 2; i++) {
                const [t] = available.splice(Math.floor(this.random() * available.length), 1);
                t.festival = true;
            }
        }

        get player() { return this.players[this.turn]; }
        property(t) { return t.type === 'city' || t.type === 'resort'; }
        buildCost(t, level) { return Math.round(t.price * [0, .65, .85, 1.1, 1.4][level]); }
        value(t) {
            let value = t.price || 0;
            for (let i = 1; i <= (t.level || 0); i++) value += this.buildCost(t, i);
            return value;
        }
        rent(t) {
            let amount = Math.round(t.price * (t.type === 'resort' ? 1.1 : [.35, .85, 1.55, 2.5, 4][t.level]));
            if (t.festival) amount *= 2;
            if (this.tiles[this.expo] === t) amount *= 2;
            if (t.type === 'city' && this.tiles.filter(x => x.group === t.group).every(x => x.owner === t.owner)) amount *= 2;
            return amount;
        }
        net(i) { return this.players[i].cash + this.tiles.filter(t => t.owner === i).reduce((s, t) => s + this.value(t), 0); }
        pay(amount, recipient = -1) {
            const p = this.player;
            // Liquidate cheapest assets automatically before bankruptcy.
            const assets = this.tiles.filter(t => t.owner === this.turn).sort((a, b) => this.value(a) - this.value(b));
            while (p.cash < amount && assets.length) {
                const t = assets.shift();
                p.cash += Math.floor(this.value(t) / 2);
                t.owner = -1;
                t.level = 0;
            }
            const paid = Math.min(p.cash, amount);
            p.cash -= paid;
            if (recipient >= 0) this.players[recipient].cash += paid;
            if (paid < amount) {
                p.out = true;
                this.message = p.name + ' went bankrupt!';
                this.extra = false;
                this.checkWin();
                return false;
            }
            return true;
        }

        options() {
            const p = this.player;
            const t = this.tiles[p.pos];
            const options = [];
            if (this.phase === 'island') return [{ id: 'bail', label: 'Escape · $200K', disabled: p.cash < 200 }, { id: 'wait', label: 'Wait a turn' }];
            if (this.phase === 'travel' || this.phase === 'expo') return [{ id: 'skip', label: 'Skip' }];
            if (this.phase === 'decision' && this.property(t)) {
                if (t.owner < 0) {
                    const cap = t.type === 'resort' ? 0 : p.laps ? 3 : 2;
                    let cost = t.price;
                    for (let level = 0; level <= cap; level++) {
                        if (level) cost += this.buildCost(t, level);
                        options.push({ id: 'buy', level, label: `${['Land', '1 house', '2 houses', '3 houses'][level]} · $${cost}K`, disabled: p.cash < cost });
                    }
                } else if (t.owner === this.turn && t.type === 'city' && t.level < 4 && (p.laps > 0 || t.level < 2)) {
                    const cost = this.buildCost(t, t.level + 1);
                    options.push({ id: 'upgrade', label: `${t.level === 3 ? 'Hotel' : 'Upgrade'} · $${cost}K`, disabled: p.cash < cost });
                } else if (t.owner !== this.turn && t.type === 'city' && t.level < 4 && !p.out) {
                    const cost = this.value(t) * 2;
                    options.push({ id: 'takeover', label: `Buy out · $${cost}K`, disabled: p.cash < cost });
                }
            }
            if (this.phase === 'decision') options.push({ id: 'skip', label: 'Continue' });
            return options;
        }

        begin() {
            if (this.player.island > 0) this.phase = 'island';
            else if (this.player.travel) this.phase = 'travel';
            else this.phase = 'roll';
            this.message = this.player.name + "'s turn";
        }

        roll() {
            if (this.phase !== 'roll') return null;
            this.dice = [1 + Math.floor(this.random() * 6), 1 + Math.floor(this.random() * 6)];
            this.extra = this.dice[0] === this.dice[1];
            this.doubles = this.extra ? this.doubles + 1 : 0;
            if (this.doubles === 3) {
                this.player.pos = 8;
                this.player.island = 3;
                this.extra = false;
                this.phase = 'decision';
                this.message = 'Three doubles! Sent to the island.';
                return { dice: this.dice, steps: 0, island: true };
            }
            this.phase = 'moving';
            return { dice: this.dice, steps: this.dice[0] + this.dice[1] };
        }

        step() {
            if (this.phase !== 'moving') return;
            const p = this.player;
            p.pos = (p.pos + 1) % this.tiles.length;
            if (p.pos === 0) { p.cash += 300; p.laps++; }
        }

        land() {
            if (this.phase !== 'moving') return;
            const p = this.player;
            const t = this.tiles[p.pos];
            this.phase = 'decision';
            this.message = p.name + ' arrived at ' + t.name + '.';
            if (this.property(t)) {
                if (t.owner >= 0 && t.owner !== this.turn) {
                    const rent = this.rent(t);
                    if (this.pay(rent, t.owner)) this.message = `${p.name} paid $${rent}K rent at ${t.name}.`;
                    else if (!this.winner) this.end();
                }
            } else if (t.type === 'island') {
                p.island = 3;
                this.extra = false;
                this.message = 'Island holiday! Wait three turns or pay to leave.';
            } else if (t.type === 'travel') {
                p.travel = true;
                this.extra = false;
                this.message = 'Choose your destination next turn.';
            } else if (t.type === 'expo') {
                if (this.tiles.some(x => x.type === 'city' && x.owner === this.turn)) {
                    this.phase = 'expo';
                    this.message = 'Select one of your cities to host the expo.';
                }
            } else if (t.type === 'tax') {
                const tax = Math.floor(this.tiles.filter(x => x.owner === this.turn).reduce((s, x) => s + this.value(x), 0) * .1);
                if (this.pay(tax)) this.message = `Property tax: $${tax}K.`;
                else if (!this.winner) this.end();
            } else if (t.type === 'chance') {
                const roll = Math.floor(this.random() * 5);
                if (roll === 0) { p.cash += 200; this.message = 'Lucky investment! +$200K.'; }
                if (roll === 1) { if (this.pay(120)) this.message = 'Repair bill: $120K.'; else if (!this.winner) this.end(); }
                if (roll === 2) { p.pos = 0; p.cash += 300; p.laps++; this.message = 'Free trip to START. +$300K.'; }
                if (roll === 3) { p.pos = 8; p.island = 3; this.extra = false; this.message = 'Stranded on the island!'; }
                if (roll === 4) { p.cash += 80; this.message = 'Business grant! +$80K.'; }
            }
        }

        targets() {
            if (this.phase === 'travel' && this.player.cash >= 50) return this.tiles.map((t, i) => this.property(t) && (t.owner < 0 || t.owner === this.turn) ? i : -1).filter(i => i >= 0);
            if (this.phase === 'expo') return this.tiles.map((t, i) => t.type === 'city' && t.owner === this.turn ? i : -1).filter(i => i >= 0);
            return [];
        }

        select(index) {
            if (!this.targets().includes(index)) return false;
            if (this.phase === 'expo') {
                this.expo = index;
                this.message = `${this.tiles[index].name} is hosting the expo!`;
                this.phase = 'decision';
            } else {
                this.player.cash -= 50;
                this.player.travel = false;
                this.player.pos = index;
                this.phase = 'moving';
                this.land();
            }
            return true;
        }

        act(id, level = 0) {
            const option = this.options().find(o => o.id === id && (id !== 'buy' || o.level === level) && !o.disabled);
            if (!option) return false;
            const p = this.player;
            const t = this.tiles[p.pos];
            if (id === 'bail') { p.cash -= 200; p.island = 0; this.phase = 'roll'; return true; }
            if (id === 'wait') { p.island--; this.extra = false; this.end(); return true; }
            if (id === 'skip' && this.phase === 'travel') { p.travel = false; this.phase = 'roll'; return true; }
            if (id === 'buy') { t.owner = this.turn; t.level = level; p.cash -= this.value(t); this.message = `${p.name} bought ${t.name}!`; }
            if (id === 'upgrade') { p.cash -= this.buildCost(t, t.level + 1); t.level++; this.message = `${p.name} upgraded ${t.name}!`; }
            if (id === 'takeover') { const cost = this.value(t) * 2; p.cash -= cost; this.players[t.owner].cash += cost; t.owner = this.turn; this.message = `${p.name} acquired ${t.name}!`; }
            if (!this.checkWin()) this.end();
            return true;
        }

        checkWin() {
            const active = this.players.map((p, i) => p.out ? -1 : i).filter(i => i >= 0);
            for (const i of active) {
                const resorts = this.tiles.filter(t => t.type === 'resort');
                const monopolies = [...new Set(this.tiles.filter(t => t.type === 'city').map(t => t.group))].filter(g => this.tiles.filter(t => t.group === g).every(t => t.owner === i) && this.tiles.filter(t => t.group === g).length === 3);
                const side = [0, 1, 2, 3].some(s => this.tiles.slice(s * 8, s * 8 + 8).filter(t => this.property(t)).every(t => t.owner === i));
                const reason = active.length === 1 ? 'Last tycoon standing' : resorts.every(t => t.owner === i) ? 'Resort monopoly' : side ? 'Full-side monopoly' : monopolies.length >= 3 ? 'Triple monopoly' : '';
                if (reason) { this.finish(i, reason); return true; }
            }
            return false;
        }
        finish(i, reason) { this.winner = i; this.phase = 'finished'; this.message = `${this.players[i].name} wins · ${reason}!`; }
        end() {
            if (this.checkWin()) return;
            if (this.extra && !this.player.out && !this.player.island && !this.player.travel) {
                this.extra = false;
                this.phase = 'roll';
                return;
            }
            this.extra = false;
            this.doubles = 0;
            do {
                this.turn = (this.turn + 1) % this.players.length;
                if (this.turn === 0) this.round++;
            } while (this.players[this.turn].out);
            if (this.round > 50) {
                const winner = this.players.map((p, i) => i).filter(i => !this.players[i].out).sort((a, b) => this.net(b) - this.net(a))[0];
                this.finish(winner, 'Highest net worth');
            } else this.begin();
        }

        botChoice() {
            const p = this.player;
            if (this.phase === 'travel' || this.phase === 'expo') {
                const targets = this.targets();
                if (targets.length) return { target: targets.sort((a, b) => this.tiles[b].price - this.tiles[a].price)[0] };
            }
            const options = this.options().filter(o => !o.disabled);
            if (this.phase === 'island') return options.find(o => o.id === 'bail' && p.cash > 700) || options.find(o => o.id === 'wait');
            const t = this.tiles[p.pos];
            const buy = options.filter(o => o.id === 'buy' && (p.cash > 650 + t.price * (1 + o.level) || o.level === 0));
            if (buy.length) return buy.at(-1);
            return options.find(o => o.id === 'upgrade' && p.cash > 600) || options.find(o => o.id === 'takeover' && p.cash > this.value(t) * 2 + 700) || options.find(o => o.id === 'skip');
        }
    }

    root.Tycoon = Tycoon;
    if (typeof module !== 'undefined') module.exports = Tycoon;
})(typeof window !== 'undefined' ? window : globalThis);
