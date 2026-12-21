import { describe, expect, it } from 'vitest'
import { toCsv } from './csv'

describe('toCsv', () => {
  it('writes a header and one line per row', () => {
    const csv = toCsv(
      [{ a: 1, b: 'x' }],
      [
        { header: 'A', value: (r) => r.a },
        { header: 'B', value: (r) => r.b }
      ]
    )
    expect(csv).toBe('A,B\r\n1,x')
  })
  it('quotes commas, quotes and newlines; blanks null', () => {
    const csv = toCsv(
      [{ v: 'a,b' }, { v: 'say "hi"' }, { v: 'two\nlines' }, { v: null }],
      [{ header: 'V', value: (r) => r.v }]
    )
    expect(csv).toBe('V\r\n"a,b"\r\n"say ""hi"""\r\n"two\nlines"\r\n')
  })
})
