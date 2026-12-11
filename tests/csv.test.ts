import { describe, expect, it } from 'vitest'
import { escapeCsvCell, parseCsv, toCsv } from '../server/csv'

describe('parseCsv', () => {
  it('parses simple rows and skips empty lines', () => {
    expect(parseCsv('a,b\n1,2\n\n')).toEqual([
      ['a', 'b'],
      ['1', '2']
    ])
  })

  it('handles quotes, commas and newlines', () => {
    const text = 'headword,gloss\nbath,"洗澡, 浴缸"\n"say ""hi""","line1\nline2"'
    expect(parseCsv(text)).toEqual([
      ['headword', 'gloss'],
      ['bath', '洗澡, 浴缸'],
      ['say "hi"', 'line1\nline2']
    ])
  })

  it('handles CRLF and BOM', () => {
    expect(parseCsv('\uFEFFa,b\r\n1,2\r\n')).toEqual([
      ['a', 'b'],
      ['1', '2']
    ])
  })
})

describe('toCsv', () => {
  it('escapes cells and round-trips', () => {
    const rows = [
      ['headword', 'gloss'],
      ['bath', '洗澡, 浴缸'],
      ['say "hi"', 'line1\nline2']
    ]
    const text = toCsv(rows)
    expect(text).toContain('"洗澡, 浴缸"')
    expect(parseCsv(text)).toEqual(rows)
  })

  it('only quotes when necessary', () => {
    expect(escapeCsvCell('bath')).toBe('bath')
    expect(escapeCsvCell('a,b')).toBe('"a,b"')
    expect(escapeCsvCell('a"b')).toBe('"a""b"')
  })
})
