import { describe, it, expect } from 'vitest'
import { keyLess, toYaml } from './yaml'
// Recorded from sigs.k8s.io/yaml.Marshal (the gateway's manifest encoder,
// roundtable 7c2bfd4) for strings that each need a different scalar style.
import scalarsJson from './__fixtures__/schedule-manifests/scalars.json?raw'
import scalarsYaml from './__fixtures__/schedule-manifests/scalars.yaml?raw'

describe('toYaml', () => {
  it('quotes, folds and escapes scalars the way sigs.k8s.io/yaml does', () => {
    expect(toYaml(JSON.parse(scalarsJson))).toBe(scalarsYaml)
  })

  it('writes nested mappings and sequences like yaml.v2', () => {
    expect(toYaml({
      spec: { b: [1, 'two', { name: 'x', input: 'y' }, [], {}], a: null, c: true },
      empty: {},
      list: [['nested', 'seq']],
    })).toBe([
      'empty: {}',
      'list:',
      '- - nested',
      '  - seq',
      'spec:',
      '  a: null',
      '  b:',
      '  - 1',
      '  - two',
      '  - input: "y"',
      '    name: x',
      '  - []',
      '  - {}',
      '  c: true',
      '',
    ].join('\n'))
  })

  it('folds a long plain scalar at 80 columns, indented under its key', () => {
    const words = Array.from({ length: 30 }, (_, i) => `word${i}`).join(' ')
    const out = toYaml({ spec: { task: words } })
    const lines = out.split('\n')
    expect(lines[1].startsWith('  task: word0 ')).toBe(true)
    expect(lines[2].startsWith('    word')).toBe(true)
    expect(out.replace(/\n {4}/g, ' ')).toBe(`spec:\n  task: ${words}\n`)
  })

  it('writes multi-line strings as literal blocks with the right chomping', () => {
    expect(toYaml({ a: 'one\ntwo', b: 'one\n', c: 'one\n\n', d: ' lead\nx' })).toBe(
      'a: |-\n  one\n  two\nb: |\n  one\nc: |+\n  one\n\nd: |2-\n   lead\n  x\n',
    )
  })

  it('uses a complex key for keys over 128 bytes', () => {
    const k = 'k'.repeat(129)
    expect(toYaml({ [k]: 'v' })).toBe(`? ${k}\n: v\n`)
  })

  it('leaves out undefined members', () => {
    expect(toYaml({ a: undefined, b: 1 })).toBe('b: 1\n')
  })

  it('sorts keys like yaml.v2: digits by value, non-letters before letters', () => {
    const keys = ['b', 'a10', 'a2', 'B', '_x', 'a']
    expect([...keys].sort((x, y) => (keyLess(x, y) ? -1 : keyLess(y, x) ? 1 : 0))).toEqual(['_x', 'B', 'a', 'a2', 'a10', 'b'])
  })

  it.each([
    ['a', 'b'], ['a', 'aa'], ['0', 'a'], ['_', '0'], ['-', '_'],
    ['a2', 'a10'], ['a1_', 'a10'], ['a1_', 'a01'], ['a10', 'a010'], ['a000', 'a01'],
    ['01', '9'], ['11a', '100'], ['a10', 'a1\u0663'],
  ])('orders the key %j before %j, and not the other way round', (lo, hi) => {
    expect(keyLess(lo, hi)).toBe(true)
    expect(keyLess(hi, lo)).toBe(false)
  })

  it('does not order a key before itself', () => {
    expect(keyLess('a', 'a')).toBe(false)
    expect(keyLess('a1', 'a1')).toBe(false)
  })

  const one = (v: string) => toYaml({ a: v })
  const dq = (v: string) => `a: "${v}"\n`

  it.each([
    '', '~', 'null', 'Null', 'NULL', 'y', 'Y', 'yes', 'Yes', 'YES', 'n', 'N', 'no', 'No', 'NO',
    'true', 'True', 'TRUE', 'false', 'False', 'FALSE', 'on', 'On', 'ON', 'off', 'Off', 'OFF',
    '.nan', '.NaN', '.NAN', '.inf', '.Inf', '.INF', '+.inf', '+.Inf', '+.INF', '-.inf', '-.Inf', '-.INF',
  ])('double-quotes the word %j that would read back as a non-string', (w) => {
    expect(one(w)).toBe(dq(w))
  })

  it.each(['nulls', 'yess', 'Tru', 'maybe', 'nan', 'inf', '.nanx'])('writes the string %j as is', (w) => {
    expect(one(w)).toBe(`a: ${w}\n`)
  })

  it.each([
    '1', '-1', '+1', '0', '00', '08', '0x1F', '0X1f', '0b101', '0B1', '0o17', '0O7', '017', '1_000', '-0x10', '+0b1',
    '1.5', '.5', '5.', '1e3', '1E-3', '1e+3', '-.5', '+.5', '-5.', '1.5e10', '-1_0.5_0',
  ])('double-quotes the number %j', (n) => {
    expect(one(n)).toBe(dq(n))
  })

  it.each(['1.5.3', '1e', '1e+', 'x1', '0x', '0b2', '12abc', '+', '.', '--1', '+-1', '-+1', '1-', '1..5', '..5', '1.e', '.e1', '9z', '0b', '1e1.5'])(
    'does not quote %j as a number', (n) => {
      expect(one(n)).toBe(`a: ${n}\n`)
    },
  )

  it('single-quotes a lone dash, which would start a sequence entry', () => {
    expect(one('-')).toBe("a: '-'\n")
  })

  it.each(['1:30', '1:30:15.5', '190:20:30.15', '-1:30', '+1:30', '1_0:30', '1:30.', '12:5', '1:05:09', '1:59', '1:6'])(
    'double-quotes the sexagesimal number %j', (n) => {
      expect(one(n)).toBe(dq(n))
    },
  )

  it.each(['1:60', '1:3a', ':30', 'a1:30', '1:30x', '1:300'])('does not quote %j as sexagesimal', (n) => {
    expect(one(n)).toBe(`a: ${n}\n`)
  })

  it.each([
    '2001-12-14', '2001-1-2', '2000-02-29', '2001-02-28', '2001-12-31', '2001-01-01', '2004-04-30', '2001-11-30', '2001-01-31', '2001-03-31',
    '2001-12-14t21:59:43.10-05:00', '2001-12-14T21:59:43Z', '2001-12-14T1:2:3Z', '2001-12-14 21:59:43.10', '2001-12-14 21:59:43',
    '2001-12-14T23:59:59Z', '2001-12-14 23:59:59', '2001-12-14T00:00:00Z', '2001-12-14 0:0:0', '2001-12-14T21:59:43+05:00',
    '2001-12-14T21:59:43.1Z', '2001-12-14T21:59:43-05:00', '2001-12-14T21:59:43.123456789Z', '2001-12-14 21:59:43.1',
  ])('double-quotes the timestamp %j', (t) => {
    expect(one(t)).toBe(dq(t))
  })

  it.each([
    '2001-0-14', '2001-00-14', '2001-13-14', '2001-12-0', '2001-12-00', '2001-12-32', '2001-02-29', '2001-02-30', '2000-02-30',
    '2001-04-31', '2001-06-31', '2001-01-32', '2001-11-31', '2001-09-31',
    '2001-12-14T24:00:00Z', '2001-12-14T23:60:00Z', '2001-12-14T23:59:60Z', '2001-12-14 24:00:00', '2001-12-14 23:60:00', '2001-12-14 23:59:60',
    'x2001-12-14', '2001-12-14x', '2001-12-14T21:59:43', '201-12-14', '20011-12-14', '2001-12-141', '2001-123-14', '2001-12-14T21:59:43.Z',
    '2001-12-14T21:59:43+0500', '2001-12-14 21:59', '2001-12-14 21:59:43.', '2001-12-14T21:59:43.1+5:00', '2001-12-14T21:59:43z',
    '2001-12-14T21:59:43Zx', '2001-12-14 21:59:43x', '2001-12-14T21:59Z', '2001-12-14T21::43Z', '2001-12-14T123:59:43Z', '2001-12-14T21:123:43Z',
    '2001-12-14T21:59:123Z', '2001-12-14 123:59:43', '2001-12-14 21:123:43', '2001-12-14 21:59:123', '2001-12-14T21:59:43+05:0',
    '2001-12-14 21:59:43Z', '2001-12-14T 21:59:43Z',
  ])('does not quote %j as a timestamp', (t) => {
    expect(one(t)).toBe(`a: ${t}\n`)
  })

  it.each([
    ['CR', 'a\rb', 'a: "a\\rb"\n'],
    ['NEL', 'a\u0085b', 'a: "a\\Nb"\n'],
    ['tab', 'a\tb', 'a: "a\\tb"\n'],
    ['leading tab', '\ta', 'a: "\\ta"\n'],
    ['trailing tab', 'a\t', 'a: "a\\t"\n'],
    ['C1 control', 'a\u009fb', 'a: "a\\x9Fb"\n'],
    ['DEL', '\u007f', 'a: "\\x7F"\n'],
    ['NUL', '\u0000', 'a: "\\0"\n'],
    ['SOH', '\u0001', 'a: "\\x01"\n'],
    ['ESC', '\u001b', 'a: "\\e"\n'],
    ['bell, BS, VT, FF', '\u0007\u0008\u000b\u000c', 'a: "\\a\\b\\v\\f"\n'],
    ['BOM', '\ufeff', 'a: "\\uFEFF"\n'],
    ['U+FFFE', '\ufffe', 'a: "\\uFFFE"\n'],
    ['U+FFFF', '\uffff', 'a: "\\uFFFF"\n'],
    ['astral', '\u{1F600}', 'a: "\\U0001F600"\n'],
    ['space then newline', 'a \nb', 'a: "a \\nb"\n'],
    ['quote and backslash in a double-quoted scalar', '\t"\\', 'a: "\\t\\"\\\\"\n'],
  ])('escapes %s', (_n, v, out) => {
    expect(one(v)).toBe(out)
  })

  it.each([
    ['U+00A1', '\u00a1'], ['U+D7FF', '\ud7ff'], ['U+E000', '\ue000'], ['U+FFFD', '\ufffd'], ['é', 'é'],
  ])('writes the printable %s as is', (_n, v) => {
    expect(one(v)).toBe(`a: ${v}\n`)
  })

  it('writes the printable line separators as single-quoted line breaks', () => {
    expect(one('a\u2028b')).toBe("a: 'a\n  b'\n")
    expect(one('a\u2029b')).toBe("a: 'a\n  b'\n")
    expect(one('a\u2028\u2028b')).toBe("a: 'a\n\n  b'\n")
    expect(one('\u2028')).toBe("a: '\n'\n")
    expect(one('\u2028a')).toBe("a: '\n  a'\n")
    expect(one('a\u2028')).toBe("a: 'a\n'\n")
  })

  it.each([
    ['---', "'---'"], ['...', "'...'"], ['--- x', "'--- x'"], ['...x', "'...x'"],
    ['--', '--'], ['-- x', '-- x'], ['..', '..'], ['.. x', '.. x'], ['-.-', '-.-'], ['a---', 'a---'],
    ['#a', "'#a'"], ['a #b', "'a #b'"], ['a#b', 'a#b'], ['a: b', "'a: b'"], ['a:b', 'a:b'], ['a:', "'a:'"], ['1:', "'1:'"], ['1:30:', "'1:30:'"],
    [': a', "': a'"], [':a', ':a'], ['? a', "'? a'"], ['?a', '?a'], ['?', "'?'"], ['- a', "'- a'"], ['-a', '-a'], ['- ', "'- '"],
    ['a ', "'a '"], [' a', "' a'"], [' ', "' '"], ['a b', 'a b'], ['a  b', 'a  b'], ['a?', 'a?'], ['a-', 'a-'], ['a- b', 'a- b'],
    [',a', "',a'"], ['[a', "'[a'"], [']a', "']a'"], ['{a', "'{a'"], ['}a', "'}a'"], ['&a', "'&a'"], ['*a', "'*a'"], ['!a', "'!a'"],
    ['|a', "'|a'"], ['>a', "'>a'"], ["'a", "'''a'"], ['"a', "'\"a'"], ['%a', "'%a'"], ['@a', "'@a'"], ['`a', "'`a'"],
    ["a'b", "a'b"], ['a"b', 'a"b'], ['a\\b', 'a\\b'], ['a,b', 'a,b'], ['a[b]{c}&*!|>%@`', 'a[b]{c}&*!|>%@`'],
    ['a :b', 'a :b'], ['a # b', "'a # b'"], ['a:\tb', '"a:\\tb"'], ['a', 'a'], ['ab', 'ab'], ['--a', '--a'], ['..a', '..a'],
  ])('writes %j as %s', (v, out) => {
    expect(one(v)).toBe(`a: ${out}\n`)
  })

  it('writes literal blocks for line breaks in the right shapes', () => {
    expect(one('a\nb')).toBe('a: |-\n  a\n  b\n')
    expect(one('a\n b')).toBe('a: |-\n  a\n   b\n')
    expect(one('\na')).toBe('a: |2-\n\n  a\n')
    expect(one('\n')).toBe('a: |2+\n\n')
    expect(one('a\n\nb')).toBe('a: |-\n  a\n\n  b\n')
    expect(one('a\n')).toBe('a: |\n  a\n')
    expect(one('a\n\n')).toBe('a: |+\n  a\n\n')
    expect(one('\n\n')).toBe('a: |2+\n\n\n')
    expect(one(' a\nb')).toBe('a: |2-\n   a\n  b\n')
    expect(one('a\nb ')).toBe('a: "a\\nb "\n')
    expect(one('a \nb')).toBe('a: "a \\nb"\n')
    expect(one('a\n b\n')).toBe('a: |\n  a\n   b\n')
    expect(one('a\r\nb')).toBe('a: "a\\r\\nb"\n')
  })

  it('writes keys with line breaks, empty keys and long keys', () => {
    expect(toYaml({ 'a\nb': 1 })).toBe('? |-\n  a\n  b\n: 1\n')
    expect(toYaml({ 'a\u2028b': 1 })).toBe('? \'a\n  b\'\n: 1\n')
    expect(toYaml({ '': 1 })).toBe('"": 1\n')
    expect(toYaml({ '-': 1 })).toBe("'-': 1\n")
    expect(toYaml({ true: 1 })).toBe('"true": 1\n')
    expect(toYaml({ ['k'.repeat(128)]: 1 })).toBe(`${'k'.repeat(128)}: 1\n`)
    expect(toYaml({ ['é'.repeat(65)]: 1 })).toBe(`? ${'é'.repeat(65)}\n: 1\n`)
    expect(toYaml({ ['é'.repeat(64)]: 1 })).toBe(`${'é'.repeat(64)}: 1\n`)
  })

  it('writes top-level scalars and empty collections', () => {
    expect(toYaml('x')).toBe('x\n')
    expect(toYaml('')).toBe('""\n')
    expect(toYaml(null)).toBe('null\n')
    expect(toYaml(true)).toBe('true\n')
    expect(toYaml(false)).toBe('false\n')
    expect(toYaml(5)).toBe('5\n')
    expect(toYaml([])).toBe('[]\n')
    expect(toYaml({})).toBe('{}\n')
    expect(toYaml({ a: undefined })).toBe('{}\n')
    expect(toYaml({ a: { b: undefined } })).toBe('a: {}\n')
    expect(toYaml([1, 'a'])).toBe('- 1\n- a\n')
  })

  it('writes numbers like Go does', () => {
    expect(toYaml({ a: 0, b: -3, c: 1.5, d: 1e21, e: 1e-7, f: 123456, g: 1234567.5, h: 0.0001, i: 0.00001, j: 1.5e-10 })).toBe(
      'a: 0\nb: -3\nc: 1.5\nd: 1e+21\ne: 1e-07\nf: 123456\ng: 1.2345675e+06\nh: 0.0001\ni: 1e-05\nj: 1.5e-10\n',
    )
    expect(() => toYaml(NaN)).toThrow('YAML: non-finite number')
    expect(() => toYaml({ a: Infinity })).toThrow('non-finite')
  })

  it('leaves a string starting with an underscore plain: the digit check must not skip it', () => {
    expect(toYaml({ a: '_1' })).toBe('a: _1\n')
    expect(toYaml({ a: '_' })).toBe('a: _\n')
    expect(toYaml({ a: 'x1' })).toBe('a: x1\n')
  })

  describe('line breaks', () => {
    it.each([
      ['CR', 'a\rb', '? "a\\rb"\n: 1\n'],
      ['NEL', 'a\u0085b', '? "a\\Nb"\n: 1\n'],
      ['LF', 'a\nb', '? |-\n  a\n  b\n: 1\n'],
      ['LS', 'a\u2028b', "? 'a\n  b'\n: 1\n"],
      ['PS', 'a\u2029b', "? 'a\n  b'\n: 1\n"],
    ])('writes a key holding a %s as a complex key', (_n, k, out) => {
      expect(toYaml({ [k]: 1 })).toBe(out)
    })

    it('writes the no-break space as is', () => {
      expect(one('\u00a0')).toBe('a: \u00a0\n')
      expect(one('a\u00a0b')).toBe('a: a\u00a0b\n')
    })

    it('double-quotes a space that follows a line separator', () => {
      expect(one('a\u2028 b')).toBe('a: "a\\L b"\n')
      expect(one('a\u2029 b')).toBe('a: "a\\P b"\n')
    })

    it('double-quotes a space that precedes a line separator', () => {
      expect(one('a \u2028b')).toBe('a: "a \\Lb"\n')
    })

    it('single-quotes a line separator with no spaces around it, also at either end', () => {
      expect(one('\u2028 ')).toBe('a: "\\L "\n')
      expect(one('x\u2028y z')).toBe("a: 'x\n  y z'\n")
    })
  })

  describe('folding at 80 columns', () => {
    const x = (n: number) => 'x'.repeat(n)

    it('folds a plain scalar at a space only past column 80', () => {
      // "a: " takes 3 columns
      expect(one(`${x(77)} y`)).toBe(`a: ${x(77)} y\n`)
      expect(one(`${x(78)} y`)).toBe(`a: ${x(78)}\n  y\n`)
    })

    it('does not fold at a space in a run of spaces or before one', () => {
      expect(one(`${x(81)}  y`)).toBe(`a: ${x(81)}  y\n`)
      expect(one(`${x(81)}   y`)).toBe(`a: ${x(81)}   y\n`)
      expect(one(`${x(81)} y z`)).toBe(`a: ${x(81)}\n  y z\n`)
    })

    it('folds at a later space once a run of spaces has passed', () => {
      expect(one(`${x(81)}  y z`)).toBe(`a: ${x(81)}  y\n  z\n`)
    })

    it('never folds a key', () => {
      expect(toYaml({ [`${x(81)} y`]: 1 })).toBe(`${x(81)} y: 1\n`)
      expect(toYaml({ [`#${x(81)} y`]: 1 })).toBe(`'#${x(81)} y': 1\n`)
      expect(toYaml({ [`${x(81)} y\t`]: 1 })).toBe(`"${x(81)} y\\t": 1\n`)
    })

    it('folds a single-quoted scalar at a space past column 80', () => {
      expect(one(`#${x(75)} y`)).toBe(`a: '#${x(75)} y'\n`)
      expect(one(`#${x(76)} y`)).toBe(`a: '#${x(76)}\n  y'\n`)
      expect(one(`#${x(81)}  y`)).toBe(`a: '#${x(81)}  y'\n`)
      expect(one(`#${x(81)} y z`)).toBe(`a: '#${x(81)}\n  y z'\n`)
    })

    it('does not fold a single-quoted scalar at its last space', () => {
      expect(one(`${x(81)} `)).toBe(`a: '${x(81)} '\n`)
    })

    it('folds a double-quoted scalar at a space past column 80', () => {
      expect(one(`\t${x(74)} y`)).toBe(`a: "\\t${x(74)} y"\n`)
      expect(one(`\t${x(75)} y`)).toBe(`a: "\\t${x(75)}\n  y"\n`)
      expect(one(`\t${x(81)}  y`)).toBe(`a: "\\t${x(81)}\n  \\ y"\n`)
      expect(one(`\t${x(81)} \t`)).toBe(`a: "\\t${x(81)}\n  \\t"\n`)
    })

    it('folds a double-quoted scalar at a space that follows an escape', () => {
      expect(one(`${x(81)}\t y`)).toBe(`a: "${x(81)}\\t\n  y"\n`)
    })

    it('does not fold inside a run of spaces in a double-quoted scalar, also when it starts before column 80', () => {
      // "a: \"\\t" takes 6 columns, so the run starts at column 80 and goes past it
      expect(one(`\t${x(74)}   y`)).toBe(`a: "\\t${x(74)}   y"\n`)
    })

    it('does not fold a double-quoted scalar at its last space', () => {
      expect(one(`\t${x(81)} `)).toBe(`a: "\\t${x(81)} "\n`)
    })

    it('does not fold at a space that opens or closes a scalar, however deep the value sits', () => {
      const deep = (v: string) => {
        let o: { [k: string]: unknown } = { k: v }
        for (let i = 0; i < 41; i++) o = { k: o }
        return toYaml(o as never).trimEnd().split('\n').pop()
      }
      const pad = ' '.repeat(82)
      expect(deep(' a')).toBe(`${pad}k: ' a'`)
      expect(deep('a ')).toBe(`${pad}k: 'a '`)
      expect(deep(' \ta')).toBe(`${pad}k: " \\ta"`)
      expect(deep('a\t ')).toBe(`${pad}k: "a\\t "`)
    })
  })

  it('writes a sequence under a quoted or empty key at the key\'s own indent', () => {
    expect(toYaml({ '': ['a'] })).toBe('"":\n- a\n')
    expect(toYaml({ '-': ['a'] })).toBe("'-':\n- a\n")
    expect(toYaml({ true: ['a'] })).toBe('"true":\n- a\n')
  })

  it('writes a sequence under a complex key one level deeper', () => {
    expect(toYaml({ ['k'.repeat(129)]: ['a', 'b'] })).toBe(`? ${'k'.repeat(129)}\n: - a\n  - b\n`)
  })

  describe('plain scalars that read back as a non-string are quoted', () => {
    it.each([
      '', '~', 'null', 'Null', 'NULL', 'y', 'Y', 'yes', 'Yes', 'YES', 'n', 'N', 'no', 'No', 'NO',
      'true', 'True', 'TRUE', 'false', 'False', 'FALSE', 'on', 'On', 'ON', 'off', 'Off', 'OFF',
      '.nan', '.NaN', '.NAN', '.inf', '.Inf', '.INF', '+.inf', '+.Inf', '+.INF', '-.inf', '-.Inf', '-.INF',
    ])('quotes the word %j', (s) => {
      expect(toYaml({ v: s } as never)).toBe(`v: "${s}"\n`)
    })

    it.each([
      '1.5', '-1.5', '+1.5', '.5', '-.5', '+.5', '.55', '-.25', '+.125', '1e5', '1E+5', '-1e-5', '1.5e3', '.5e3',
      '0', '-0', '+12', '12', '-12', '0x1F', '0X1f', '-0x1f', '0o17', '0O17', '017', '0b101', '0B1',
      '1_000', '1:20', '190:20:30', '-1:20', '+1:20', '1:20.5', '1_0:20',
      '2001-12-14', '2001-1-2', '2001-12-14T21:59:43Z', '2001-12-14t21:59:43.10-05:00',
      '2001-12-14T21:59:43+05:30', '2001-12-14 21:59:43', '2001-12-14 21:59:43.10',
    ])('quotes the number or timestamp %s', (s) => {
      expect(toYaml({ v: s } as never)).toBe(`v: "${s}"\n`)
    })

    it.each([
      'v1.2', '0b2', '0b', '0x', '0o', '1e', '12a', '1:60', '201-12-14', '20011-12-14', '2001-13-02',
      '2001-02-30', '2001-00-14', '2001-12-00', 'x2001-12-14', '2001-12-14T25:00:00Z',
      '2001-12-14T21:59:43', '2001-12-14T21:59:43.10', 'a1', '1.2.3',
    ])('leaves the text %s plain', (s) => {
      expect(toYaml({ v: s } as never)).toBe(`v: ${s}\n`)
    })
  })

  it('folds a long top-level plain scalar at 80 columns, indented two spaces', () => {
    expect(toYaml('lorem ipsum dolor sit amet '.repeat(5).trim() as never)).toBe(
      'lorem ipsum dolor sit amet lorem ipsum dolor sit amet lorem ipsum dolor sit amet lorem\n' +
      '  ipsum dolor sit amet lorem ipsum dolor sit amet\n',
    )
  })

  it.each([
    ['\u0000', '\\0'], ['\u0007', '\\a'], ['\u0008', '\\b'], ['\u000b', '\\v'], ['\u000c', '\\f'], ['\u001b', '\\e'],
  ])('writes the control character %j as the escape %s', (ch, escape) => {
    expect(toYaml({ v: `x${ch}y` } as never)).toBe(`v: "x${escape}y"\n`)
  })
})
