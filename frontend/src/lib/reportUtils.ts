export interface ReportFilters {
  startDate: string
  endDate: string
}

export interface CsvAuditRow {
  created_at: string
  tipo: string
  quantidade: number
  destino_saida: string | null
  nome_destino: string | null
  documento_destino: string | null
  telefone_destino: string | null
  motivo_descarte: string | null
  estoque: {
    lote: string
    data_vencimento: string | null
    medicamentos: { nome: string; dosagem: string } | null
  } | null
}

export const getReportFilterValues = (filters: ReportFilters) => {
  const endDateExclusive = filters.endDate
    ? new Date(`${filters.endDate}T00:00:00Z`)
    : null
  endDateExclusive?.setUTCDate(endDateExclusive.getUTCDate() + 1)

  return {
    startDate: filters.startDate || null,
    endDateExclusive: endDateExclusive
      ? `${endDateExclusive.toISOString().slice(0, 10)}T00:00:00`
      : null,
  }
}

export const formatDateBR = (iso: string | null | undefined): string => {
  if (!iso) return '—'
  return new Date(iso).toLocaleDateString('pt-BR')
}

export const formatDateTimeBR = (iso: string): string =>
  new Date(iso).toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })

export const csvField = (value: string | number | null | undefined): string => {
  const raw = value == null ? '' : String(value)
  const safe = /^[\t\r\n ]*[=+\-@]/.test(raw) ? `'${raw}` : raw
  return `"${safe.replace(/"/g, '""')}"`
}

export const getDestinoLabel = (
  row: Pick<CsvAuditRow, 'tipo' | 'destino_saida'>,
): string => {
  if (row.tipo === 'entrada') return 'Abastecimento'
  if (row.destino_saida === 'paciente') return 'Paciente'
  if (row.destino_saida === 'uso_interno') return 'Uso Interno'
  if (row.destino_saida === 'descarte') return 'Descarte'
  return '—'
}

export const buildCsvContent = (
  rows: CsvAuditRow[],
  idUbs: number | string,
): string => {
  const headers = [
    'Data',
    'UBS',
    'Medicamento',
    'Dosagem',
    'Lote',
    'Validade',
    'Tipo',
    'Quantidade',
    'Destino',
    'Nome / Beneficiário',
    'CPF / Cartão SUS',
    'Telefone',
    'Motivo do Descarte',
  ]
  const csvRows = rows.map((row) => [
    csvField(formatDateTimeBR(row.created_at)),
    csvField(idUbs),
    csvField(row.estoque?.medicamentos?.nome ?? '—'),
    csvField(row.estoque?.medicamentos?.dosagem ?? '—'),
    csvField(row.estoque?.lote ?? '—'),
    csvField(formatDateBR(row.estoque?.data_vencimento ?? null)),
    csvField(row.tipo === 'entrada' ? 'Entrada' : 'Saída'),
    csvField(row.quantidade),
    csvField(getDestinoLabel(row)),
    csvField(row.nome_destino ?? '—'),
    csvField(row.documento_destino ?? '—'),
    csvField(row.telefone_destino ?? '—'),
    csvField(row.motivo_descarte ?? '—'),
  ])
  const separator = ';'

  return '\uFEFF' + [
    headers.map(csvField).join(separator),
    ...csvRows.map((row) => row.join(separator)),
  ].join('\n')
}

export const buildCsvFileName = (
  idUbs: number | string,
  date = new Date(),
): string => {
  const ubsSlug = String(idUbs)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, '_')
    .replace(/[^a-zA-Z0-9_]/g, '')
  return `Relatorio_Movimentacoes_${ubsSlug}_${date.toISOString().slice(0, 10)}.csv`
}
