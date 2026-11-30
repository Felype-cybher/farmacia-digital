// @vitest-environment jsdom

import { describe, expect, it } from 'vitest'
import {
  buildCsvContent,
  buildCsvFileName,
  csvField,
  formatDateBR,
  formatDateTimeBR,
  getDestinoLabel,
  getReportFilterValues,
  type CsvAuditRow,
} from './reportUtils'

describe('reportUtils', () => {
  it('converte os filtros vazios e inclui o dia inteiro na data final', () => {
    expect(getReportFilterValues({ startDate: '', endDate: '' })).toEqual({
      startDate: null,
      endDateExclusive: null,
    })
    expect(getReportFilterValues({
      startDate: '2026-11-20',
      endDate: '2026-11-26',
    })).toEqual({
      startDate: '2026-11-20',
      endDateExclusive: '2026-11-27T00:00:00',
    })
  })

  it('escapa aspas e converte valores nulos em campo CSV vazio', () => {
    expect(csvField('Nome "Fictício"')).toBe('"Nome ""Fictício"""')
    expect(csvField(null)).toBe('""')
  })

  it('neutraliza valores CSV que poderiam ser interpretados como fórmulas', () => {
    for (const prefix of ['=', '+', '-', '@']) {
      expect(csvField(`${prefix}1+1`)).toBe(`"'${prefix}1+1"`)
    }
    expect(csvField('  =1+1')).toBe('"\'  =1+1"')
    expect(csvField('texto seguro')).toBe('"texto seguro"')
  })

  it('formata datas brasileiras e usa fallback para data ausente', () => {
    expect(formatDateBR(null)).toBe('—')
    expect(formatDateBR('2026-11-26T12:00:00')).toMatch(/26\/11\/2026/)
    expect(formatDateTimeBR('2026-11-26T12:05:00')).toMatch(/26\/11\/2026/)
  })

  it('retorna rótulos para todos os destinos e fallback', () => {
    expect(getDestinoLabel({ tipo: 'entrada', destino_saida: null })).toBe('Abastecimento')
    expect(getDestinoLabel({ tipo: 'saida', destino_saida: 'paciente' })).toBe('Paciente')
    expect(getDestinoLabel({ tipo: 'saida', destino_saida: 'uso_interno' })).toBe('Uso Interno')
    expect(getDestinoLabel({ tipo: 'saida', destino_saida: 'descarte' })).toBe('Descarte')
    expect(getDestinoLabel({ tipo: 'saida', destino_saida: null })).toBe('—')
  })

  it('monta CSV com BOM, 13 colunas e fallbacks', () => {
    const row: CsvAuditRow = {
      created_at: '2026-11-26T12:00:00',
      tipo: 'entrada',
      quantidade: 4,
      destino_saida: null,
      nome_destino: null,
      documento_destino: null,
      telefone_destino: null,
      motivo_descarte: null,
      estoque: null,
    }
    const csv = buildCsvContent([row], 'UBS fictícia')
    const lines = csv.slice(1).split('\n')
    expect(csv.startsWith('\uFEFF')).toBe(true)
    expect(lines).toHaveLength(2)
    expect(lines[0].split(';')).toHaveLength(13)
    expect(lines[1].split(';')).toHaveLength(13)
    expect(lines[1]).toContain('"—"')
  })

  it('normaliza acentos e remove espaços e símbolos do nome do arquivo', () => {
    expect(buildCsvFileName('Área São José - #1', new Date('2026-11-26T12:00:00Z')))
      .toBe('Relatorio_Movimentacoes_Area_Sao_Jose__1_2026-11-26.csv')
  })
})
