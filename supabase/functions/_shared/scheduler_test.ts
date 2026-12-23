// Tests for the pure scheduler. Run inside supabase/functions/_shared:
//   npx -y deno@2 test scheduler_test.ts
import { assertEquals } from 'jsr:@std/assert@1'
import { addDays, buildSchedule, isWeekend, type Day, type SchedTask } from './scheduler.ts'

const START = '2027-03-01' // a Monday

/** n days of the same capacity starting at START */
function week(n = 7, capacity = 120): Day[] {
  return Array.from({ length: n }, (_, i) => ({ date: addDays(START, i), capacity }))
}

function task(id: string, est: number, due: string | null = null, extra: Partial<SchedTask> = {}): SchedTask {
  return { id, est_minutes: est, due_date: due, created_at: `2027-01-01T00:00:0${id.length}Z`, ...extra }
}

function byId(placements: ReturnType<typeof buildSchedule>) {
  return Object.fromEntries(placements.map((p) => [p.id, p]))
}

Deno.test('date helpers', () => {
  assertEquals(addDays('2027-02-28', 1), '2027-03-01')
  assertEquals(addDays('2027-03-01', -1), '2027-02-28')
  assertEquals(isWeekend('2027-03-06'), true)
  assertEquals(isWeekend(START), false)
})

Deno.test('earliest deadline goes first', () => {
  const days = week(2, 60)
  const p = byId(buildSchedule([task('late', 60, addDays(START, 5)), task('soon', 60, START)], days))
  assertEquals(p.soon.scheduled_for, START)
  assertEquals(p.late.scheduled_for, addDays(START, 1))
})

Deno.test('ties on deadline keep creation order, and undated tasks go last', () => {
  const days = week(3, 60)
  const first = { ...task('a', 60, START), created_at: '2027-01-01T00:00:00Z' }
  const second = { ...task('b', 60, START), created_at: '2027-01-02T00:00:00Z' }
  const p = byId(buildSchedule([task('none', 60), second, first], days))
  assertEquals(p.a.scheduled_for, START)
  assertEquals(p.b.scheduled_for, addDays(START, 1))
  assertEquals(p.none.scheduled_for, addDays(START, 2))
  assertEquals(p.none.at_risk, false)
})

Deno.test('a task bigger than any day takes a whole empty day', () => {
  const days = week(3, 60)
  const p = byId(buildSchedule([task('small', 30, START), task('big', 180, addDays(START, 2))], days))
  assertEquals(p.small.scheduled_for, START)
  // START is no longer empty, so the big task goes to the next empty day
  assertEquals(p.big.scheduled_for, addDays(START, 1))
})

Deno.test('a day with no capacity takes nothing, not even a big task', () => {
  const days: Day[] = [{ date: START, capacity: 0 }, { date: addDays(START, 1), capacity: 60 }]
  const p = byId(buildSchedule([task('big', 180)], days))
  assertEquals(p.big.scheduled_for, addDays(START, 1))
})

Deno.test('placed after its due date is at risk', () => {
  const days = week(3, 60)
  const p = byId(buildSchedule([task('a', 60, START), task('b', 60, START)], days))
  assertEquals(p.a.at_risk, false)
  assertEquals(p.b.scheduled_for, addDays(START, 1))
  assertEquals(p.b.at_risk, true)
})

Deno.test('no room at all: at risk only if it has a due date', () => {
  const days = week(1, 60)
  const p = byId(buildSchedule([task('fill', 60, START), task('dated', 60, START), task('undated', 60)], days))
  assertEquals(p.dated.scheduled_for, null)
  assertEquals(p.dated.at_risk, true)
  assertEquals(p.undated.scheduled_for, null)
  assertEquals(p.undated.at_risk, false)
})

Deno.test('not_before: never placed before its first allowed day', () => {
  const days = week(7, 120)
  const p = byId(buildSchedule([task('edit', 45, addDays(START, 5), { not_before: addDays(START, 3) })], days))
  assertEquals(p.edit.scheduled_for, addDays(START, 3))
  assertEquals(p.edit.at_risk, false)
})

Deno.test('not_before: an earlier deadline still goes first on the allowed day', () => {
  const days = week(7, 60)
  const p = byId(
    buildSchedule(
      [task('edit', 45, addDays(START, 4), { not_before: addDays(START, 2) }), task('other', 60, addDays(START, 6))],
      days,
    ),
  )
  assertEquals(p.edit.scheduled_for, addDays(START, 2))
  // The other task isn't blocked by the floor and takes the first day
  assertEquals(p.other.scheduled_for, START)
})

Deno.test('not_before past the window: unplaced but not at risk', () => {
  const days = week(14, 120)
  const p = byId(buildSchedule([task('edit', 45, addDays(START, 20), { not_before: addDays(START, 18) })], days))
  assertEquals(p.edit.scheduled_for, null)
  assertEquals(p.edit.at_risk, false)
})

Deno.test('not_before inside the window but no room: still at risk', () => {
  const days = week(3, 60)
  const p = byId(
    buildSchedule(
      [task('fill', 60, addDays(START, 2)), task('edit', 45, addDays(START, 2), { not_before: addDays(START, 2) })],
      days,
    ),
  )
  // fill has no floor, so it takes START and edit still gets its allowed day
  assertEquals(p.fill.scheduled_for, START)
  assertEquals(p.edit.scheduled_for, addDays(START, 2))

  const tight = byId(
    buildSchedule(
      [
        task('fill', 60, addDays(START, 2), { not_before: addDays(START, 2) }),
        task('edit', 45, addDays(START, 2), { not_before: addDays(START, 2) }),
      ],
      days,
    ),
  )
  assertEquals(tight.edit.scheduled_for, null)
  assertEquals(tight.edit.at_risk, true)
})

Deno.test('a null not_before behaves like no floor', () => {
  const days = week(2, 60)
  const p = byId(buildSchedule([task('a', 30, null, { not_before: null })], days))
  assertEquals(p.a.scheduled_for, START)
})
