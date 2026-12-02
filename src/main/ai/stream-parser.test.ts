import { describe, expect, it, vi } from 'vitest'
import { StreamSectionParser, stringifySections } from './stream-parser'
import { richDidacticSections } from './fixtures'
import type { DidacticDiagram, DidacticSection } from '../../shared/types'

/** A legacy Mermaid diagram, as the parser records a `@@@MERMAID` block. */
const mermaid = (source: string): DidacticDiagram => ({ format: 'mermaid', source })
const mermaids = (...sources: string[]): DidacticDiagram[] => sources.map(mermaid)
/** An HTML diagram, as the parser records a `@@@HTML` block. */
const html = (source: string): DidacticDiagram => ({ format: 'html', source })

/** Empuja `text` a `parser` en `n` trozos de tamaño parejo, cortando en cualquier punto (incluso a mitad de un marcador). */
function pushInChunks(parser: StreamSectionParser, text: string, n: number): void {
  const size = Math.max(1, Math.ceil(text.length / n))
  for (let i = 0; i < text.length; i += size) {
    parser.push(text.slice(i, i + size))
  }
}

describe('StreamSectionParser', () => {
  it('stream vacío: snapshot() es [] y finalize() lanza', () => {
    const parser = new StreamSectionParser()
    expect(parser.snapshot()).toEqual([])
    expect(() => parser.finalize()).toThrow('None of the sections')
  })

  it('ignora texto huérfano antes de la primera sección', () => {
    const parser = new StreamSectionParser()
    parser.push('esto es ruido antes de cualquier marcador\nmás ruido\n')
    parser.push('@@@SECTION kind=summary\nhola\n')
    const final = parser.finalize()
    expect(final).toEqual([{ kind: 'summary', markdown: 'hola' }])
  })

  it('acumula markdown de una sección summary en vivo, con streaming:true en la abierta', () => {
    const parser = new StreamSectionParser()
    parser.push('@@@SECTION kind=summary\n')
    parser.push('primera línea\n')
    let snap = parser.snapshot()
    expect(snap).toEqual([{ kind: 'summary', markdown: 'primera línea', streaming: true }])

    parser.push('segunda línea\n')
    snap = parser.snapshot()
    expect(snap).toEqual([
      { kind: 'summary', markdown: 'primera línea\nsegunda línea', streaming: true },
    ])

    const final = parser.finalize()
    expect(final).toEqual([{ kind: 'summary', markdown: 'primera línea\nsegunda línea' }])
  })

  it('varias secciones cerradas no llevan streaming, solo la última abierta', () => {
    const parser = new StreamSectionParser()
    parser.push('@@@SECTION kind=summary\nresumen\n@@@SECTION kind=endpoint\n')
    parser.push('doc del endpoint\n')

    const snap = parser.snapshot()
    expect(snap).toEqual([
      { kind: 'summary', markdown: 'resumen' },
      { kind: 'endpoint', markdown: 'doc del endpoint', snippets: [], streaming: true },
    ])
  })

  it('no expone mermaid en el snapshot mientras el bloque no cerró', () => {
    const parser = new StreamSectionParser()
    parser.push('@@@SECTION kind=architecture\ntexto antes\n@@@MERMAID\nC4Context\n')

    const snap = parser.snapshot()
    expect(snap).toHaveLength(1)
    const section = snap[0]
    expect(section.kind).toBe('architecture')
    expect(section.markdown).toBe('texto antes')
    expect('diagram' in section).toBe(false)
  })

  it('expone el mermaid recién cerrado, y permite markdown adicional después', () => {
    const parser = new StreamSectionParser()
    parser.push(
      '@@@SECTION kind=architecture\ntexto antes\n@@@MERMAID\nC4Context\n  title x\n@@@END_MERMAID\ntexto después\n',
    )

    const snap = parser.snapshot()
    expect(snap).toEqual([
      {
        kind: 'architecture',
        markdown: 'texto antes\ntexto después',
        diagram: mermaid('C4Context\n  title x\n'),
        streaming: true,
      },
    ])
  })

  it('mermaid multichunk: el DSL llega partido en varios push() y se ensambla igual', () => {
    const parser = new StreamSectionParser()
    const fullText =
      '@@@SECTION kind=architecture\nintro\n@@@MERMAID\nC4Container\n  title Impacto\n  Person(a, "A")\n@@@END_MERMAID\n'

    pushInChunks(parser, fullText, 7)

    const final = parser.finalize()
    expect(final).toEqual([
      {
        kind: 'architecture',
        markdown: 'intro',
        diagram: mermaid('C4Container\n  title Impacto\n  Person(a, "A")\n'),
      },
    ])
  })

  it('tolera un marcador cortado a la mitad entre dos push()', () => {
    const parser = new StreamSectionParser()
    parser.push('@@@SEC')
    parser.push('TION kind=sum')
    parser.push('mary\nhola mundo\n')

    const final = parser.finalize()
    expect(final).toEqual([{ kind: 'summary', markdown: 'hola mundo' }])
  })

  it('tolera @@@END_MERMAID cortado a la mitad entre push()', () => {
    const parser = new StreamSectionParser()
    parser.push('@@@SECTION kind=schema\ntexto\n@@@MERMAID\nerDiagram\n  A ||--o{ B : x\n@@@END_ME')
    parser.push('RMAID\n')

    const final = parser.finalize()
    expect(final).toEqual([
      { kind: 'schema', markdown: 'texto', diagram: mermaid('erDiagram\n  A ||--o{ B : x\n') },
    ])
  })

  it('snippet con atributos: label y language se parsean y el código se preserva', () => {
    const parser = new StreamSectionParser()
    parser.push(
      '@@@SECTION kind=endpoint\ndoc\n@@@SNIPPET label=curl language=curl\n' +
        'curl -X POST http://localhost:3000/x \\\n  -d \'{"a":1}\'\n@@@END_SNIPPET\n',
    )

    const final = parser.finalize()
    expect(final).toEqual([
      {
        kind: 'endpoint',
        markdown: 'doc',
        snippets: [
          {
            label: 'curl',
            language: 'curl',
            code: 'curl -X POST http://localhost:3000/x \\\n  -d \'{"a":1}\'',
          },
        ],
      },
    ])
  })

  it('un snippet con language inválido se descarta sin tumbar la sección', () => {
    const parser = new StreamSectionParser()
    parser.push(
      '@@@SECTION kind=endpoint\ndoc\n@@@SNIPPET label=bad language=python\nprint(1)\n@@@END_SNIPPET\n',
    )

    const final = parser.finalize()
    expect(final).toEqual([{ kind: 'endpoint', markdown: 'doc', snippets: [] }])
  })

  it('un snippet no aparece en el snapshot mientras no cerró', () => {
    const parser = new StreamSectionParser()
    parser.push('@@@SECTION kind=endpoint\ndoc\n@@@SNIPPET label=curl language=curl\ncurl ...\n')

    const snap = parser.snapshot()
    expect(snap).toEqual([
      { kind: 'endpoint', markdown: 'doc', snippets: [], streaming: true },
    ])
  })

  it('parsea una sección setup con snippet bash', () => {
    const parser = new StreamSectionParser()
    parser.push(
      '@@@SECTION kind=setup\ninstructivo\n@@@SNIPPET label=arranque-local language=bash\n' +
        'npm install\nnpm run dev\n@@@END_SNIPPET\n',
    )

    const final = parser.finalize()
    expect(final).toEqual([
      {
        kind: 'setup',
        markdown: 'instructivo',
        snippets: [
          { label: 'arranque-local', language: 'bash', code: 'npm install\nnpm run dev' },
        ],
      },
    ])
  })

  it('una sección con kind desconocido se descarta pero no rompe el resto del stream', () => {
    const parser = new StreamSectionParser()
    parser.push('@@@SECTION kind=foobar\ncontenido descartable\n@@@SECTION kind=summary\nok\n')

    const snap = parser.snapshot()
    expect(snap).toEqual([{ kind: 'summary', markdown: 'ok', streaming: true }])

    const final = parser.finalize()
    expect(final).toEqual([{ kind: 'summary', markdown: 'ok' }])
  })

  it('un marcador desconocido se trata como texto normal dentro de la sección abierta', () => {
    const parser = new StreamSectionParser()
    parser.push('@@@SECTION kind=summary\nantes\n@@@NOPE algo raro\ndespués\n')

    const final = parser.finalize()
    expect(final).toEqual([{ kind: 'summary', markdown: 'antes\n@@@NOPE algo raro\ndespués' }])
  })

  it('un @@@SECTION con un mermaid sin cerrar descarta el bloque parcial en vez de colarlo', () => {
    const parser = new StreamSectionParser()
    parser.push(
      '@@@SECTION kind=architecture\ntexto\n@@@MERMAID\nC4Context\n(sin cerrar)\n@@@SECTION kind=summary\nresumen\n',
    )

    const final = parser.finalize()
    // La sección architecture no sobrevive (sin mermaid válido); solo queda summary.
    expect(final).toEqual([{ kind: 'summary', markdown: 'resumen' }])
  })

  it('finalize() procesa la última línea aunque el stream no termine en \\n', () => {
    const parser = new StreamSectionParser()
    parser.push('@@@SECTION kind=summary\nlínea sin salto final')
    const final = parser.finalize()
    expect(final).toEqual([{ kind: 'summary', markdown: 'línea sin salto final' }])
  })

  it('finalize() descarta secciones vacías/inválidas y logea cada descarte', () => {
    const log = vi.fn()
    const parser = new StreamSectionParser()
    parser.push('@@@SECTION kind=architecture\ntexto sin mermaid\n@@@SECTION kind=summary\nok\n')

    const final = parser.finalize(log)
    expect(final).toEqual([{ kind: 'summary', markdown: 'ok' }])
    expect(log).toHaveBeenCalled()
  })

  it('finalize() lanza si ninguna sección sobrevive', () => {
    const parser = new StreamSectionParser()
    parser.push('@@@SECTION kind=architecture\ntexto sin mermaid nunca cerrado\n')
    expect(() => parser.finalize()).toThrow('None of the sections')
  })

  describe('kind=cloud (T75)', () => {
    it('parsea una sección cloud con 2 bloques MERMAID en orden', () => {
      const parser = new StreamSectionParser()
      parser.push(
        '@@@SECTION kind=cloud\ntexto\n' +
          '@@@MERMAID\nC4Context\n  title big picture\n@@@END_MERMAID\n' +
          '@@@MERMAID\nC4Container\n  title zoom\n@@@END_MERMAID\n',
      )

      const final = parser.finalize()
      expect(final).toEqual([
        {
          kind: 'cloud',
          markdown: 'texto',
          diagrams: mermaids('C4Context\n  title big picture\n', 'C4Container\n  title zoom\n'),
        },
      ])
    })

    it('una sección cloud con 1 bloque es válida', () => {
      const parser = new StreamSectionParser()
      parser.push(
        '@@@SECTION kind=cloud\ntexto\n@@@MERMAID\nC4Context\n  x\n@@@END_MERMAID\n',
      )

      const final = parser.finalize()
      expect(final).toEqual([
        { kind: 'cloud', markdown: 'texto', diagrams: mermaids('C4Context\n  x\n') },
      ])
    })

    it('una sección cloud sin ningún bloque MERMAID es válida (solo markdown)', () => {
      const parser = new StreamSectionParser()
      parser.push('@@@SECTION kind=cloud\nsolo texto, sin diagramas\n')

      const final = parser.finalize()
      expect(final).toEqual([
        { kind: 'cloud', markdown: 'solo texto, sin diagramas', diagrams: [] },
      ])
    })

    it('streaming incremental: el draft pasa de 0 a 1 a 2 diagramas al cerrarse cada bloque', () => {
      const parser = new StreamSectionParser()
      parser.push('@@@SECTION kind=cloud\ntexto\n')

      let snap = parser.snapshot()
      expect(snap).toEqual([
        { kind: 'cloud', markdown: 'texto', diagrams: [], streaming: true },
      ])

      parser.push('@@@MERMAID\nC4Context\n  big picture\n')
      snap = parser.snapshot()
      // Bloque todavía abierto: no entra al array.
      expect(snap).toEqual([
        { kind: 'cloud', markdown: 'texto', diagrams: [], streaming: true },
      ])

      parser.push('@@@END_MERMAID\n')
      snap = parser.snapshot()
      expect(snap).toEqual([
        {
          kind: 'cloud',
          markdown: 'texto',
          diagrams: mermaids('C4Context\n  big picture\n'),
          streaming: true,
        },
      ])

      parser.push('@@@MERMAID\nC4Container\n  zoom\n@@@END_MERMAID\n')
      snap = parser.snapshot()
      expect(snap).toEqual([
        {
          kind: 'cloud',
          markdown: 'texto',
          diagrams: mermaids('C4Context\n  big picture\n', 'C4Container\n  zoom\n'),
          streaming: true,
        },
      ])
    })

    it('round-trip: stringifySections de una sección cloud con 2 diagramas se re-parsea idéntica', () => {
      const original: DidacticSection[] = [
        {
          kind: 'cloud',
          markdown: 'La infra corre en AWS con CDN de Cloudflare.',
          diagrams: [
            mermaid('C4Context\n  title Infra actual\n  System(app, "App")\n'),
            html('<div class="box new">Zoom</div>\n'),
          ],
        },
      ]
      const text = stringifySections(original)

      const parser = new StreamSectionParser()
      pushInChunks(parser, text, 6)
      const final = parser.finalize()

      expect(final).toEqual(original)
    })

    it('round-trip: sección cloud sin diagramas', () => {
      const original: DidacticSection[] = [
        { kind: 'cloud', markdown: 'Sin cambios de infra en este PR.', diagrams: [] },
      ]
      const text = stringifySections(original)

      const parser = new StreamSectionParser()
      parser.push(text)
      const final = parser.finalize()

      expect(final).toEqual(original)
    })
  })
})

describe('stringifySections + StreamSectionParser (round-trip)', () => {
  it('serializar y volver a parsear una fixture real produce las mismas secciones', () => {
    const original = richDidacticSections['github:shopwave/api#482']
    const text = stringifySections(original)

    const parser = new StreamSectionParser()
    parser.push(text)
    const final = parser.finalize()

    expect(final).toEqual(original)
  })

  it('round-trip también funciona repartiendo el texto en varios trozos', () => {
    const original = richDidacticSections['github:shopwave/web#201']
    const text = stringifySections(original)

    const parser = new StreamSectionParser()
    pushInChunks(parser, text, 6)
    const final = parser.finalize()

    expect(final).toEqual(original)
  })

  it('round-trip de la fixture con schema/erDiagram', () => {
    const original = richDidacticSections['github:shopwave/api#479']
    const text = stringifySections(original)

    const parser = new StreamSectionParser()
    pushInChunks(parser, text, 6)
    const final = parser.finalize()

    expect(final).toEqual(original)
  })

  it('round-trip de una sección setup con snippets bash y env', () => {
    const original: DidacticSection[] = [
      {
        kind: 'setup',
        markdown: 'instructivo de arranque',
        snippets: [
          { label: 'arranque-local', language: 'bash', code: 'npm install\nnpm run dev' },
          { label: 'env', language: 'env', code: 'DATABASE_URL=postgres://localhost:5432/x\nPORT=3000' },
        ],
      },
    ]
    const text = stringifySections(original)

    const parser = new StreamSectionParser()
    pushInChunks(parser, text, 5)
    const final = parser.finalize()

    expect(final).toEqual(original)
  })
})

describe('StreamSectionParser · walkthrough layers', () => {
  const text =
    '@@@SECTION kind=walkthrough\n' +
    'Read the service first.\n' +
    '@@@LAYER cohort="Coupon endpoint" title="Coupon service" files="src/services/coupon-service.ts:1-21"\n' +
    'New `CouponService.apply`.\n' +
    '@@@MERMAID\n' +
    'sequenceDiagram\n' +
    '  A->>B: apply\n' +
    '@@@END_MERMAID\n' +
    '@@@LAYER cohort="Coupon endpoint" title="Route wiring" files="src/routes/carts.ts:13,20-27;src/routes/carts.ts:30"\n' +
    'Registers the route.\n' +
    '@@@LAYER cohort="Tests" title="Unit tests" files="src/services/coupon-service.test.ts"\n' +
    'Covers the expired case.\n'

  it('groups layers into cohorts, with per-layer markdown, files and mermaid', () => {
    const parser = new StreamSectionParser()
    pushInChunks(parser, text, 7)
    const final = parser.finalize()
    expect(final).toEqual([
      {
        kind: 'walkthrough',
        markdown: 'Read the service first.',
        cohorts: [
          {
            title: 'Coupon endpoint',
            layers: [
              {
                title: 'Coupon service',
                markdown: 'New `CouponService.apply`.',
                files: [{ path: 'src/services/coupon-service.ts', ranges: [{ start: 1, end: 21 }] }],
                diagram: mermaid('sequenceDiagram\n  A->>B: apply\n'),
              },
              {
                title: 'Route wiring',
                markdown: 'Registers the route.',
                files: [
                  {
                    path: 'src/routes/carts.ts',
                    ranges: [
                      { start: 13, end: 13 },
                      { start: 20, end: 27 },
                      { start: 30, end: 30 },
                    ],
                  },
                ],
              },
            ],
          },
          {
            title: 'Tests',
            layers: [
              {
                title: 'Unit tests',
                markdown: 'Covers the expired case.',
                files: [{ path: 'src/services/coupon-service.test.ts', ranges: [] }],
              },
            ],
          },
        ],
      },
    ])
  })

  it('exposes a layer as soon as its marker arrives, and its mermaid only once closed', () => {
    const parser = new StreamSectionParser()
    parser.push(
      '@@@SECTION kind=walkthrough\n@@@LAYER cohort="C" title="L1" files="a.ts:1-2"\nsummary\n@@@MERMAID\nflowchart TD\n',
    )
    const snap = parser.snapshot()
    expect(snap).toHaveLength(1)
    const section = snap[0]
    if (section.kind !== 'walkthrough') throw new Error('expected walkthrough')
    expect(section.streaming).toBe(true)
    expect(section.cohorts).toEqual([
      { title: 'C', layers: [{ title: 'L1', markdown: 'summary', files: [{ path: 'a.ts', ranges: [{ start: 1, end: 2 }] }] }] },
    ])
  })

  it('drops layers without files or title but keeps the section, and ignores @@@LAYER outside a walkthrough', () => {
    const parser = new StreamSectionParser()
    parser.push(
      '@@@SECTION kind=summary\nhello\n@@@LAYER cohort="x" title="y" files="a.ts"\nstill summary\n' +
        '@@@SECTION kind=walkthrough\n@@@LAYER cohort="C" title="" files="a.ts"\nno title\n' +
        '@@@LAYER cohort="C" title="No files"\nno files\n@@@LAYER cohort="C" title="Ok" files="b.ts:3"\nfine\n',
    )
    const final = parser.finalize()
    expect(final[0]).toEqual({ kind: 'summary', markdown: 'hello\nstill summary' })
    expect(final[1]).toEqual({
      kind: 'walkthrough',
      markdown: '',
      cohorts: [{ title: 'C', layers: [{ title: 'Ok', markdown: 'fine', files: [{ path: 'b.ts', ranges: [{ start: 3, end: 3 }] }] }] }],
    })
  })

  it('discards a walkthrough whose layers are all invalid', () => {
    const parser = new StreamSectionParser()
    parser.push('@@@SECTION kind=summary\nok\n@@@SECTION kind=walkthrough\nintro only\n')
    expect(parser.finalize()).toEqual([{ kind: 'summary', markdown: 'ok' }])
  })

  it('round-trips a walkthrough through stringifySections', () => {
    const parser = new StreamSectionParser()
    pushInChunks(parser, text, 5)
    const final = parser.finalize()
    const again = new StreamSectionParser()
    again.push(stringifySections(final))
    expect(again.finalize()).toEqual(final)
  })
})

describe('StreamSectionParser — HTML diagrams', () => {
  it('parses an @@@HTML block as an html diagram, hidden until it closes', () => {
    const parser = new StreamSectionParser()
    parser.push('@@@SECTION kind=architecture\nprosa\n@@@HTML\n<div class="flow">\n')
    expect(parser.snapshot()).toEqual([{ kind: 'architecture', markdown: 'prosa', streaming: true }])
    parser.push('  <div class="box new">API</div>\n</div>\n@@@END_HTML\nmás prosa\n')
    expect(parser.finalize()).toEqual([
      {
        kind: 'architecture',
        markdown: 'prosa\nmás prosa',
        diagram: html('<div class="flow">\n  <div class="box new">API</div>\n</div>\n'),
      },
    ])
  })

  it('treats other markers inside an open HTML block as content', () => {
    const parser = new StreamSectionParser()
    parser.push(
      '@@@SECTION kind=schema\ntexto\n@@@HTML\n<p>a</p>\n@@@END_MERMAID\n@@@SNIPPET label=x language=bash\n@@@END_HTML\n',
    )
    expect(parser.finalize()).toEqual([
      {
        kind: 'schema',
        markdown: 'texto',
        diagram: html('<p>a</p>\n@@@END_MERMAID\n@@@SNIPPET label=x language=bash\n'),
      },
    ])
  })

  it('attaches an HTML block to the open walkthrough layer', () => {
    const parser = new StreamSectionParser()
    parser.push(
      '@@@SECTION kind=walkthrough\n@@@LAYER cohort="C" title="L1" files="a.ts"\nresumen\n@@@HTML\n<svg></svg>\n@@@END_HTML\n',
    )
    const [section] = parser.finalize()
    expect(section.kind === 'walkthrough' && section.cohorts[0].layers[0].diagram).toEqual(html('<svg></svg>\n'))
  })

  it('drops an empty HTML block without dropping the cloud section', () => {
    const parser = new StreamSectionParser()
    parser.push('@@@SECTION kind=cloud\ninfra\n@@@HTML\n\n@@@END_HTML\n@@@HTML\n<p>zoom</p>\n@@@END_HTML\n')
    expect(parser.finalize()).toEqual([{ kind: 'cloud', markdown: 'infra', diagrams: [html('<p>zoom</p>\n')] }])
  })

  it('round-trips html and mermaid diagrams through stringifySections', () => {
    const original: DidacticSection[] = [
      { kind: 'architecture', markdown: 'a', diagram: html('<div class="box">x</div>\n') },
      { kind: 'schema', markdown: 'b', diagram: mermaid('erDiagram\n  A ||--o{ B : x\n') },
    ]
    const parser = new StreamSectionParser()
    pushInChunks(parser, stringifySections(original), 5)
    expect(parser.finalize()).toEqual(original)
  })
})

describe('StreamSectionParser — diagram size cap', () => {
  it('stops buffering an oversized block and drops it on close', () => {
    const parser = new StreamSectionParser()
    parser.push('@@@SECTION kind=cloud\ninfra\n@@@HTML\n')
    const line = 'x'.repeat(1000) + '\n'
    for (let i = 0; i < 200; i++) parser.push(line)
    // The buffer holds at most the cap plus one line, not all 200 KB.
    expect((parser as unknown as { diagramBuf: string }).diagramBuf.length).toBeLessThan(62_000)
    parser.push('@@@END_HTML\n')
    expect(parser.finalize()).toEqual([{ kind: 'cloud', markdown: 'infra', diagrams: [] }])
  })
})

describe('StreamSectionParser — review points', () => {
  const summaryWithPoints =
    '@@@SECTION kind=summary\n' +
    'Adds the apply-coupon endpoint.\n' +
    '@@@POINT kind=check layer=1 at="src/services/coupon-service.ts:18"\n' +
    '`discountRate` has no cap.\n' +
    '@@@POINT kind=note layer=2\n' +
    'Validation lives in the service,\n' +
    'not in the handler.\n' +
    '\n' +
    'Trailing summary text.\n' +
    '@@@SECTION kind=architecture\n' +
    'x\n' +
    '@@@HTML\n<p>d</p>\n@@@END_HTML\n'

  const expectedSummary: DidacticSection = {
    kind: 'summary',
    markdown: 'Adds the apply-coupon endpoint.\nTrailing summary text.',
    points: [
      {
        kind: 'check',
        text: '`discountRate` has no cap.',
        layer: 1,
        path: 'src/services/coupon-service.ts',
        line: 18,
      },
      { kind: 'note', text: 'Validation lives in the service, not in the handler.', layer: 2 },
    ],
  }

  it('parses points with their text, layer and anchor onto the summary', () => {
    const parser = new StreamSectionParser()
    parser.push(summaryWithPoints)
    expect(parser.finalize()[0]).toEqual(expectedSummary)
  })

  it('is the same however the stream is chunked', () => {
    for (const n of [3, 17, 200, summaryWithPoints.length]) {
      const chunked = new StreamSectionParser()
      pushInChunks(chunked, summaryWithPoints, n)
      expect(chunked.finalize()[0]).toEqual(expectedSummary)
    }
  })

  it('shows points in drafts as soon as they have text, and grows the open one', () => {
    const parser = new StreamSectionParser()
    parser.push('@@@SECTION kind=summary\nIntro.\n@@@POINT kind=check\n')
    expect(parser.snapshot()).toEqual([{ kind: 'summary', markdown: 'Intro.', streaming: true }])
    parser.push('First half\n')
    expect(parser.snapshot()).toEqual([
      { kind: 'summary', markdown: 'Intro.', streaming: true, points: [{ kind: 'check', text: 'First half' }] },
    ])
    parser.push('second half.\n@@@SECTION kind=walkthrough\n')
    const [summary] = parser.snapshot()
    expect(summary).toEqual({
      kind: 'summary',
      markdown: 'Intro.',
      points: [{ kind: 'check', text: 'First half second half.' }],
    })
  })

  it('attaches points written after the summary to it, and takes text left on the marker line', () => {
    const parser = new StreamSectionParser()
    parser.push(
      '@@@SECTION kind=summary\nS\n@@@SECTION kind=walkthrough\n' +
        '@@@LAYER cohort="c" title="t" files="a.ts"\nlayer text\n' +
        '@@@POINT kind=note at=a.ts:3 Inline text on the marker.\n' +
        'more point text\n',
    )
    const [summary, walkthrough] = parser.finalize()
    expect(summary).toEqual({
      kind: 'summary',
      markdown: 'S',
      points: [{ kind: 'note', text: 'Inline text on the marker. more point text', path: 'a.ts', line: 3 }],
    })
    expect(walkthrough).toMatchObject({ cohorts: [{ layers: [{ markdown: 'layer text' }] }] })
  })

  it('drops malformed points and bad optional fields, never the analysis', () => {
    const parser = new StreamSectionParser()
    parser.push(
      '@@@SECTION kind=summary\nS\n' +
        '@@@POINT kind=bug\nunknown kind\n' +
        '@@@POINT kind=check\n\n' + // no text at all
        '@@@POINT kind=check layer=0 at="/etc/passwd:1"\nbad layer and absolute path\n' +
        '@@@POINT kind=check layer=1000 at="../secret.ts:5"\nlayer too big, parent path\n' +
        '@@@POINT kind=note at="src/a.ts:0"\nline zero\n' +
        '@@@POINT kind=note at="https://evil.example/x:1"\nurl path\n' +
        '@@@POINT kind=note layer=3 at="src/a.ts:12-40"\nrange keeps its start\n',
    )
    const [summary] = parser.finalize()
    expect(summary).toEqual({
      kind: 'summary',
      markdown: 'S',
      points: [
        { kind: 'check', text: 'bad layer and absolute path' },
        { kind: 'check', text: 'layer too big, parent path' },
        { kind: 'note', text: 'line zero', path: 'src/a.ts' },
        { kind: 'note', text: 'url path' },
        { kind: 'note', text: 'range keeps its start', layer: 3, path: 'src/a.ts', line: 12 },
      ],
    })
  })

  it('caps the count and the text length, and strips control characters', () => {
    const parser = new StreamSectionParser()
    let text = '@@@SECTION kind=summary\nS\n'
    for (let i = 1; i <= 30; i++) text += '@@@POINT kind=note\npoint ' + i + '\n'
    parser.push(text)
    const [summary] = parser.finalize()
    if (summary.kind !== 'summary') throw new Error('expected a summary')
    expect(summary.points).toHaveLength(8)
    expect(summary.points?.[7].text).toBe('point 8')

    const long = new StreamSectionParser()
    long.push('@@@SECTION kind=summary\nS\n@@@POINT kind=check\n\u202e\u0007' + 'y'.repeat(2000) + '\n')
    const [capped] = long.finalize()
    if (capped.kind !== 'summary') throw new Error('expected a summary')
    expect(capped.points?.[0].text.length).toBe(280)
    expect(capped.points?.[0].text.endsWith('…')).toBe(true)
    expect(capped.points?.[0].text).not.toContain('\u202e')
    expect(capped.points?.[0].text).not.toContain('\u0007')
    // The raw buffer stops growing too.
    const huge = new StreamSectionParser()
    huge.push('@@@SECTION kind=summary\nS\n@@@POINT kind=check\n')
    for (let i = 0; i < 500; i++) huge.push('z'.repeat(100) + '\n')
    const open = (huge as unknown as { openPoint: { text: string } }).openPoint
    expect(open.text.length).toBeLessThan(1000)
  })

  it('keeps @@@POINT lines inside diagrams and snippets as content, and drops orphan ones', () => {
    const parser = new StreamSectionParser()
    parser.push(
      '@@@POINT kind=check\norphan\n' +
        '@@@SECTION kind=summary\nS\n' +
        '@@@SECTION kind=architecture\nA\n@@@HTML\n@@@POINT kind=check\n@@@END_HTML\n' +
        '@@@SECTION kind=setup\nB\n@@@SNIPPET label=x language=bash\n@@@POINT kind=note\n@@@END_SNIPPET\n',
    )
    const sections = parser.finalize()
    expect(sections[0]).toEqual({ kind: 'summary', markdown: 'S' })
    expect(sections[1]).toMatchObject({ diagram: { source: '@@@POINT kind=check\n' } })
    expect(sections[2]).toMatchObject({ snippets: [{ code: '@@@POINT kind=note' }] })
  })

  it('drops points when the answer has no summary', () => {
    const parser = new StreamSectionParser()
    const log = vi.fn()
    parser.push('@@@SECTION kind=endpoint\nE\n@@@POINT kind=check\nlost\n')
    expect(parser.finalize(log)).toEqual([{ kind: 'endpoint', markdown: 'E', snippets: [] }])
    expect(log).toHaveBeenCalledWith(expect.stringContaining('review point'))
  })

  it('round-trips points through stringifySections', () => {
    const original: DidacticSection[] = [
      {
        kind: 'summary',
        markdown: 'What changes.',
        points: [
          { kind: 'check', text: 'Clamp `discountRate`.', layer: 1, path: 'src/a b.ts', line: 18 },
          { kind: 'note', text: 'Context only.' },
          { kind: 'note', text: 'Whole file.', path: 'src/c.ts' },
        ],
      },
    ]
    const parser = new StreamSectionParser()
    pushInChunks(parser, stringifySections(original), 7)
    expect(parser.finalize()).toEqual(original)
  })
})
