/* Local, offline UNO rules.
   No network or access to opponents' hands in rendering. */

(function (root) {

    'use strict';

    const colors = ['red', 'yellow', 'green', 'blue'];


    // ==================================================
    // SHUFFLE CARDS
    // ==================================================

    const shuffle = a => {

        for (let i = a.length - 1; i > 0; i--) {

            let j = Math.floor(Math.random() * (i + 1));

            [a[i], a[j]] = [a[j], a[i]];
        }

        return a;
    };


    // ==================================================
    // CREATE UNO DECK
    // ==================================================

    function makeDeck() {

        let a = [];
        let id = 0;

        const add = (color, value) => a.push({
            id: ++id,
            color,
            value
        });

        // Create colored cards
        for (const c of colors) {

            add(c, '0');

            for (const v of [
                '1', '2', '3', '4', '5',
                '6', '7', '8', '9',
                'skip', 'reverse', '+2'
            ]) {

                add(c, v);
                add(c, v);
            }
        }

        // Create Wild and Wild Draw Four cards
        for (let i = 0; i < 4; i++) {

            add('wild', 'wild');
            add('wild', '+4');
        }

        return shuffle(a);
    }


    // ==================================================
    // LOCAL UNO GAME ENGINE
    // ==================================================

    class LocalUno {


        // ----------------------------------------------
        // Constructor
        // ----------------------------------------------

        constructor(notify, delay = 850) {

            this.notify = notify;
            this.delay = delay;

            this.id = 'local-human';

            this.r = null;
            this.timer = null;
        }


        // ----------------------------------------------
        // Stop current match
        // ----------------------------------------------

        stop() {

            clearTimeout(this.timer);

            this.r = null;
        }


        // ----------------------------------------------
        // Start a new match
        // ----------------------------------------------

        start(name, bots) {

            this.stop();

            this.r = {

                code: 'AI MATCH',

                hostId: this.id,

                phase: 'playing',

                players: [

                    // Human player
                    {
                        id: this.id,

                        name:
                            name.trim().slice(0, 16) ||
                            'Night Owl',

                        hand: [],

                        called: false
                    },

                    // AI opponents
                    ...Array.from(
                        {
                            length: Math.max(
                                1,
                                Math.min(3, Number(bots) || 1)
                            )
                        },

                        (_, i) => ({

                            id: 'bot' + i,

                            name: ['Luna', 'Pip', 'Milo'][i],

                            hand: [],

                            called: false
                        })
                    )
                ],

                turn: 0,

                dir: 1,

                deck: makeDeck(),

                pile: [],

                color: null,

                drawn: null,

                catchId: null,

                winner: null,

                message: 'Your move!'
            };

            let r = this.r;


            // Deal seven cards to each player
            for (const p of r.players) {

                this.draw(p, 7);
            }


            // Select a number card as the starting card
            let i = r.deck.findIndex(
                c => /^\d$/.test(c.value)
            );

            r.pile.push(
                r.deck.splice(i, 1)[0]
            );

            r.color = r.pile[0].color;

            this.send();
        }


        // ----------------------------------------------
        // Calculate the next player's turn
        // ----------------------------------------------

        next(i = this.r.turn, steps = 1) {

            let r = this.r;

            return (
                i +
                r.dir * steps +
                r.players.length * steps
            ) % r.players.length;
        }


        // ----------------------------------------------
        // Draw cards
        // ----------------------------------------------

        draw(p, n) {

            let r = this.r;
            let k = 0;

            while (n--) {

                // Recycle discard pile if the deck is empty
                if (!r.deck.length && r.pile.length > 1) {

                    let top = r.pile.pop();

                    r.deck = shuffle(r.pile);

                    r.pile = [top];
                }

                // Stop if no cards remain
                if (!r.deck.length) {

                    break;
                }

                p.hand.push(r.deck.pop());

                k++;
            }

            return k;
        }


        // ----------------------------------------------
        // Check whether a card can legally be played
        // ----------------------------------------------

        legal(p, c) {

            let r = this.r;

            return !!c && (

                c.value === '+4'

                    // Wild Draw Four restriction
                    ? !p.hand.some(
                        x => x.color === r.color
                    )

                    // Regular card matching rules
                    : c.color === 'wild' ||
                      c.color === r.color ||
                      c.value === r.pile.at(-1).value
            );
        }


        // ----------------------------------------------
        // Get all playable cards
        // ----------------------------------------------

        playable(p) {

            return p.hand.filter(c =>

                (
                    this.r.drawn === null ||
                    this.r.drawn === c.id
                ) &&

                this.legal(p, c)
            );
        }


        // ----------------------------------------------
        // Generate current game state
        // ----------------------------------------------

        state() {

            let r = this.r;

            let p = r.players[0];

            return {

                code: r.code,

                hostId: this.id,

                phase: r.phase,

                players: r.players.map(x => ({

                    id: x.id,

                    name: x.name,

                    count: x.hand.length,

                    called: x.called
                })),

                // Only expose the human player's hand
                hand: p.hand.map(c => ({ ...c })),

                top: r.pile.at(-1),

                color: r.color,

                turnId: r.players[r.turn].id,

                dir: r.dir,

                deckCount: r.deck.length,

                drawn: r.drawn,

                playable:
                    r.phase === 'playing' &&
                    r.turn === 0

                        ? this.playable(p).map(c => c.id)

                        : [],

                catchId: r.catchId,

                winner: r.winner,

                message: r.message
            };
        }


        // ----------------------------------------------
        // Send game state to the interface
        // ----------------------------------------------

        send() {

            if (!this.r) {
                return;
            }

            clearTimeout(this.timer);

            this.notify(this.state());

            // Schedule the AI opponent's turn
            if (
                this.r.phase === 'playing' &&
                this.r.turn !== 0
            ) {

                this.timer = setTimeout(
                    () => this.bot(),
                    this.delay
                );
            }
        }


        // ==================================================
        // PROCESS GAME ACTIONS
        // ==================================================

        act(event, d = {}, actor = this.id) {

            let r = this.r;

            if (!r) {

                return {
                    ok: false,
                    message: 'No match.'
                };
            }

            let p = r.players.find(
                x => x.id === actor
            );

            const fail = message => ({
                ok: false,
                message
            });


            // ------------------------------------------
            // Restart match
            // ------------------------------------------

            if (event === 'start') {

                this.start(
                    r.players[0].name,
                    r.players.length - 1
                );

                return { ok: true };
            }


            // ------------------------------------------
            // Leave match
            // ------------------------------------------

            if (event === 'leave') {

                this.stop();

                return { ok: true };
            }


            // ------------------------------------------
            // Validate match status
            // ------------------------------------------

            if (!p || r.phase !== 'playing') {

                return fail('Round is over.');
            }


            // ------------------------------------------
            // Call UNO
            // ------------------------------------------

            if (event === 'call') {

                if (p.hand.length !== 1) {

                    return fail('You need one card.');
                }

                p.called = true;

                if (r.catchId === p.id) {

                    r.catchId = null;
                }

                r.message = p.name + ' called UNO!';
            }


            // ------------------------------------------
            // Catch a player who forgot to call UNO
            // ------------------------------------------

            else if (event === 'catch') {

                let target = r.players.find(
                    x => x.id === r.catchId
                );

                if (
                    !target ||
                    target.id === actor ||
                    target.hand.length !== 1
                ) {

                    return fail('Nobody to catch.');
                }

                let n = this.draw(target, 2);

                target.called = false;

                r.catchId = null;

                r.message =
                    target.name +
                    ' forgot UNO and drew ' +
                    n +
                    '!';
            }


            // ------------------------------------------
            // Actions that require the player's turn
            // ------------------------------------------

            else {

                if (r.players[r.turn] !== p) {

                    return fail('Not your turn.');
                }


                // ======================================
                // PLAY A CARD
                // ======================================

                if (event === 'play') {

                    let c = p.hand.find(
                        x => x.id === d.id
                    );


                    // Validate selected card
                    if (!this.playable(p).includes(c)) {

                        return fail(
                            'That card cannot be played.'
                        );
                    }


                    // Validate selected Wild card color
                    if (
                        c.color === 'wild' &&
                        !colors.includes(d.color)
                    ) {

                        return fail('Choose a color.');
                    }


                    // Reset temporary turn information
                    r.catchId = null;

                    r.drawn = null;


                    // Remove card from player's hand
                    p.hand.splice(
                        p.hand.indexOf(c),
                        1
                    );


                    // Add card to discard pile
                    r.pile.push(c);


                    // Update active color
                    r.color = c.color === 'wild'
                        ? d.color
                        : c.color;


                    // Update game message
                    r.message =
                        p.name +
                        ' played ' +
                        c.value +
                        '.';


                    // Check UNO status
                    p.called =
                        p.hand.length === 1 &&
                        d.callUno === true;


                    // Mark player if UNO was not called
                    if (
                        p.hand.length === 1 &&
                        !p.called
                    ) {

                        r.catchId = p.id;
                    }


                    let steps = 1;


                    // ----------------------------------
                    // Reverse card
                    // ----------------------------------

                    if (c.value === 'reverse') {

                        r.dir *= -1;

                        if (r.players.length === 2) {

                            steps = 2;
                        }
                    }


                    // ----------------------------------
                    // Skip card
                    // ----------------------------------

                    if (c.value === 'skip') {

                        steps = 2;
                    }


                    // ----------------------------------
                    // Draw Two and Wild Draw Four
                    // ----------------------------------

                    if (['+2', '+4'].includes(c.value)) {

                        let victim =
                            r.players[this.next()];

                        let n = this.draw(
                            victim,
                            c.value === '+2' ? 2 : 4
                        );

                        victim.called = false;

                        r.message +=
                            ' ' +
                            victim.name +
                            ' drew ' +
                            n +
                            '.';

                        steps = 2;
                    }


                    // ----------------------------------
                    // Check for winner
                    // ----------------------------------

                    if (!p.hand.length) {

                        r.phase = 'finished';

                        r.winner = p.name;

                        r.catchId = null;

                        r.message =
                            p.name + ' wins!';

                    } else {

                        r.turn = this.next(
                            r.turn,
                            steps
                        );
                    }
                }


                // ======================================
                // DRAW A CARD
                // ======================================

                else if (event === 'draw') {

                    if (r.drawn !== null) {

                        return fail('Play or pass.');
                    }

                    r.catchId = null;

                    p.called = false;

                    let n = this.draw(p, 1);

                    r.message =
                        p.name +
                        ' drew ' +
                        n +
                        ' card(s).';


                    // Check whether drawn card is playable
                    if (
                        n &&
                        this.legal(p, p.hand.at(-1))
                    ) {

                        r.drawn = p.hand.at(-1).id;

                    } else {

                        r.turn = this.next();
                    }
                }


                // ======================================
                // PASS TURN
                // ======================================

                else if (event === 'pass') {

                    if (r.drawn === null) {

                        return fail('Draw first.');
                    }

                    r.drawn = null;

                    r.catchId = null;

                    r.turn = this.next();

                    r.message =
                        p.name + ' passed.';
                }


                // --------------------------------------
                // Unknown action
                // --------------------------------------

                else {

                    return fail('Unknown action.');
                }
            }


            // Update the game interface
            this.send();

            return { ok: true };
        }


        // ==================================================
        // ARTIFICIAL INTELLIGENCE
        // ==================================================

        bot() {

            let r = this.r;


            // Validate AI turn
            if (
                !r ||
                r.phase !== 'playing' ||
                r.turn === 0
            ) {

                return;
            }

            let p = r.players[r.turn];


            // ------------------------------------------
            // Catch players who forgot UNO
            // ------------------------------------------

            if (
                r.catchId &&
                r.catchId !== p.id &&
                Math.random() < 0.65
            ) {

                this.act(
                    'catch',
                    {},
                    p.id
                );
            }


            // ------------------------------------------
            // Find playable cards
            // ------------------------------------------

            let options = this.playable(p);


            // Draw or pass if no legal cards exist
            if (!options.length) {

                this.act(
                    r.drawn === null ? 'draw' : 'pass',
                    {},
                    p.id
                );

                return;
            }


            // ------------------------------------------
            // Count cards of each color
            // ------------------------------------------

            const count = c => p.hand.filter(
                x => x.color === c
            ).length;


            // ------------------------------------------
            // Evaluate card priority
            // ------------------------------------------

            let score = c => (

                c.color === 'wild'
                    ? -4
                    : count(c.color)

            ) + (

                ['skip', 'reverse', '+2', '+4']
                    .includes(c.value)
                        ? 2
                        : 0
            );


            // Sort cards from best to worst
            options.sort(
                (a, b) => score(b) - score(a)
            );


            // Select highest-priority card
            let c = options[0];


            // ------------------------------------------
            // Choose the most useful Wild card color
            // ------------------------------------------

            let color = [...colors].sort(

                (a, b) => count(b) - count(a)

            )[0];


            // ------------------------------------------
            // Execute AI move
            // ------------------------------------------

            this.act(

                'play',

                {
                    id: c.id,
                    color,
                    callUno: Math.random() < 0.9
                },

                p.id
            );
        }
    }


    // ==================================================
    // EXPORT LOCAL UNO ENGINE
    // ==================================================

    root.LocalUno = LocalUno;

    if (typeof module !== 'undefined') {

        module.exports = LocalUno;
    }

})(typeof window !== 'undefined' ? window : globalThis);