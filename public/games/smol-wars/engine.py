import heapq
import json
WIDTH, HEIGHT = 1050, 680
COLS, ROWS, TILE = 12, 9, 60
OFFSET_X, OFFSET_Y = 30, 100
BACKGROUND = (12, 14, 24)
GRASS_1, GRASS_2 = (48, 71, 70), (41, 63, 62)
WATER, ROAD, FOREST = (25, 44, 79), (66, 69, 86), (22, 49, 52)
BLUE, RED = (70, 210, 235), (244, 86, 122)
WHITE, BLACK = (241, 245, 249), (12, 14, 24)
DIRECTIONS = [(1, 0), (-1, 0), (0, 1), (0, -1)]
END_TURN = (800, 565, 200, 50)
RECRUIT_BUTTONS = {
    'infantry': (790, 478, 110, 34),
    'tank': (905, 478, 105, 34),
    'sniper': (790, 518, 110, 34),
    'artillery': (905, 518, 105, 34),
}
HQ = {'blue': (1, 1), 'red': (10, 7)}
# HP, base damage, movement, minimum range, maximum range, price
STATS = {
    'infantry': (100, 25, 3, 1, 1, 200),
    'tank': (150, 45, 4, 1, 2, 400),
    'sniper': (70, 45, 2, 2, 3, 300),
    'artillery': (90, 55, 2, 2, 4, 500),
}
COST = {kind: stats[-1] for kind, stats in STATS.items()}
ARMY_LIMIT = 10
terrain = [
    'GGFFGWGGFFGG',
    'GGGGGWGGGGGG',
    'RRRRRBRRRRRR',
    'GFGGGWGGGGFG',
    'GFFGGWGGFGGG',
    'GGGGGWGGFFGG',
    'RRRRRBRRRRRR',
    'GGFGGWGGGGGG',
    'GGGGGWGFFGGG'
]


# Each scenario keeps the same board size and starting armies.
MAPS = {
    'River Crossing': (tuple(terrain), ((3, 1), (4, 4), (7, 4), (8, 7))),
    'Twin Bridges': ((
        'GGFFGGWFFGGG',
        'RRRRRRBRRRRR',
        'GGFGGGWGGFGG',
        'GFGGFGWGGGGG',
        'GGGGGGWGGFGG',
        'GGFFGGWGGGGG',
        'GGGGGGWGGFGG',
        'RRRRRRBRRRRR',
        'GGFFGGWGGFGG',
    ), ((3, 2), (5, 5), (8, 3), (8, 7))),
    'Forest Front': ((
        'GFFGGGGGFFGG',
        'GGGGFFGGGGGG',
        'RRRRRRRRRRRR',
        'GGFGGFFGGFGG',
        'GFFGGGGGGFGG',
        'GGGGFFGGGGGG',
        'RRRRRRRRRRRR',
        'GGGGGFFGGGGG',
        'GFFGGGGGFFGG',
    ), ((3, 1), (4, 4), (7, 4), (8, 7))),
}
DIFFICULTIES = ('Easy', 'Normal', 'Hard')
map_name = 'River Crossing'
difficulty = 'Normal'

sound_events = []
def play_sound(name):
    sound_events.append(name)

def make_unit(x, y, team, kind):
    hp, damage, movement, min_range, attack_range, _ = STATS[kind]
    return dict(x=x, y=y, team=team, type=kind, hp=hp, max_hp=hp,
                damage=damage, movement=movement, min_range=min_range, range=attack_range,
                moved=False, attacked=False, xp=0)


def reset_game():
    global units, selected, reachable_tiles, turn, side, winner, ai_queue, next_ai_time, message, funds, outposts, effects, frame_time
    units = [make_unit(1, 2, 'blue', 'infantry'),
             make_unit(2, 3, 'blue', 'infantry'),
             make_unit(1, 5, 'blue', 'tank'),
             make_unit(10, 6, 'red', 'infantry'),
             make_unit(9, 4, 'red', 'infantry'),
             make_unit(10, 3, 'red', 'tank')]
    selected = None
    reachable_tiles = {}
    turn, side, winner = 1, 'blue', None
    ai_queue, next_ai_time = [], 0
    funds = {'blue': 500, 'red': 500}
    outposts = dict.fromkeys(MAPS[map_name][1])
    message = 'Capture outposts with infantry to earn income.'
    effects = []
    frame_time = 0


def position(unit):
    return unit['x'], unit['y']


def get_unit_at(x, y):
    return next((u for u in units if position(u) == (x, y)), None)


def distance(a, b):
    return abs(a[0] - b[0]) + abs(a[1] - b[1])


def neighbors(pos):
    for dx, dy in DIRECTIONS:
        x, y = pos[0] + dx, pos[1] + dy
        if 0 <= x < COLS and 0 <= y < ROWS and terrain[y][x] != 'W':
            yield (x, y)


def tile_cost(pos):
    return 2 if terrain[pos[1]][pos[0]] == 'F' else 1


def calculate_movement(unit):
    # Dijkstra: minimum movement cost, with water and occupied tiles blocked.
    if unit['moved']:
        return {}
    start = position(unit)
    costs = {start: 0}
    queue = [(0, start)]
    while queue:
        cost, pos = heapq.heappop(queue)
        if cost != costs[pos]:
            continue
        for nxt in neighbors(pos):
            if get_unit_at(*nxt) is not None:
                continue
            new_cost = cost + tile_cost(nxt)
            if new_cost <= unit['movement'] and new_cost < costs.get(nxt, float('inf')):
                costs[nxt] = new_cost
                heapq.heappush(queue, (new_cost, nxt))
    costs.pop(start)
    return costs


def can_attack(attacker, target):
    return (attacker['team'] != target['team'] and not attacker['attacked']
            and in_attack_range(attacker, position(attacker), position(target)))


def in_attack_range(unit, origin, target):
    return unit['min_range'] <= distance(origin, target) <= unit['range']


def unit_rank(unit):
    xp = unit['xp']
    return 2 if xp >= 7 else 1 if xp >= 3 else 0


def rank_name(unit):
    return ('Recruit', 'Veteran', 'Elite')[unit_rank(unit)]


def gain_xp(unit, amount):
    if unit not in units:
        return ''
    old_rank = unit_rank(unit)
    unit['xp'] += amount
    if unit_rank(unit) > old_rank:
        return f" {unit['type'].title()} promoted to {rank_name(unit)}!"
    return ''


def attack_damage(attacker, target, target_pos=None):
    # Snipers counter infantry; artillery counters armor.
    damage = attacker['damage'] + 5 * unit_rank(attacker)
    if attacker['type'] == 'sniper' and target['type'] == 'infantry':
        damage += 20
    elif attacker['type'] == 'sniper' and target['type'] == 'tank':
        damage -= 25
    elif attacker['type'] == 'artillery' and target['type'] == 'tank':
        damage += 15
    # Cover is determined by the defender's tile, not the attacker's.
    pos = position(target) if target_pos is None else target_pos
    if terrain[pos[1]][pos[0]] == 'F':
        damage = damage * 75 // 100
    elif pos in HQ.values() or pos in outposts:
        damage = damage * 80 // 100
    return max(1, damage)


def combat_preview(attacker, target, origin=None):
    """Return (attack damage, potential counter damage) without changing state."""
    origin = position(attacker) if origin is None else origin
    damage = attack_damage(attacker, target)
    counter = 0
    if target['hp'] > damage and in_attack_range(target, position(target), origin):
        counter = max(1, attack_damage(target, attacker, origin) // 2)
    return damage, counter


def repair_team(team):
    """Friendly buildings restore up to 20 HP at the start of each turn."""
    repaired = 0
    for unit in units:
        if unit['team'] != team:
            continue
        pos = position(unit)
        if pos == HQ[team] or outposts.get(pos) == team:
            amount = min(20, unit['max_hp'] - unit['hp'])
            unit['hp'] += amount
            repaired += amount
    return repaired


def check_winner():
    global winner, message, selected, reachable_tiles
    teams = {u['team'] for u in units}
    if len(teams) == 1:
        winner = next(iter(teams))
        play_sound('victory' if winner == 'blue' else 'defeat')
        selected = None
        reachable_tiles = {}
        message = 'All enemy units eliminated.' if winner == 'blue' else 'Your army has been defeated.'


def income(team):
    base = 150 + 100 * sum(owner == team for owner in outposts.values())
    if team == 'red':
        return base * {'Easy': 70, 'Normal': 100, 'Hard': 140}[difficulty] // 100
    return base


def capture(unit):
    global winner, selected, reachable_tiles, message
    if unit['type'] != 'infantry':
        return
    team, pos = unit['team'], position(unit)
    other = 'red' if team == 'blue' else 'blue'
    if pos == HQ[other]:
        winner = team
        play_sound('victory' if winner == 'blue' else 'defeat')
        selected, reachable_tiles = None, {}
        message = f'{team.title()} captured the enemy headquarters!'
    elif pos in outposts and outposts[pos] != team:
        outposts[pos] = team
        play_sound('capture')
        message = f'{team.title()} captured an outpost! +100 income per turn.'
        message += gain_xp(unit, 2)


def spawn_location(team):
    # Recruit at HQ or on an adjacent free land tile.
    return next((p for p in [HQ[team]] + list(neighbors(HQ[team]))
                 if get_unit_at(*p) is None), None)


def can_recruit(team, kind):
    return (not winner and funds[team] >= COST[kind]
            and sum(u['team'] == team for u in units) < ARMY_LIMIT
            and spawn_location(team) is not None)


def recruit(team, kind):
    global message
    if not can_recruit(team, kind):
        return False
    p = spawn_location(team)
    unit = make_unit(*p, team, kind)
    unit['moved'] = unit['attacked'] = True
    units.append(unit)
    funds[team] -= COST[kind]
    play_sound('recruit')
    message = f'{team.title()} recruited {kind}. Ready next turn.'
    return True


def attack_unit(attacker, target):
    global message, selected, reachable_tiles
    if winner or attacker not in units or target not in units or not can_attack(attacker, target):
        return False
    damage, counter = combat_preview(attacker, target)
    play_sound('blast' if attacker['type'] in ('tank', 'artillery') or damage >= target['hp'] else 'shot')
    effects.append((frame_time, position(attacker), position(target), damage, damage >= target['hp']))
    target['hp'] -= damage
    attacker['attacked'] = attacker['moved'] = True
    message = f"{attacker['team'].title()} {attacker['type']} hit for {damage}."
    killed = target['hp'] <= 0
    if killed:
        units.remove(target)
        message += ' Target destroyed!'
    elif counter:
        effects.append((frame_time + 160, position(target), position(attacker), counter, counter >= attacker['hp']))
        attacker['hp'] -= counter
        message += f' Counter: {counter} damage.'
        if attacker['hp'] <= 0:
            units.remove(attacker)
            message += ' Attacker destroyed!'
            if selected is attacker:
                selected, reachable_tiles = None, {}
    # Award experience only after the exchange, so previews stay accurate.
    if attacker in units:
        message += gain_xp(attacker, 1 + 2 * killed)
    if counter and target in units:
        message += gain_xp(target, 1 + 2 * (attacker not in units))
    check_winner()
    return True


def reset_actions(team):
    for u in units:
        if u['team'] == team:
            u['moved'] = False
            u['attacked'] = False


def start_enemy_turn(now):
    global side, selected, reachable_tiles, ai_queue, next_ai_time, message
    if side != 'blue' or winner:
        return
    side = 'red'
    play_sound('turn')
    selected, reachable_tiles = None, {}
    reset_actions('red')
    funds['red'] += income('red')
    repair_team('red')
    ai_queue = [u for u in units if u['team'] == 'red']
    # One AI purchase per turn; new units cannot act until the next turn.
    red_infantry = sum(u['team'] == 'red' and u['type'] == 'infantry' for u in units)
    counts = {k: sum(u['team'] == 'red' and u['type'] == k for u in units) for k in STATS}
    order = ['infantry', 'tank', 'sniper', 'artillery'] if red_infantry < 2 else sorted(
        ['tank', 'sniper', 'artillery'], key=lambda k: (counts[k], COST[k])) + ['infantry']
    for kind in order:
        if recruit('red', kind):
            break
    next_ai_time = now + 400
    message = 'Enemy is planning its moves...'


def distance_to_attack_tiles(unit, enemies):
    # Reverse Dijkstra, starting from all legal positions in attack range.
    # This lets the AI find a bridge instead of walking into the river.
    blocked = {position(u) for u in units if u is not unit}
    goals = []
    for y in range(ROWS):
        for x in range(COLS):
            p = (x, y)
            if terrain[y][x] != 'W' and p not in blocked and any(
                    in_attack_range(unit, p, position(e)) for e in enemies):
                goals.append(p)
    costs = {p: 0 for p in goals}
    queue = [(0, p) for p in goals]
    heapq.heapify(queue)
    while queue:
        cost, pos = heapq.heappop(queue)
        if cost != costs[pos]:
            continue
        for prev in neighbors(pos):
            if prev in blocked:
                continue
            new_cost = cost + tile_cost(pos)
            if new_cost < costs.get(prev, float('inf')):
                costs[prev] = new_cost
                heapq.heappush(queue, (new_cost, prev))
    return costs


def choose_target(unit, enemies):
    targets = [e for e in enemies if can_attack(unit, e)]
    if not targets:
        return None
    # Prefer nonlethal retaliation, then kills and favorable exchanges.
    def rank(e):
        hit, reply = combat_preview(unit, e)
        return (reply >= unit['hp'], hit < e['hp'], -(min(hit, e['hp']) - reply), e['hp'])
    return min(targets, key=rank)


def distance_to_goals(unit, goals):
    blocked = {position(u) for u in units if u is not unit}
    costs = {p: 0 for p in goals if p not in blocked}
    queue = [(0, p) for p in costs]
    heapq.heapify(queue)
    while queue:
        cost, pos = heapq.heappop(queue)
        if costs[pos] != cost:
            continue
        for prev in neighbors(pos):
            if prev in blocked:
                continue
            new_cost = cost + tile_cost(pos)
            if new_cost < costs.get(prev, float('inf')):
                costs[prev] = new_cost
                heapq.heappush(queue, (new_cost, prev))
    return costs


def enemy_action(unit):
    global message
    enemies = [u for u in units if u['team'] == 'blue']
    if not enemies:
        return
    moves = calculate_movement(unit)
    if unit['type'] == 'infantry':
        # Capture HQ first, then any available outpost this turn.
        goals = [HQ['blue']] + [p for p, owner in outposts.items() if owner != 'red']
        immediate = [p for p in goals if p in moves]
        if immediate:
            best = min(immediate, key=lambda p: (p != HQ['blue'], moves[p], p))
            unit['x'], unit['y'] = best
            unit['moved'] = True
            play_sound('move')
            capture(unit)
            if not winner:
                target = choose_target(unit, enemies)
                if target is not None:
                    attack_unit(unit, target)
            return
    target = choose_target(unit, enemies)
    if target is not None:
        attack_unit(unit, target)
        return
    route_cost = distance_to_attack_tiles(unit, enemies)
    current = position(unit)
    if unit['type'] == 'infantry':
        objectives = [p for p, owner in outposts.items() if owner != 'red'] + [HQ['blue']]
        capture_cost = distance_to_goals(unit, objectives)
        if capture_cost.get(current, float('inf')) <= route_cost.get(current, float('inf')) + 2 and current in capture_cost:
            route_cost = capture_cost
    if moves:
        # Prefer reachable tiles which allow an immediate attack; otherwise
        # minimize remaining path cost to an attack position.
        def rank(p):
            in_range = [e for e in enemies if in_attack_range(unit, p, position(e))]
            if in_range:
                return (0, min((combat_preview(unit, e, p)[1] >= unit['hp'],
                                -(min(combat_preview(unit, e, p)[0], e['hp']) - combat_preview(unit, e, p)[1]))
                               for e in in_range), moves.get(p, 0), p)
            return (1, route_cost.get(p, float('inf')), moves.get(p, 0), p)
        best = min([current] + list(moves), key=rank)
        if best != current:
            unit['x'], unit['y'] = best
            unit['moved'] = True
            play_sound('move')
            message = f"Enemy {unit['type']} advanced."
            capture(unit)
            if winner:
                return
        else:
            message = f"Enemy {unit['type']} held position."
    target = choose_target(unit, enemies)
    if target is not None:
        attack_unit(unit, target)


def update_enemy(now):
    global side, turn, next_ai_time, message
    if side != 'red' or winner or now < next_ai_time:
        return
    if ai_queue:
        unit = ai_queue.pop(0)
        if unit in units:
            enemy_action(unit)
        next_ai_time = now + 600
    else:
        side = 'blue'
        play_sound('turn')
        turn += 1
        reset_actions('blue')
        funds['blue'] += income('blue')
        repaired = repair_team('blue')
        message = f'Your turn. +${income("blue")} income. {repaired} HP repaired.'



# Browser adapter: original battle functions above remain unchanged.
def start(map_choice, level):
    global map_name, difficulty, terrain
    if map_choice not in MAPS or level not in DIFFICULTIES:
        raise ValueError('Invalid battle options')
    map_name, difficulty = map_choice, level
    terrain = list(MAPS[map_name][0])
    sound_events.clear()
    reset_game()
    return snapshot()


def click(x, y, now):
    global selected, reachable_tiles, message, frame_time
    frame_time = now
    if side != 'blue' or winner or not (0 <= x < COLS and 0 <= y < ROWS):
        return snapshot()
    clicked = get_unit_at(x, y)
    if clicked and clicked['team'] == 'blue':
        selected = clicked
        play_sound('click')
        reachable_tiles = calculate_movement(selected)
    elif selected and clicked and clicked['team'] == 'red':
        if attack_unit(selected, clicked):
            reachable_tiles = {}
        else:
            message = 'Enemy out of range, or attack already used.'
    elif selected and (x, y) in reachable_tiles:
        selected['x'], selected['y'] = x, y
        selected['moved'] = True
        play_sound('move')
        reachable_tiles = {}
        message = 'Unit moved. Attack an enemy if in range.'
        capture(selected)
    else:
        selected, reachable_tiles = None, {}
    return snapshot()


def buy(kind):
    global selected, reachable_tiles, message
    if side == 'blue' and not winner and kind in STATS:
        if recruit('blue', kind):
            selected, reachable_tiles = None, {}
        else:
            message = 'Cannot recruit: check funds, army limit or free HQ tiles.'
    return snapshot()


def end_turn(now):
    start_enemy_turn(now)
    return snapshot()


def tick(now):
    global frame_time
    frame_time = now
    update_enemy(now)
    return snapshot()


def snapshot():
    result = dict(terrain=terrain, units=[dict(u,rank=unit_rank(u)) for u in units],
        selected=position(selected) if selected else None, moves=list(reachable_tiles),
        targets=[dict(x=u['x'],y=u['y'],hit=combat_preview(selected,u)[0],counter=combat_preview(selected,u)[1]) for u in units if selected and can_attack(selected,u)],
        turn=turn, side=side, winner=winner, funds=funds, income=income('blue'),
        outposts=[dict(x=x,y=y,owner=owner) for (x,y),owner in outposts.items()],
        hq=HQ, message=message, map=map_name, difficulty=difficulty,
        recruit={k:side=='blue' and can_recruit('blue',k) for k in STATS},
        sounds=sound_events[:], effects=effects[:])
    sound_events.clear()
    effects.clear()
    return json.dumps(result)


def config():
    return json.dumps(dict(maps={k:v[0] for k,v in MAPS.items()},stats=STATS,difficulties=DIFFICULTIES))
