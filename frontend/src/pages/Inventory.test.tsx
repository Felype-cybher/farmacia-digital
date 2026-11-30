// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { ReactElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Inventory from './Inventory'
import { deferred, makeBuilder } from '../test/helpers'

const mocks = vi.hoisted(() => ({
  supabase: { from: vi.fn() },
  auth: {
    value: {
      profile: { id: 'profile-test', full_name: 'Usuário teste', id_ubs: 7 },
      inventoryReloadKey: 0,
    } as {
      profile: { id: string; full_name: string; id_ubs: number | string | null } | null
      inventoryReloadKey: number
    },
  },
  navigate: vi.fn(),
  toast: {
    call: vi.fn(),
    error: vi.fn(),
    success: vi.fn(),
    dismiss: vi.fn(),
  },
}))

vi.mock('@/lib/supabase', () => ({ supabase: mocks.supabase }))
vi.mock('../context/AuthContext', () => ({ useAuth: () => mocks.auth.value }))
vi.mock('react-router-dom', () => ({ useNavigate: () => mocks.navigate }))
vi.mock('react-hot-toast', () => ({
  default: Object.assign(mocks.toast.call, {
    error: mocks.toast.error,
    success: mocks.toast.success,
    dismiss: mocks.toast.dismiss,
  }),
  Toaster: () => null,
}))

const stockRows = [
  {
    id: 'stock-z', lote: 'LOTE-Z', quantidade: 20, quantidade_minima: 5,
    data_vencimento: null, id_ubs: 7, id_medicamento: 20,
    medicamentos: { id: 20, nome: 'Zeta', dosagem: '20 mg', tipo: 'Comprimido', ativo: true },
  },
  {
    id: 'stock-expiring', lote: 'LOTE-VENCENDO', quantidade: 10, quantidade_minima: 1,
    data_vencimento: new Date(Date.now() + 15 * 86400000).toISOString().slice(0, 10),
    id_ubs: 7, id_medicamento: 25,
    medicamentos: { id: 25, nome: 'Vencendo', dosagem: '2 mg', tipo: 'Gotas', ativo: true },
  },
  {
    id: 'stock-a', lote: 'LOTE-A', quantidade: 2, quantidade_minima: 5,
    data_vencimento: '2020-01-01', id_ubs: 7, id_medicamento: 10,
    medicamentos: { id: 10, nome: 'Alfa', dosagem: '10 mg', tipo: 'Comprimido', ativo: true },
  },
  {
    id: 'stock-inactive', lote: 'LOTE-INATIVO', quantidade: 0, quantidade_minima: 5,
    data_vencimento: null, id_ubs: 7, id_medicamento: 30,
    medicamentos: { id: 30, nome: 'Beta inativo', dosagem: '5 mg', tipo: 'Xarope', ativo: false },
  },
  {
    id: 'stock-no-med', lote: 'LOTE-SEM-MED', quantidade: 1, quantidade_minima: 1,
    data_vencimento: null, id_ubs: 7, id_medicamento: 40, medicamentos: null,
  },
]

const historyRows = [
  { id: 1, created_at: '2026-11-26T12:00:00Z', tipo: 'entrada', quantidade: 4 },
  { id: 2, created_at: '2026-11-25T12:00:00Z', tipo: 'saida', quantidade: 1 },
]

const makeMedicationBuilder = (result: {
  data: unknown
  error: unknown
  count?: number | null
}) => {
  const query = makeBuilder(result)
  const update = vi.fn(() => query.builder)
  Object.assign(query.builder, { update })
  return { ...query, update }
}

const makeRejectedMedicationBuilder = (reason: Error) => {
  const query = makeBuilder({ reject: () => reason })
  const update = vi.fn(() => query.builder)
  Object.assign(query.builder, { update })
  return { ...query, update }
}

const fillMedicationForm = (dialog: HTMLElement, name: string) => {
  fireEvent.change(within(dialog).getByLabelText('Nome'), { target: { value: name } })
  fireEvent.change(within(dialog).getByLabelText('Dosagem'), { target: { value: '25 mg' } })
  fireEvent.change(within(dialog).getByLabelText('Tipo'), { target: { value: 'Comprimido' } })
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.clearAllMocks()
})

beforeEach(() => {
  mocks.auth.value.profile = { id: 'profile-test', full_name: 'Usuário teste', id_ubs: 7 }
  mocks.auth.value.inventoryReloadKey = 0
})

describe('Inventory', () => {
  it('carrega e ordena itens ativos antes dos inativos, com detalhes e estados de estoque', async () => {
    const { builder, calls } = makeBuilder({ data: stockRows })
    mocks.supabase.from.mockReturnValue(builder)
    render(<Inventory />)

    await waitFor(() => expect(screen.getByText('Alfa')).toBeTruthy())
    const rows = [...document.querySelectorAll('tbody tr')]
    const rowText = rows.map((row) => row.textContent ?? '')
    expect(rowText.findIndex((text) => text.includes('Alfa')))
      .toBeLessThan(rowText.findIndex((text) => text.includes('Zeta')))
    expect(rowText.findIndex((text) => text.includes('Zeta')))
      .toBeLessThan(rowText.findIndex((text) => text.includes('Beta inativo')))
    expect(rowText.some((text) => text.includes('Medicamento não encontrado'))).toBe(true)
    expect(screen.getByText(/Lote Vencido/)).toBeTruthy()
    expect(rowText.some((text) => text.includes('Estoque Crítico'))).toBe(true)
    expect(rowText.some((text) => text.includes('Esgotado'))).toBe(true)
    expect(rowText.some((text) => text.includes('Sem data'))).toBe(true)
    expect(rowText.some((text) => text.includes('Vencendo'))).toBe(true)
    expect(screen.getByText(/< \d+ dias/)).toBeTruthy()
    expect(screen.getAllByRole('button', { name: 'Inativar medicamento' }).length).toBeGreaterThan(0)
    expect(calls.eq).toContainEqual(['id_ubs', 7])
    expect(calls.order).toContainEqual(['id', { ascending: true }])
  })

  it('filtra pelo nome ignorando caixa e espaços excedentes', async () => {
    mocks.supabase.from.mockReturnValue(makeBuilder({ data: stockRows }).builder)
    render(<Inventory />)
    await screen.findByText('Alfa')

    fireEvent.change(screen.getByPlaceholderText('Buscar medicamento'), {
      target: { value: '  zEtA  ' },
    })
    expect(screen.getByText('Zeta')).toBeTruthy()
    expect(screen.queryByText('Alfa')).toBeNull()
    fireEvent.change(screen.getByPlaceholderText('Buscar medicamento'), {
      target: { value: 'inexistente' },
    })
    expect(screen.getByText('Nenhum medicamento encontrado.')).toBeTruthy()
  })

  it('não consulta sem unidade vinculada', async () => {
    mocks.auth.value.profile = { id: 'profile-test', full_name: 'Usuário teste', id_ubs: null }
    render(<Inventory />)
    await waitFor(() => expect(screen.getByText('Nenhum medicamento encontrado.')).toBeTruthy())
    expect(mocks.supabase.from).not.toHaveBeenCalled()
  })

  it.each([
    ['erro retornado pelo Supabase', () => makeBuilder({ data: [], error: new Error('falha') }).builder],
    ['promise rejeitada', () => makeBuilder({ reject: () => new Error('rede indisponível') }).builder],
  ])('mostra erro e encerra loading quando a consulta de estoque tem %s', async (_label, makeQuery) => {
    mocks.supabase.from.mockImplementation(makeQuery)
    render(<Inventory />)
    await waitFor(() => expect(screen.getByText('Não foi possível carregar o estoque.')).toBeTruthy())
    expect(screen.queryByText('Carregando estoque...')).toBeNull()
  })

  it('mostra loading enquanto o estoque ainda não respondeu', async () => {
    let resolveQuery!: (value: { data: typeof stockRows; error: null }) => void
    const pending = new Promise<{ data: typeof stockRows; error: null }>((resolve) => {
      resolveQuery = resolve
    })
    mocks.supabase.from.mockReturnValue(makeBuilder({ promise: pending }).builder)
    render(<Inventory />)
    await waitFor(() => expect(screen.getByText('Carregando estoque...')).toBeTruthy())

    await act(async () => resolveQuery({ data: stockRows, error: null }))
    await screen.findByText('Alfa')
  })

  it('cancela consulta inicial quando desmonta antes de iniciar a requisição', async () => {
    const view = render(<Inventory />)
    view.unmount()
    await act(async () => { await Promise.resolve() })
    expect(mocks.supabase.from).not.toHaveBeenCalled()
  })

  it('carrega histórico do lote e distingue entradas de saídas', async () => {
    mocks.supabase.from.mockImplementation((table: string) => (
      table === 'estoque'
        ? makeBuilder({ data: stockRows }).builder
        : makeBuilder({ data: historyRows }).builder
    ))
    render(<Inventory />)
    await screen.findByText('Alfa')
    const alphaRow = screen.getByText('Alfa').closest('tr')!
    fireEvent.click(within(alphaRow).getByRole('button', { name: 'Ver histórico do lote' }))

    const dialog = await screen.findByRole('dialog', { name: 'Histórico de movimentações do lote' })
    expect(dialog.textContent).toContain('LOTE-A')
    expect(dialog.textContent).toContain('+4 un.')
    expect(dialog.textContent).toContain('−1 un.')
  })

  it('mostra estado vazio e contagem singular no histórico', async () => {
    mocks.supabase.from.mockImplementation((table: string) => (
      table === 'estoque'
        ? makeBuilder({ data: stockRows }).builder
        : makeBuilder({ data: [historyRows[0]] }).builder
    ))
    render(<Inventory />)
    await screen.findByText('Alfa')
    fireEvent.click(within(screen.getAllByText('Alfa')[0].closest('tr')!)
      .getByRole('button', { name: 'Ver histórico do lote' }))
    const dialog = await screen.findByRole('dialog', { name: 'Histórico de movimentações do lote' })
    expect(dialog.textContent).toContain('1 registro encontrado')
  })

  it('ignora histórico que termina de carregar depois de fechar o modal', async () => {
    const historyResponse = deferred<{ data: typeof historyRows; error: null }>()
    mocks.supabase.from.mockImplementation((table: string) => (
      table === 'estoque'
        ? makeBuilder({ data: stockRows }).builder
        : makeBuilder({ promise: historyResponse.promise }).builder
    ))
    render(<Inventory />)
    await screen.findByText('Alfa')
    fireEvent.click(within(screen.getAllByText('Alfa')[0].closest('tr')!)
      .getByRole('button', { name: 'Ver histórico do lote' }))
    const dialog = await screen.findByRole('dialog', { name: 'Histórico de movimentações do lote' })
    await within(dialog).findByText('Carregando histórico...')
    fireEvent.click(within(dialog).getAllByRole('button', { name: 'Fechar' })[0])
    await act(async () => historyResponse.resolve({ data: historyRows, error: null }))
    expect(screen.queryByRole('dialog', { name: 'Histórico de movimentações do lote' })).toBeNull()
    expect(screen.queryByText('+4 un.')).toBeNull()
  })

  it.each([
    ['erro retornado', () => makeBuilder({ data: null, error: new Error('sem permissão') }).builder],
    ['rejeição', () => makeBuilder({ reject: () => new Error('falha de rede') }).builder],
  ])('apresenta erro no histórico e permite fechar quando há %s', async (_label, makeQuery) => {
    mocks.supabase.from.mockImplementation((table: string) => (
      table === 'estoque' ? makeBuilder({ data: stockRows }).builder : makeQuery()
    ))
    render(<Inventory />)
    await screen.findByText('Alfa')
    const alphaRow = screen.getByText('Alfa').closest('tr')!
    fireEvent.click(within(alphaRow).getByRole('button', { name: 'Ver histórico do lote' }))
    const dialog = await screen.findByRole('dialog', { name: 'Histórico de movimentações do lote' })
    expect((await within(dialog).findByRole('alert')).textContent)
      .toContain('Não foi possível carregar o histórico deste lote.')
    fireEvent.click(within(dialog).getAllByRole('button', { name: 'Fechar' })[0])
    expect(screen.queryByRole('dialog', { name: 'Histórico de movimentações do lote' })).toBeNull()
  })

  it('fecha primeiro o modal de histórico com Escape', async () => {
    mocks.supabase.from.mockImplementation((table: string) => (
      table === 'estoque'
        ? makeBuilder({ data: stockRows }).builder
        : makeBuilder({ data: historyRows }).builder
    ))
    render(<Inventory />)
    await screen.findByText('Alfa')
    const alphaRow = screen.getAllByText('Alfa')[0].closest('tr')!
    fireEvent.click(within(alphaRow).getByRole('button', { name: 'Ver histórico do lote' }))
    await screen.findByRole('dialog', { name: 'Histórico de movimentações do lote' })
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByRole('dialog', { name: 'Histórico de movimentações do lote' })).toBeNull()
  })

  it.each([
    ['falha do Supabase', { data: null, error: new Error('falha'), count: null }],
    ['nenhuma linha atualizada', { data: null, error: null, count: 0 }],
  ])('não inativa item e mostra o aviso quando ocorre %s', async (_label, result) => {
    mocks.supabase.from.mockImplementation((table: string) => {
      if (table === 'estoque') return makeBuilder({ data: stockRows }).builder
      return makeMedicationBuilder(result).builder
    })
    render(<Inventory />)
    await screen.findByText('Alfa')
    const alphaRow = screen.getAllByText('Alfa')[0].closest('tr')!
    fireEvent.click(within(alphaRow).getByRole('button', { name: 'Inativar medicamento' }))
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Confirmar inativação' }))
      .getByRole('button', { name: 'Confirmar' }))

    await waitFor(() => expect(mocks.toast.error).toHaveBeenCalled())
    expect(screen.getAllByText('Alfa').length).toBeGreaterThan(0)
  })

  it('atualiza visualmente o item após edição bem-sucedida', async () => {
    mocks.supabase.from.mockImplementation((table: string) => {
      if (table === 'estoque') return makeBuilder({ data: stockRows }).builder
      return makeMedicationBuilder({ data: null, error: null }).builder
    })
    render(<Inventory />)
    await screen.findByText('Alfa')
    const alphaRow = screen.getByText('Alfa').closest('tr')!
    fireEvent.click(within(alphaRow).getByRole('button', { name: 'Editar medicamento' }))
    const dialog = screen.getByRole('dialog', { name: 'Editar medicamento' })
    fillMedicationForm(dialog, 'Alfa Atualizado')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Salvar Alterações' }))

    await screen.findByText('Alfa Atualizado')
    expect(mocks.toast.success).toHaveBeenCalledWith('Medicamento atualizado com sucesso!')
  })

  it.each([
    ['erro retornado', () => makeMedicationBuilder({ data: null, error: new Error('rejeitado') }).builder],
    ['rejeição', () => makeRejectedMedicationBuilder(new Error('rede indisponível')).builder],
  ])('mantém o modal de edição quando ocorre %s', async (label, makeQuery) => {
    mocks.supabase.from.mockImplementation((table: string) => (
      table === 'estoque' ? makeBuilder({ data: stockRows }).builder : makeQuery()
    ))
    render(<Inventory />)
    await screen.findByText('Alfa')
    fireEvent.click(within(screen.getAllByText('Alfa')[0].closest('tr')!)
      .getByRole('button', { name: 'Editar medicamento' }))
    const dialog = screen.getByRole('dialog', { name: 'Editar medicamento' })
    fillMedicationForm(dialog, 'Alfa com falha')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Salvar Alterações' }))

    const expectedError = label === 'rejeição'
      ? 'Erro inesperado.'
      : 'Erro ao atualizar medicamento.'
    await waitFor(() => expect(mocks.toast.error).toHaveBeenCalledWith(expectedError))
    expect(screen.getByRole('dialog', { name: 'Editar medicamento' })).toBeTruthy()
  })

  it('cadastra medicamento, recarrega o estoque e navega pelo toast de sucesso', async () => {
    const single = vi.fn().mockResolvedValue({ data: { id: 99, nome: 'Novo medicamento' }, error: null })
    const select = vi.fn(() => ({ single }))
    const insert = vi.fn(() => ({ select }))
    mocks.supabase.from.mockImplementation((table: string) => (
      table === 'medicamentos' ? { insert } : makeBuilder({ data: stockRows }).builder
    ))
    render(<Inventory />)
    await screen.findByText('Alfa')
    fireEvent.click(screen.getByRole('button', { name: 'Novo Medicamento' }))
    const dialog = screen.getByRole('dialog', { name: 'Cadastrar novo medicamento' })
    fillMedicationForm(dialog, 'Novo medicamento')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Salvar' }))

    await waitFor(() => expect(mocks.toast.call).toHaveBeenCalled())
    expect(insert).toHaveBeenCalledWith({ nome: 'Novo medicamento', dosagem: '25 mg', tipo: 'Comprimido' })
    const toastContent = mocks.toast.call.mock.calls.find(([content]) => typeof content === 'function')?.[0]
    const toastFactory = toastContent as (toast: { id: string }) => ReactElement
    render(toastFactory({ id: 'toast-create' }))
    fireEvent.click(screen.getByRole('button', { name: 'Sim, registrar' }))
    expect(mocks.toast.dismiss).toHaveBeenCalledWith('toast-create')
    expect(mocks.navigate).toHaveBeenCalledWith('/app/transactions', {
      state: { preselectedMedId: 99 },
    })
  })

  it('dispensa o prompt pós-cadastro sem navegar', async () => {
    const insert = vi.fn(() => ({
      select: () => ({ single: () => Promise.resolve({
        data: { id: 100, nome: 'Medicamento sem entrada' }, error: null,
      }) }),
    }))
    mocks.supabase.from.mockImplementation((table: string) => (
      table === 'medicamentos' ? { insert } : makeBuilder({ data: stockRows }).builder
    ))
    render(<Inventory />)
    await screen.findByText('Alfa')
    fireEvent.click(screen.getByRole('button', { name: 'Novo Medicamento' }))
    const dialog = screen.getByRole('dialog', { name: 'Cadastrar novo medicamento' })
    fillMedicationForm(dialog, 'Medicamento sem entrada')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Salvar' }))
    await waitFor(() => expect(mocks.toast.call).toHaveBeenCalled())
    const toastContent = mocks.toast.call.mock.calls.find(([content]) => typeof content === 'function')?.[0]
    const toastFactory = toastContent as (toast: { id: string }) => ReactElement
    render(toastFactory({ id: 'toast-dismiss' }))
    fireEvent.click(screen.getByRole('button', { name: 'Agora não' }))
    expect(mocks.toast.dismiss).toHaveBeenCalledWith('toast-dismiss')
    expect(mocks.navigate).not.toHaveBeenCalled()
  })

  it.each([
    ['erro do Supabase', () => ({ insert: vi.fn(() => ({
      select: () => ({ single: () => Promise.resolve({ data: null, error: new Error('duplicado') }) }),
    })) })],
    ['rejeição inesperada', () => ({ insert: vi.fn(() => ({
      select: () => ({ single: () => Promise.reject(new Error('offline')) }),
    })) })],
  ])('trata %s no cadastro e libera o formulário', async (_label, makeInsert) => {
    const medicationApi = makeInsert()
    mocks.supabase.from.mockImplementation((table: string) => (
      table === 'medicamentos' ? medicationApi : makeBuilder({ data: stockRows }).builder
    ))
    render(<Inventory />)
    await screen.findByText('Alfa')
    fireEvent.click(screen.getByRole('button', { name: 'Novo Medicamento' }))
    const dialog = screen.getByRole('dialog', { name: 'Cadastrar novo medicamento' })
    fillMedicationForm(dialog, 'Novo medicamento')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Salvar' }))
    await waitFor(() => expect(mocks.toast.error).toHaveBeenCalled())
    expect(screen.getByRole('dialog', { name: 'Cadastrar novo medicamento' })).toBeTruthy()
    expect((within(dialog).getByRole('button', { name: 'Salvar' }) as HTMLButtonElement).disabled)
      .toBe(false)
  })

  it('confirma inativação, atualiza a linha e recarrega os dados', async () => {
    let stockQuery = 0
    const updatedRows = stockRows.map((row) => row.id === 'stock-a'
      ? { ...row, medicamentos: { ...row.medicamentos!, ativo: false } }
      : row)
    const medicationApi = makeMedicationBuilder({ data: null, error: null, count: 1 })
    mocks.supabase.from.mockImplementation((table: string) => {
      if (table === 'medicamentos') return medicationApi.builder
      stockQuery += 1
      return makeBuilder({ data: stockQuery === 1 ? stockRows : updatedRows }).builder
    })
    render(<Inventory />)
    await screen.findByText('Alfa')
    fireEvent.click(within(screen.getAllByText('Alfa')[0].closest('tr')!)
      .getByRole('button', { name: 'Inativar medicamento' }))
    const dialog = screen.getByRole('dialog', { name: 'Confirmar inativação' })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Confirmar' }))

    await waitFor(() => expect(mocks.toast.success).toHaveBeenCalledWith(
      'Alfa inativado. Histórico preservado.',
    ))
    expect(medicationApi.update).toHaveBeenCalledWith({ ativo: false }, { count: 'exact' })
    expect(stockQuery).toBe(2)
    expect(screen.getAllByText('Inativo').length).toBeGreaterThan(0)
  })

  it('trata rejeição inesperada ao inativar e mantém a confirmação aberta', async () => {
    mocks.supabase.from.mockImplementation((table: string) => (
      table === 'estoque'
        ? makeBuilder({ data: stockRows }).builder
        : makeRejectedMedicationBuilder(new Error('falha de rede')).builder
    ))
    render(<Inventory />)
    await screen.findByText('Alfa')
    fireEvent.click(within(screen.getAllByText('Alfa')[0].closest('tr')!)
      .getByRole('button', { name: 'Inativar medicamento' }))
    const dialog = screen.getByRole('dialog', { name: 'Confirmar inativação' })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Confirmar' }))
    await waitFor(() => expect(mocks.toast.error).toHaveBeenCalledWith('Erro inesperado.'))
    expect(screen.getByRole('dialog', { name: 'Confirmar inativação' })).toBeTruthy()
  })

  it('fecha modais de criação e inativação com Escape ou clique no backdrop', async () => {
    mocks.supabase.from.mockReturnValue(makeBuilder({ data: stockRows }).builder)
    render(<Inventory />)
    await screen.findByText('Alfa')

    fireEvent.click(screen.getByRole('button', { name: 'Novo Medicamento' }))
    fireEvent.change(screen.getByLabelText('Nome'), { target: { value: 'Rascunho' } })
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByRole('dialog', { name: 'Cadastrar novo medicamento' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Novo Medicamento' }))
    expect((screen.getByLabelText('Nome') as HTMLInputElement).value).toBe('')
    fireEvent.click(screen.getByRole('dialog', { name: 'Cadastrar novo medicamento' }))
    expect(screen.queryByRole('dialog', { name: 'Cadastrar novo medicamento' })).toBeNull()

    fireEvent.click(within(screen.getAllByText('Alfa')[0].closest('tr')!)
      .getByRole('button', { name: 'Inativar medicamento' }))
    const deactivateDialog = screen.getByRole('dialog', { name: 'Confirmar inativação' })
    fireEvent.click(deactivateDialog)
    expect(screen.queryByRole('dialog', { name: 'Confirmar inativação' })).toBeNull()
    fireEvent.click(within(screen.getAllByText('Alfa')[0].closest('tr')!)
      .getByRole('button', { name: 'Inativar medicamento' }))
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Confirmar inativação' }))
      .getByRole('button', { name: 'Cancelar' }))
    expect(screen.queryByRole('dialog', { name: 'Confirmar inativação' })).toBeNull()
  })
})