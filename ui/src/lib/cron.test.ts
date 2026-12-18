import { describe, it, expect } from 'vitest'
import { CRON_PRESETS, CronError, formatInZone, isValidTimeZone, nextRuns, parseCron } from './cron'

const iso = (ds: Date[]) => ds.map((d) => d.toISOString())

describe('parseCron', () => {
  it('reads ranges, steps, lists and names', () => {
    const s = parseCron('*/20 9-17/4 1,15 JAN-mar mon-FRI')
    if (s.kind !== 'cron') throw new Error('not cron')
    expect(s.minute.values).toEqual([0, 20, 40])
    expect(s.hour.values).toEqual([9, 13, 17])
    expect(s.dom).toEqual({ values: [1, 15], star: false })
    expect(s.month.values).toEqual([1, 2, 3])
    expect(s.dow.values).toEqual([1, 2, 3, 4, 5])
  })

  it('treats N/step as N-max/step and */step as no star', () => {
    const s = parseCron('5/30 * */2 * *')
    if (s.kind !== 'cron') throw new Error('not cron')
    expect(s.minute.values).toEqual([5, 35])
    expect(s.dom.star).toBe(false)
  })

  it.each([
    ['', /empty/],
    ['* * * *', /expected 5 fields/],
    ['60 * * * *', /minute: 60 is above/],
    ['* * * * 7', /day of week: 7 is above/],
    ['* * 0 * *', /day of month: 0 is below/],
    ['5-1 * * * *', /5 is after 1/],
    ['*/0 * * * *', /step must be at least 1/],
    ['x * * * *', /"x" is not a number/],
    ['TZ=UTC 0 7 * * *', /TZ= prefix/],
    ['@fortnightly', /unknown descriptor/],
    ['@every soon', /not a duration/],
  ])('rejects %j', (expr, msg) => {
    expect(() => parseCron(expr)).toThrow(CronError)
    expect(() => parseCron(expr)).toThrow(msg)
  })
})

describe('nextRuns', () => {
  const from = new Date('2026-11-25T18:30:00Z') // a Wednesday

  it('lists the next three runs in UTC', () => {
    expect(iso(nextRuns('0 7 * * 1-5', 'UTC', from))).toEqual([
      '2026-11-26T07:00:00.000Z', '2026-11-27T07:00:00.000Z', '2026-11-30T07:00:00.000Z',
    ])
  })

  it('evaluates the cron in the chosen time zone', () => {
    // 07:00 in Berlin is 06:00 UTC in winter; in New York 12:00 UTC.
    expect(iso(nextRuns('0 7 * * *', 'Europe/Berlin', from, 2))).toEqual(['2026-11-26T06:00:00.000Z', '2026-11-27T06:00:00.000Z'])
    expect(iso(nextRuns('0 7 * * *', 'America/New_York', from, 1))).toEqual(['2026-11-26T12:00:00.000Z'])
  })

  it('excludes the start time itself', () => {
    expect(iso(nextRuns('30 18 * * *', 'UTC', from, 1))).toEqual(['2026-11-26T18:30:00.000Z'])
  })

  it('matches day of month OR day of week when neither is *', () => {
    // The 1st of the month, or any Friday.
    expect(iso(nextRuns('0 0 1 * 5', 'UTC', from))).toEqual([
      '2026-11-27T00:00:00.000Z', '2026-12-01T00:00:00.000Z', '2026-12-04T00:00:00.000Z',
    ])
  })

  it('skips a wall time a DST change leaves out and repeats one it doubles', () => {
    // Berlin: 2027-03-28 02:00 -> 03:00, 2027-10-31 03:00 -> 02:00.
    expect(iso(nextRuns('30 2 28 3 *', 'Europe/Berlin', new Date('2027-03-01T00:00:00Z'), 1))).toEqual(['2028-03-28T00:30:00.000Z'])
    expect(iso(nextRuns('30 2 31 10 *', 'Europe/Berlin', new Date('2027-10-01T00:00:00Z'), 2))).toEqual([
      '2027-10-31T00:30:00.000Z', '2027-10-31T01:30:00.000Z',
    ])
  })

  it('reads descriptors and @every', () => {
    expect(iso(nextRuns('@daily', 'UTC', from, 1))).toEqual(['2026-11-26T00:00:00.000Z'])
    expect(iso(nextRuns('@every 1h30m', 'UTC', from, 2))).toEqual(['2026-11-25T20:00:00.000Z', '2026-11-25T21:30:00.000Z'])
  })

  it('finds a leap day years ahead and nothing for an impossible date', () => {
    expect(iso(nextRuns('0 12 29 2 *', 'UTC', from, 1))).toEqual(['2028-02-29T12:00:00.000Z'])
    expect(nextRuns('0 0 31 2 *', 'UTC', from)).toEqual([])
  })

  it('rejects an unknown or Local time zone', () => {
    expect(() => nextRuns('0 7 * * *', 'Mars/Olympus', from)).toThrow(/not an IANA time zone/)
    expect(isValidTimeZone('Local')).toBe(false)
    expect(isValidTimeZone('Europe/Berlin')).toBe(true)
  })
})

const cronOf = (expr: string) => {
  const s = parseCron(expr)
  if (s.kind !== 'cron') throw new Error('not cron')
  return s
}
const everyMs = (expr: string) => {
  const s = parseCron(expr)
  if (s.kind !== 'every') throw new Error('not every')
  return s.intervalMs
}

describe('CronError', () => {
  it('is named CronError and carries its message', () => {
    const e = new CronError('boom')
    expect(e).toBeInstanceOf(Error)
    expect(e.name).toBe('CronError')
    expect(e.message).toBe('boom')
  })
})

describe('parseCron fields', () => {
  it('accepts 23 as the last hour and 12 as the last month, and names the field in errors', () => {
    expect(cronOf('0 23 * 12 *').hour.values).toEqual([23])
    expect(cronOf('0 23 * 12 *').month.values).toEqual([12])
    expect(() => parseCron('0 24 * * *')).toThrow('hour: 24 is above the maximum 23')
    expect(() => parseCron('0 0 * 13 *')).toThrow('month: 13 is above the maximum 12')
    expect(() => parseCron('0 0 * 0 *')).toThrow('month: 0 is below the minimum 1')
    expect(() => parseCron('0 x * * *')).toThrow('hour: "x" is not a number')
    expect(() => parseCron('0 0 * x *')).toThrow('month: "x" is not a number')
    expect(() => parseCron('0 0 x * *')).toThrow('day of month: "x" is not a number')
  })

  it.each([
    ['@yearly', '0 0 1 1 *'],
    ['@annually', '0 0 1 1 *'],
    ['@monthly', '0 0 1 * *'],
    ['@weekly', '0 0 * * 0'],
    ['@daily', '0 0 * * *'],
    ['@midnight', '0 0 * * *'],
    ['@hourly', '0 * * * *'],
  ])('reads %s as %s', (descriptor, expr) => {
    expect(parseCron(descriptor)).toEqual(parseCron(expr))
  })

  it('gives each descriptor its own fields', () => {
    const yearly = cronOf('@yearly')
    expect([yearly.minute.values, yearly.hour.values, yearly.dom.values, yearly.month.values]).toEqual([[0], [0], [1], [1]])
    expect(yearly.dow.star).toBe(true)
    expect(cronOf('@monthly').dom.values).toEqual([1])
    expect(cronOf('@monthly').month.star).toBe(true)
    expect(cronOf('@weekly').dow.values).toEqual([0])
    expect(cronOf('@weekly').dom.star).toBe(true)
    expect(cronOf('@daily').hour.values).toEqual([0])
    expect(cronOf('@midnight').hour.values).toEqual([0])
    expect(cronOf('@hourly').minute.values).toEqual([0])
    expect(cronOf('@hourly').hour.star).toBe(true)
  })

  it('reads * and ? as every value with star set', () => {
    for (const sym of ['*', '?']) {
      const s = cronOf(`${sym} ${sym} ${sym} ${sym} ${sym}`)
      expect(s.minute).toEqual({ values: Array.from({ length: 60 }, (_, i) => i), star: true })
      expect(s.hour.values).toHaveLength(24)
      expect(s.dom.values).toHaveLength(31)
      expect(s.month.values).toHaveLength(12)
      expect(s.dow.values).toEqual([0, 1, 2, 3, 4, 5, 6])
      expect([s.hour.star, s.dom.star, s.month.star, s.dow.star]).toEqual([true, true, true, true])
    }
  })

  it('rejects a range written on * or ?', () => {
    expect(() => parseCron('*-5 * * * *')).toThrow('minute: "*-5" is not a valid range')
    expect(() => parseCron('?-5 * * * *')).toThrow('minute: "?-5" is not a valid range')
  })

  it('rejects more than one hyphen', () => {
    expect(() => parseCron('1-2-3 * * * *')).toThrow('minute: too many hyphens in "1-2-3"')
  })

  it('accepts only digits as a number', () => {
    expect(() => parseCron('1a * * * *')).toThrow('minute: "1a" is not a number')
    expect(() => parseCron('a1 * * * *')).toThrow('minute: "a1" is not a number')
    expect(() => parseCron('-1 * * * *')).toThrow('is not a number')
    expect(() => parseCron('1-b * * * *')).toThrow('minute: "b" is not a number')
    expect(cronOf('007 * * * *').minute.values).toEqual([7])
  })

  it('accepts only digits as a step', () => {
    expect(() => parseCron('*/x * * * *')).toThrow('minute: step "x" is not a number')
    expect(() => parseCron('*/1a * * * *')).toThrow('minute: step "1a" is not a number')
    expect(() => parseCron('*/a1 * * * *')).toThrow('minute: step "a1" is not a number')
    expect(() => parseCron('*/ * * * *')).toThrow('minute: step "" is not a number')
  })

  it('rejects a second slash', () => {
    expect(() => parseCron('*/2/3 * * * *')).toThrow('minute: too many slashes in "*/2/3"')
  })

  it('keeps star for a step of 1 and drops it for a larger step', () => {
    expect(cronOf('*/1 * * * *').minute.star).toBe(true)
    expect(cronOf('*/2 * * * *').minute.star).toBe(false)
    expect(cronOf('*/1 * * * *').minute.values).toHaveLength(60)
    expect(cronOf('*/59 * * * *').minute.values).toEqual([0, 59])
  })

  it('sorts and de-duplicates the values of a list', () => {
    expect(cronOf('30,10,20,10 * * * *').minute.values).toEqual([10, 20, 30])
    expect(cronOf('3,2,1 * * * *').minute.values).toEqual([1, 2, 3])
    expect(cronOf('1-3,2-4 * * * *').minute.values).toEqual([1, 2, 3, 4])
  })

  it('ignores white space around the expression and between fields', () => {
    expect(cronOf('  0 7 * * *  ')).toEqual(parseCron('0 7 * * *'))
    expect(cronOf('0   7\t*  * *')).toEqual(parseCron('0 7 * * *'))
  })

  it('refuses a TZ= prefix and only as a prefix', () => {
    expect(() => parseCron('TZ=UTC 0 7 * * *')).toThrow(/TZ= prefix/)
    expect(() => parseCron('CRON_TZ=UTC 0 7 * * *')).toThrow(/TZ= prefix/)
    expect(() => parseCron('0 7 * * * TZ=UTC')).toThrow(/expected 5 fields.*found 6/)
  })
})

describe('parseCron @every', () => {
  it('reads Go durations', () => {
    expect(everyMs('@every 15m')).toBe(900000)
    expect(everyMs('@every 1h30m')).toBe(5400000)
    expect(everyMs('@every 1.5h')).toBe(5400000)
    expect(everyMs('@every 1.25h')).toBe(4500000)
    expect(everyMs('@every .5h')).toBe(1800000)
    expect(everyMs('@every 90s')).toBe(90000)
    expect(everyMs('@every 2500ms')).toBe(3000)
    expect(everyMs('@every 2ms1s')).toBe(1000)
  })

  it('rounds to whole seconds with one second at least', () => {
    expect(everyMs('@every 100ms')).toBe(1000)
    expect(everyMs('@every 1ns')).toBe(1000)
    expect(everyMs('@every 1500ms')).toBe(2000)
    expect(everyMs('@every 2.4s')).toBe(2000)
  })

  it('reads the units us and µs as microseconds', () => {
    expect(everyMs('@every 3000000us')).toBe(3000)
    expect(everyMs('@every 3000000µs')).toBe(3000)
    expect(everyMs('@every 3000000000ns')).toBe(3000)
  })

  it('ignores extra white space before the duration', () => {
    expect(everyMs('@every   1h')).toBe(3600000)
  })

  it('rejects anything that is not wholly a duration', () => {
    for (const bad of ['x1h', '1h30mx', '1', 'h', '1h x', '5 m']) {
      expect(() => parseCron(`@every ${bad}`)).toThrow(`"${bad}" is not a duration such as 1h30m`)
    }
  })
})

describe('time zones', () => {
  it('knows valid zones and no others', () => {
    expect(isValidTimeZone('UTC')).toBe(true)
    expect(isValidTimeZone('Europe/Berlin')).toBe(true)
    expect(isValidTimeZone('')).toBe(false)
    expect(isValidTimeZone('Local')).toBe(false)
    expect(isValidTimeZone('Mars/Olympus')).toBe(false)
  })

  it('reads an empty zone as UTC', () => {
    expect(iso(nextRuns('0 7 * * *', '', new Date('2026-11-25T18:30:00Z'), 1))).toEqual(['2026-11-26T07:00:00.000Z'])
  })

  it('names the zone in the error', () => {
    expect(() => nextRuns('0 7 * * *', 'Local', new Date())).toThrow('"Local" is not an IANA time zone name such as "America/New_York"')
  })
})

describe('nextRuns details', () => {
  const from = new Date('2026-11-25T18:30:00Z')

  it('fires later the same day, also in the hours just after the start', () => {
    expect(iso(nextRuns('0 19 * * *', 'UTC', from, 1))).toEqual(['2026-11-25T19:00:00.000Z'])
    expect(iso(nextRuns('45 18 * * *', 'UTC', from, 1))).toEqual(['2026-11-25T18:45:00.000Z'])
    expect(iso(nextRuns('0 20 * * *', 'UTC', from, 1))).toEqual(['2026-11-25T20:00:00.000Z'])
  })

  it('lists several runs within one hour and across hours', () => {
    expect(iso(nextRuns('*/15 * * * *', 'UTC', from, 5))).toEqual([
      '2026-11-25T18:45:00.000Z', '2026-11-25T19:00:00.000Z', '2026-11-25T19:15:00.000Z',
      '2026-11-25T19:30:00.000Z', '2026-11-25T19:45:00.000Z',
    ])
    expect(iso(nextRuns('0,30 6,7 * * *', 'UTC', from, 3))).toEqual([
      '2026-11-26T06:00:00.000Z', '2026-11-26T06:30:00.000Z', '2026-11-26T07:00:00.000Z',
    ])
  })

  it('returns exactly the count asked for', () => {
    expect(nextRuns('* * * * *', 'UTC', from, 1)).toHaveLength(1)
    expect(nextRuns('* * * * *', 'UTC', from, 4)).toHaveLength(4)
    expect(nextRuns('0 7 * * *', 'UTC', from, 0)).toEqual([])
  })

  it('returns one instant when a repeated hour has two and one run is asked for', () => {
    expect(iso(nextRuns('30 2 31 10 *', 'Europe/Berlin', new Date('2027-10-01T00:00:00Z'), 1))).toEqual(['2027-10-31T00:30:00.000Z'])
  })

  it('keeps the runs in time order when a repeated hour holds several minutes', () => {
    expect(iso(nextRuns('30,45 2 31 10 *', 'Europe/Berlin', new Date('2027-10-01T00:00:00Z'), 4))).toEqual([
      '2027-10-31T00:30:00.000Z', '2027-10-31T00:45:00.000Z', '2027-10-31T01:30:00.000Z', '2027-10-31T01:45:00.000Z',
    ])
  })

  it('finds the offset of a wall time just after a spring-forward change', () => {
    // New York: 2026-03-08 02:00 -> 03:00, so 03:30 EDT is 07:30 UTC.
    expect(iso(nextRuns('30 3 8 3 *', 'America/New_York', new Date('2026-03-01T00:00:00Z'), 1))).toEqual(['2026-03-08T07:30:00.000Z'])
    // 02:30 does not exist that day, so the run comes the next year (no DST change on 2027-03-08).
    expect(iso(nextRuns('30 2 8 3 *', 'America/New_York', new Date('2026-03-01T00:00:00Z'), 1))).toEqual(['2027-03-08T07:30:00.000Z'])
  })

  it('fires twice in an hour a fall-back change repeats, in order', () => {
    // New York: 2026-11-01 02:00 EDT -> 01:00 EST.
    expect(iso(nextRuns('30 1 1 11 *', 'America/New_York', new Date('2026-10-01T00:00:00Z'), 2))).toEqual([
      '2026-11-01T05:30:00.000Z', '2026-11-01T06:30:00.000Z',
    ])
  })

  it('looks five years ahead, not a day more', () => {
    // 2104-02-29 is 1830 days after 2099-02-24 and 1829 after 2099-02-25.
    expect(iso(nextRuns('0 0 29 2 *', 'UTC', new Date('2099-02-25T00:00:00Z'), 1))).toEqual(['2104-02-29T00:00:00.000Z'])
    expect(nextRuns('0 0 29 2 *', 'UTC', new Date('2099-02-24T00:00:00Z'), 1)).toEqual([])
  })

  it('matches day of month AND day of week when one of them is *', () => {
    // Every day of December that is a Monday.
    expect(iso(nextRuns('0 0 * 12 1', 'UTC', from, 2))).toEqual(['2026-12-07T00:00:00.000Z', '2026-12-14T00:00:00.000Z'])
    expect(iso(nextRuns('0 0 1-7 12 */1', 'UTC', from, 2))).toEqual(['2026-12-01T00:00:00.000Z', '2026-12-02T00:00:00.000Z'])
  })

  it('skips months that do not match', () => {
    expect(iso(nextRuns('0 0 1 3 *', 'UTC', from, 1))).toEqual(['2027-03-01T00:00:00.000Z'])
  })
})

describe('presets and formatting', () => {
  it('lists the presets with their cron', () => {
    expect(CRON_PRESETS).toEqual([
      { label: 'Every 15 minutes', cron: '*/15 * * * *' },
      { label: 'Every hour', cron: '0 * * * *' },
      { label: 'Every day at 07:00', cron: '0 7 * * *' },
      { label: 'Weekdays at 07:00', cron: '0 7 * * 1-5' },
      { label: 'Mondays at 09:00', cron: '0 9 * * 1' },
      { label: 'First of the month at 08:00', cron: '0 8 1 * *' },
    ])
  })

  it('formats a time in a zone', () => {
    const d = new Date('2026-11-30T06:00:00Z')
    expect(formatInZone(d, 'Europe/Berlin')).toBe('Mon, 30 Nov 2026, 07:00')
    expect(formatInZone(d, 'America/New_York')).toBe('Mon, 30 Nov 2026, 01:00')
    expect(formatInZone(d, 'UTC')).toBe('Mon, 30 Nov 2026, 06:00')
    expect(formatInZone(d, '')).toBe('Mon, 30 Nov 2026, 06:00')
  })
})
