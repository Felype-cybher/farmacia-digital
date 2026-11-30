// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Reports from './Reports'
import { deferred, makeBuilder } from '../test/helpers'

const mocks = vi.hoisted(() => ({
  supabase: { from: vi.fn() },
  auth: {
    value: {
      profile: { id: 'profile-test', full_name: 'Lins', id_ubs: 'ubs-test' as number | string | null },
    } as {
      profile: { id: string; full_name: string; id_ubs: number | string | null }
    },
  },
  toast: {
    call: vi.fn(),
    error: vi.fn(),
    success: vi.fn(),
  },
}))

vi.mock('@/lib/supabase', () => ({ supabase: mocks.supabase }))
vi.mock('../context/AuthContext', () => ({ useAuth: () => mocks.auth.value }))
vi.mock('react-hot-toast', () => ({
  default: Object.assign(mocks.toast.call, {
    error: mocks.toast.error,
    success: mocks.toast.success,
  }),
  Toaster: () => null,
}))

const reportRow = {
  id: 'history-test',
  created_at: '2026-11-26T12:00:00',
  tipo: 'saida',
  quantidade: 3,
  destino_saida: 'paciente',
  nome_destino: 'Paciente fictício',
  documento_destino: '000.000.000-00',
  telefone_destino: '0000000000',
  motivo_descarte: null,
  estoque: {
    lote: 'LOTE-TESTE',
    data_vencimento: '2026-12-01',
    medicamentos: { nome: 'Medicamento fictício', dosagem: '10mg' },
  },
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

beforeEach(() => {
  mocks.auth.value.profile = { id: 'profile-test', full_name: 'Lins', id_ubs: 'ubs-test' }
  vi.stubGlobal('URL', {
    createObjectURL: vi.fn(() => 'blob:report'),
    revokeObjectURL: vi.fn(),
  })
})

describe('Reports', () => {
  it('carrega e exibe registros do histórico', async () => {
    mocks.supabase.from.mockImplementation(() => makeBuilder({ data: [reportRow] }).builder)
    render(<Reports />)
    await waitFor(() => expect(screen.getByText('Medicamento fictício')).toBeTruthy())
    expect(screen.getByText('LOTE-TESTE')).toBeTruthy()
    expect(mocks.supabase.from).toHaveBeenCalledWith('historico')
  })

  it('renderiza entradas, saídas por todos os destinos e fallback de relações nulas', async () => {
    const rows = [
      reportRow,
      {
        ...reportRow,
        id: 'history-in',
        tipo: 'entrada',
        destino_saida: null,
        nome_destino: null,
      },
      {
        ...reportRow,
        id: 'history-internal',
        destino_saida: 'uso_interno',
        nome_destino: 'Setor fictício',
      },
      {
        ...reportRow,
        id: 'history-discard',
        destino_saida: 'descarte',
        nome_destino: null,
        motivo_descarte: 'Embalagem danificada',
      },
      {
        ...reportRow,
        id: 'history-other',
        destino_saida: 'outro',
        nome_destino: null,
        estoque: null,
      },
      {
        ...reportRow,
        id: 'history-patient-no-name',
        destino_saida: 'paciente',
        nome_destino: null,
      },
    ]
    mocks.supabase.from.mockImplementation(() => makeBuilder({ data: rows }).builder)
    render(<Reports />)
    await waitFor(() => expect(screen.getByText('Uso Interno: Setor fictício')).toBeTruthy())
    expect(screen.getByText('Abastecimento')).toBeTruthy()
    expect(screen.getByText('Uso Interno: Setor fictício')).toBeTruthy()
    expect(screen.getByText('Descarte: Embalagem danificada')).toBeTruthy()
    expect(screen.getByText('Paciente: —')).toBeTruthy()
    expect(screen.getAllByText('—').length).toBeGreaterThan(0)
  })

  it('mostra Carregando enquanto a consulta não responde', async () => {
    mocks.supabase.from.mockImplementation(() => ({
      select: () => ({
        eq: () => ({
          order: () => new Promise(() => undefined),
        }),
      }),
    }))
    await act(async () => {
      render(<Reports />)
      await Promise.resolve()
    })
    expect(screen.getByText('Carregando histórico...')).toBeTruthy()
  })

  it('não consulta e mantém exportação desabilitada sem id_ubs', () => {
    mocks.auth.value.profile = { id: 'profile-test', full_name: 'Lins', id_ubs: null }
    render(<Reports />)
    expect(mocks.supabase.from).not.toHaveBeenCalled()
    expect((screen.getByRole('button', { name: 'Exportar Relatório' }) as HTMLButtonElement).disabled)
      .toBe(true)
  })

  it('trata falha ao carregar, mostra toast, limpa tabela e encerra loading', async () => {
    mocks.supabase.from.mockImplementation(() =>
      makeBuilder({ error: { message: 'falha de consulta' } }).builder,
    )
    render(<Reports />)
    await waitFor(() => expect(mocks.toast.error).toHaveBeenCalledWith(
      'Não foi possível carregar o histórico.',
    ))
    expect(screen.getByText('Nenhuma movimentação encontrada para o período selecionado.'))
      .toBeTruthy()
    expect(screen.queryByText('Carregando histórico...')).toBeNull()
  })

  it('trata rejeição inesperada ao carregar o histórico', async () => {
    mocks.supabase.from.mockImplementation(() =>
      makeBuilder({ reject: () => new Error('falha de rede') }).builder,
    )
    render(<Reports />)
    await waitFor(() => expect(mocks.toast.error).toHaveBeenCalledWith(
      'Não foi possível carregar o histórico.',
    ))
    expect(screen.queryByText('Carregando histórico...')).toBeNull()
  })

  it('trata retorno nulo do histórico como lista vazia', async () => {
    mocks.supabase.from.mockImplementation(() => makeBuilder({ data: null }).builder)
    render(<Reports />)
    await waitFor(() => expect(
      screen.getByText('Nenhuma movimentação encontrada para o período selecionado.'),
    ).toBeTruthy())
    expect(screen.queryByText('Carregando histórico...')).toBeNull()
  })

  it('associa os rótulos aos campos de data', () => {
    mocks.supabase.from.mockImplementation(() => makeBuilder({ data: [] }).builder)
    render(<Reports />)
    expect(screen.getByLabelText('Data Início')).toBeTruthy()
    expect(screen.getByLabelText('Data Fim')).toBeTruthy()
  })

  it('usa início inclusivo e início do dia seguinte exclusivo nos filtros', async () => {
    const { builder, calls } = makeBuilder({ data: [reportRow] })
    mocks.supabase.from.mockImplementation(() => builder)
    render(<Reports />)
    fireEvent.change(screen.getByLabelText('Data Início'), {
      target: { value: '2026-11-20' },
    })
    fireEvent.change(screen.getByLabelText('Data Fim'), {
      target: { value: '2026-11-26' },
    })
    await waitFor(() => expect(calls.lt?.some((args) => args[1] === '2026-11-27T00:00:00'))
      .toBe(true))
    expect(calls.gte?.some((args) => args[1] === '2026-11-20')).toBe(true)
  })

  it('usa filtros idênticos na consulta da tabela e na exportação', async () => {
    const builders: ReturnType<typeof makeBuilder>[] = []
    mocks.supabase.from.mockImplementation(() => {
      const current = makeBuilder({ data: [reportRow] })
      builders.push(current)
      return current.builder
    })
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined)
    render(<Reports />)
    fireEvent.change(screen.getByLabelText('Data Início'), {
      target: { value: '2026-11-20' },
    })
    fireEvent.change(screen.getByLabelText('Data Fim'), {
      target: { value: '2026-11-26' },
    })
    await waitFor(() => expect(builders.some(({ calls }) =>
      calls.gte?.some((args) => args[1] === '2026-11-20')
      && calls.lt?.some((args) => args[1] === '2026-11-27T00:00:00'),
    )).toBe(true))
    fireEvent.click(screen.getByRole('button', { name: 'Exportar Relatório' }))
    await waitFor(() => expect(builders.some(({ calls }) =>
      calls.select?.some(([selection]) => String(selection).startsWith('created_at')),
    )).toBe(true))
    const tableFilters = builders.find(({ calls }) => calls.gte?.length && calls.lt?.length)?.calls
    const exportFilters = builders.find(({ calls }) =>
      calls.select?.some(([selection]) => String(selection).startsWith('created_at')),
    )?.calls
    expect(exportFilters?.gte).toEqual(tableFilters?.gte)
    expect(exportFilters?.lt).toEqual(tableFilters?.lt)
  })

  it('ignora a resposta de uma consulta antiga quando os filtros mudam', async () => {
    const staleResponse = deferred<{ data: typeof reportRow[]; error: null }>()
    const latestRow = {
      ...reportRow,
      id: 'latest-history',
      estoque: {
        ...reportRow.estoque,
        medicamentos: { nome: 'Resultado mais recente', dosagem: '20mg' },
      },
    }
    let requestCount = 0
    mocks.supabase.from.mockImplementation(() => {
      requestCount += 1
      const current = makeBuilder({
        promise: requestCount === 1
          ? staleResponse.promise
          : Promise.resolve({ data: [latestRow], error: null }),
      })
      return current.builder
    })

    render(<Reports />)
    await waitFor(() => expect(requestCount).toBe(1))
    fireEvent.change(screen.getByLabelText('Data Fim'), {
      target: { value: '2026-11-26' },
    })
    await waitFor(() => expect(screen.getByText('Resultado mais recente')).toBeTruthy())
    await act(async () => {
      staleResponse.resolve({
        data: [{ ...reportRow, estoque: {
          ...reportRow.estoque,
          medicamentos: { nome: 'Resposta obsoleta', dosagem: '5mg' },
        } }],
        error: null,
      })
    })

    expect(screen.getByText('Resultado mais recente')).toBeTruthy()
    expect(screen.queryByText('Resposta obsoleta')).toBeNull()
  })

  it('exporta CSV com conteúdo e nome de arquivo esperados', async () => {
    mocks.supabase.from.mockImplementation(() => makeBuilder({ data: [reportRow] }).builder)
    const downloads: string[] = []
    const blobParts: BlobPart[] = []
    const NativeBlob = globalThis.Blob
    class CapturedBlob extends NativeBlob {
      constructor(parts: BlobPart[] = [], options?: BlobPropertyBag) {
        blobParts.push(...parts)
        super(parts, options)
      }
    }
    vi.stubGlobal('Blob', CapturedBlob)
    const anchorClick = vi.spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(function (this: HTMLAnchorElement) { downloads.push(this.download) })
    render(<Reports />)
    await waitFor(() => expect(screen.getByText('Medicamento fictício')).toBeTruthy())
    fireEvent.click(screen.getByRole('button', { name: 'Exportar Relatório' }))
    await waitFor(() => expect(anchorClick).toHaveBeenCalled())
    expect(downloads[0]).toMatch(/^Relatorio_Movimentacoes_ubstest_\d{4}-\d{2}-\d{2}\.csv$/)
    expect(mocks.toast.success).toHaveBeenCalledWith(expect.stringContaining(downloads[0]))
    expect(URL.createObjectURL).toHaveBeenCalled()
    const content = String(blobParts[0])
    expect(content.startsWith('\uFEFF')).toBe(true)
    expect(content).toContain('"Medicamento fictício"')
    expect(content).toContain('"LOTE-TESTE"')
    expect(content.split('\n')[0].split(';')).toHaveLength(13)
  })

  it('avisa quando a exportação não encontra registros', async () => {
    mocks.supabase.from
      .mockImplementationOnce(() => makeBuilder({ data: [reportRow] }).builder)
      .mockImplementationOnce(() => makeBuilder({ data: [] }).builder)
    render(<Reports />)
    await waitFor(() => expect(screen.getByText('Medicamento fictício')).toBeTruthy())
    fireEvent.click(screen.getByRole('button', { name: 'Exportar Relatório' }))
    await waitFor(() => expect(mocks.toast.call).toHaveBeenCalledWith(
      'Nenhum dado encontrado para o período.',
      { icon: 'ℹ️' },
    ))
  })

  it('trata erro retornado pelo Supabase na exportação', async () => {
    mocks.supabase.from
      .mockImplementationOnce(() => makeBuilder({ data: [reportRow] }).builder)
      .mockImplementationOnce(() => makeBuilder({
        data: [],
        error: { code: 'TEST', message: 'falha' },
      }).builder)
    render(<Reports />)
    await waitFor(() => expect(screen.getByText('Medicamento fictício')).toBeTruthy())
    fireEvent.click(screen.getByRole('button', { name: 'Exportar Relatório' }))
    await waitFor(() => expect(mocks.toast.error).toHaveBeenCalledWith(
      'Erro ao gerar relatório.',
    ))
  })

  it('trata exceção inesperada durante geração do arquivo', async () => {
    vi.stubGlobal('URL', {
      createObjectURL: vi.fn(() => { throw new Error('falha de blob') }),
      revokeObjectURL: vi.fn(),
    })
    mocks.supabase.from.mockImplementation(() => makeBuilder({ data: [reportRow] }).builder)
    render(<Reports />)
    await waitFor(() => expect(screen.getByText('Medicamento fictício')).toBeTruthy())
    fireEvent.click(screen.getByRole('button', { name: 'Exportar Relatório' }))
    await waitFor(() => expect(mocks.toast.error).toHaveBeenCalledWith(
      'Erro inesperado ao exportar.',
    ))
  })
})
