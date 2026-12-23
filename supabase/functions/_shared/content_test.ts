// Tests for the content planner rules. Run inside supabase/functions/_shared:
//   npx -y deno@2 test content_test.ts
import { assert, assertEquals } from 'jsr:@std/assert@1'
import { addDays } from './scheduler.ts'
import {
  allowed, cleanShots, type OpenDeliverable, type PlaceShot, placeShots, type PlanDay, shapeMonth, weekOf,
} from './content.ts'

const T = '2027-03-01' // a Monday
const easy = (date: string, extra: Partial<PlanDay> = {}): PlanDay => ({ date, load: 40, race: false, trip: false, ...extra })
const days = (n: number, f: (i: number) => Partial<PlanDay> = () => ({})) =>
  Array.from({ length: n }, (_, i) => easy(addDays(T, i), f(i)))
const shot = (id: string, extra: Partial<PlaceShot> = {}): PlaceShot => ({
  id, post_id: 'p1', context: 'any', shoot_from: null, shoot_by: addDays(T, 6), scheduled_for: null, fixed: false, ...extra,
})
const empty = { post: 0, total: 0, training: 0 }

Deno.test('allowed: context rules', () => {
  assertEquals(allowed(easy(T), 'travel', empty, true), false)
  assertEquals(allowed(easy(T, { trip: true }), 'travel', empty, true), true)
  assertEquals(allowed(easy(T, { trip: true }), 'home', empty, true), false)
  assertEquals(allowed(easy(T, { trip: true }), 'work', empty, true), false)
  assertEquals(allowed(easy(T), 'race', empty, true), false)
  assertEquals(allowed(easy(T), 'outdoors', empty, true), true)
})

Deno.test('allowed: hard day takes home, work, any, or one training shot', () => {
  const hard = easy(T, { load: 100 })
  assertEquals(allowed(hard, 'home', empty, true), true)
  assertEquals(allowed(hard, 'any', empty, true), true)
  assertEquals(allowed(hard, 'outdoors', empty, true), false)
  assertEquals(allowed(hard, 'training', empty, true), true)
  assertEquals(allowed(hard, 'training', { post: 1, total: 1, training: 1 }, true), false)
  assertEquals(allowed(easy(T, { load: 99 }), 'outdoors', empty, true), true)
})

Deno.test('allowed: race day takes one shot, never home or work', () => {
  const race = easy(T, { race: true, load: 200 })
  assertEquals(allowed(race, 'race', empty, true), true)
  assertEquals(allowed(race, 'any', empty, false), true)
  assertEquals(allowed(race, 'home', empty, true), false)
  assertEquals(allowed(race, 'race', { post: 0, total: 1, training: 0 }, true), false)
})

Deno.test('allowed: at most 3 post shots a day, everyday clips extra', () => {
  const full = { post: 3, total: 3, training: 0 }
  assertEquals(allowed(easy(T), 'any', full, true), false)
  assertEquals(allowed(easy(T), 'any', full, false), true)
})

Deno.test('placeShots: earliest allowed day, 3 per day, then the next day', () => {
  const placed = placeShots(['a', 'b', 'c', 'd'].map((id) => shot(id)), days(7), T)
  assertEquals([...placed.values()], [T, T, T, addDays(T, 1)])
})

Deno.test('placeShots: preferred day wins when allowed', () => {
  const placed = placeShots([shot('a', { preferred: addDays(T, 3) })], days(7), T)
  assertEquals(placed.get('a'), addDays(T, 3))
})

Deno.test('placeShots: preferred day ignored when it breaks a rule', () => {
  const ds = days(7, (i) => (i === 3 ? { race: true } : {}))
  const placed = placeShots([shot('a', { context: 'home', preferred: addDays(T, 3) })], ds, T)
  assertEquals(placed.get('a'), T)
})

Deno.test('placeShots: never before shoot_from or today, never after shoot_by', () => {
  const placed = placeShots([
    shot('late', { shoot_from: addDays(T, 4) }),
    shot('past', { shoot_from: addDays(T, -5) }),
    shot('tight', { shoot_by: addDays(T, -1) }),
  ], days(7), T)
  assertEquals(placed.get('late'), addDays(T, 4))
  assertEquals(placed.get('past'), T)
  assertEquals(placed.get('tight'), null)
})

Deno.test('placeShots: fixed shots hold their day and use up its room', () => {
  const placed = placeShots([
    shot('f1', { fixed: true, scheduled_for: T }),
    shot('f2', { fixed: true, scheduled_for: T }),
    shot('f3', { fixed: true, scheduled_for: T }),
    shot('new'),
  ], days(7), T)
  assertEquals(placed.get('f1'), T)
  assertEquals(placed.get('new'), addDays(T, 1))
})

Deno.test('placeShots: race day never gets more than 1 shot', () => {
  const ds = [easy(T, { race: true })]
  const placed = placeShots([
    shot('a', { context: 'race' }), shot('b', { context: 'race' }), shot('clip', { post_id: null }),
  ], ds, T)
  const onRace = [...placed.values()].filter((d) => d === T).length
  assertEquals(onRace, 1)
})

Deno.test('placeShots: hard day follows its rule', () => {
  const ds = [easy(T, { load: 150 }), easy(addDays(T, 1))]
  const placed = placeShots([
    shot('t1', { context: 'training' }), shot('t2', { context: 'training' }), shot('o', { context: 'outdoors' }),
    shot('h', { context: 'home' }),
  ], ds, T)
  assertEquals(placed.get('t1'), T)
  assertEquals(placed.get('t2'), addDays(T, 1))
  assertEquals(placed.get('o'), addDays(T, 1))
  assertEquals(placed.get('h'), T)
})

Deno.test('placeShots: travel only on trip days, home never on them', () => {
  const ds = days(4, (i) => (i >= 2 ? { trip: true } : {}))
  const placed = placeShots([shot('t', { context: 'travel' }), shot('h', { context: 'home', shoot_from: addDays(T, 2) })], ds, T)
  assertEquals(placed.get('t'), addDays(T, 2))
  assertEquals(placed.get('h'), null)
})

Deno.test('placeShots: a placed shot keeps its day when it is still allowed', () => {
  const first = placeShots([shot('a', { preferred: addDays(T, 4) }), shot('b', { preferred: addDays(T, 5) })], days(7), T)
  const again = placeShots([
    shot('a', { preferred: first.get('a') }), shot('b', { preferred: first.get('b') }),
  ], days(7), T)
  assertEquals([...again.entries()], [...first.entries()])
})

Deno.test('placeShots: tightest deadline places first', () => {
  const ds = [easy(T)]
  const placed = placeShots([
    ...['a', 'b', 'c'].map((id) => shot(id, { shoot_by: addDays(T, 5) })),
    shot('urgent', { shoot_by: T }),
  ], ds, T)
  assertEquals(placed.get('urgent'), T)
  assertEquals([...placed.values()].filter((d) => d === T).length, 3)
})

// ───────── month ─────────

const opts = { monthStart: '2027-04-01', monthEnd: '2027-05-01', today: '2027-03-24', sponsorIds: new Set(['s1']) }
const draft = (title: string, kind: 'reel' | 'carousel' | 'photo' | 'story', post_on: string, extra = {}) =>
  ({ title, kind, post_on, film_by: addDays(post_on, -3), ...extra })
const del = (id: string, due: string, type = 'post'): OpenDeliverable =>
  ({ id, sponsor_id: 's1', sponsor_name: 'Test Sponsor', type, due_date: due })

Deno.test('weekOf: Monday start', () => {
  assertEquals(weekOf('2027-04-04'), '2027-03-29') // Sunday
  assertEquals(weekOf('2027-04-05'), '2027-04-05') // Monday
})

Deno.test('shapeMonth: drops dates outside the month and fixes film_by', () => {
  const { posts, notes } = shapeMonth([
    draft('Out', 'reel', '2027-05-02'),
    { title: 'Bad film', kind: 'reel', post_on: '2027-04-10', film_by: '2027-04-12' },
  ], [], opts)
  assertEquals(posts.map((p) => p.title), ['Bad film'])
  assertEquals(posts[0].film_by, '2027-04-08')
  assert(notes.some((n) => n.includes('Out')))
})

Deno.test('shapeMonth: unknown sponsor is removed, deliverable sets sponsor and caps the date', () => {
  const { posts } = shapeMonth([
    draft('Made up sponsor', 'reel', '2027-04-06', { sponsor_id: 'nope' }),
    draft('Linked', 'carousel', '2027-04-20', { deliverable_id: 'd1' }),
  ], [del('d1', '2027-04-15')], opts)
  assertEquals(posts.find((p) => p.title === 'Made up sponsor')!.sponsor_id, null)
  const linked = posts.find((p) => p.title === 'Linked')!
  assertEquals(linked.sponsor_id, 's1')
  assertEquals(linked.post_on, '2027-04-15')
  assert(linked.film_by < linked.post_on)
})

Deno.test('shapeMonth: every open deliverable gets a post, each used once', () => {
  const { posts, notes } = shapeMonth([
    draft('A', 'reel', '2027-04-06', { deliverable_id: 'd1' }),
    draft('B', 'reel', '2027-04-13', { deliverable_id: 'd1' }),
  ], [del('d1', '2027-04-20'), del('d2', '2027-04-25', 'video')], opts)
  assertEquals(posts.filter((p) => p.deliverable_id === 'd1').length, 1)
  const placeholder = posts.find((p) => p.deliverable_id === 'd2')!
  assertEquals(placeholder.kind, 'reel')
  assertEquals(placeholder.post_on, '2027-04-25')
  assert(notes.some((n) => n.includes('placeholder')))
})

Deno.test('shapeMonth: no more than 2 feed posts a week, stories do not count', () => {
  const { posts } = shapeMonth([
    draft('W1', 'reel', '2027-04-05'),
    draft('W2', 'carousel', '2027-04-07'),
    draft('W3', 'reel', '2027-04-09'),
    draft('Story', 'story', '2027-04-09'),
  ], [], opts)
  assertEquals(posts.map((p) => p.title), ['W1', 'W2', 'Story'])
})

Deno.test('shapeMonth: sponsor posts stay even over the weekly cap, others give way', () => {
  const { posts, notes } = shapeMonth([
    draft('Mine', 'reel', '2027-04-05'),
    draft('S1', 'reel', '2027-04-06', { deliverable_id: 'd1' }),
    draft('S2', 'reel', '2027-04-07', { deliverable_id: 'd2' }),
  ], [del('d1', '2027-04-10'), del('d2', '2027-04-10')], opts)
  assertEquals(posts.map((p) => p.title), ['S1', 'S2'])
  assert(notes.some((n) => n.includes('Mine')))
})

Deno.test('shapeMonth: default volume caps unsponsored reels at 4 and carousels at 2', () => {
  const dates = ['2027-04-05', '2027-04-07', '2027-04-12', '2027-04-14', '2027-04-19', '2027-04-21', '2027-04-26']
  const { posts } = shapeMonth(dates.map((d, i) => draft(`R${i}`, 'reel', d)), [], opts)
  assertEquals(posts.length, 4)
})

Deno.test('shapeMonth: says so when more than half the feed is sponsored', () => {
  const { notes } = shapeMonth([draft('Mine', 'reel', '2027-04-19')],
    [del('d1', '2027-04-10'), del('d2', '2027-04-14')], opts)
  assert(notes.some((n) => n.includes('more than half')))
})

Deno.test('shapeMonth: no time to film means the post is dropped', () => {
  const { posts } = shapeMonth([draft('Too soon', 'reel', '2027-03-25')], [], { ...opts, monthStart: '2027-03-01', monthEnd: '2027-04-01' })
  assertEquals(posts.length, 0)
})

Deno.test('cleanShots: drops empty ideas, fixes context, caps the count', () => {
  const out = cleanShots([
    { description: 'Bottles lined up on the counter, from above', context: 'home' },
    { description: '' },
    { description: 'Shoes by the door', context: 'nowhere' as never, preferred_day: 'soon' },
    { description: 'Third' },
  ], 2)
  assertEquals(out.length, 2)
  assertEquals(out[1].context, 'any')
  assertEquals(out[1].preferred_day, null)
})
