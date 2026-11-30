// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Dashboard from './Dashboard'
import { deferred, makeBuilder, type BuilderResponse } from '../test/helpers'

const mocks = vi.hoisted(() => ({
  supabase: { from: vi.fn() },
  auth: {
    value: {
      user: { id: 'user-test', email: 'lin@example.test' },
      profile: { id: 'profile-test', full_name: 'Lins', id_ubs: 'ubs-test' as number | string | null },
      inventoryReloadKey: 0,
    } as {
      user: { id: string; email: string } | null
      profile: { id: string; full_name: string; id_ubs: number | string | null } | null
      inventoryReloadKey: number
    },
  },
}))

vi.mock('@/lib/supabase', () => ({ supabase: mocks.supabase }))
vi.mock('../context/AuthContext', () => ({ useAuth: () => mocks.auth.value }))
vi.mock('../lib/brand', () => ({ getUnitLabel: () => 'UBS de teste' }))

const activeStock = [
  {
    id: 'stock-1',
    lote: 'LOTE-A',
    quantidade: 2,
    quantidade_minima: 5,
    data_vencimento: '2026-12-01',
    medicamentos: { nome: 'Medicamento fictício A', dosagem: '10mg', ativo: true },
  },
  {
    id: 'stock-2',
    lote: 'LOTE-B',
    quantidade: 20,
    quantidade_minima: 5,
    data_vencimento: '2026-12-01',
    medicamentos: { nome: 'Medicamento fictício B', dosagem: '20mg', ativo: true },
  },
  {
    id: 'stock-no-expiry',
    lote: 'LOTE-SEM-VALIDADE',
    quantidade: 20,
    quantidade_minima: 5,
    data_vencimento: null,
    medicamentos: { nome: 'Medicamento sem validade', dosagem: '1mg', ativo: true },
  },
  {
    id: 'stock-3',
    lote: 'LOTE-INATIVO',
    quantidade: 1,
    quantidade_minima: 5,
    data_vencimento: '2026-12-01',
    medicamentos: { nome: 'Medicamento inativo', dosagem: '5mg', ativo: false },
  },
  {
    id: 'stock-4',
    lote: 'LOTE-SEM-MEDICAMENTO',
    quantidade: 1,
    quantidade_minima: 5,
    data_vencimento: null,
    medicamentos: null,
  },
]

const movements = [{
  id: 'movement-1',
  tipo: 'entrada',
  quantidade: 4,
  created_at: '2026-11-26T12:00:00',
  estoque: { medicamentos: { nome: 'Medicamento fictício A', dosagem: '10mg' } },
}]

const configureSuccess = () => {
  mocks.supabase.from.mockImplementation((table: string) => (
    table === 'estoque'
      ? makeBuilder({ data: activeStock }).builder
      : makeBuilder({ data: movements }).builder
  ))
}

const kpiValue = (label: string) => {
  const heading = screen.getByText(label)
  const card = heading.closest('button') ?? heading.parentElement
  return card?.querySelector('p.mt-4')?.textContent
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.clearAllMocks()
})

beforeEach(() => {
  mocks.auth.value.user = { id: 'user-test', email: 'lin@example.test' }
  mocks.auth.value.profile = { id: 'profile-test', full_name: 'Lins', id_ubs: 'ubs-test' }
  mocks.auth.value.inventoryReloadKey = 0
})

describe('Dashboard', () => {
  it('carrega KPIs e ignora estoque inativo e sem medicamento', async () => {
    configureSuccess()
    render(<Dashboard />)
    await waitFor(() => expect(kpiValue('Total de Medicamentos')).toBe('3'))
    expect(kpiValue('Estoque Crítico')).toBe('1')
    expect(kpiValue('Próximos do Vencimento')).toBe('2')
    expect(screen.getAllByText(/Medicamento fictício A/).length).toBeGreaterThan(0)
    expect(screen.queryByText('Medicamento inativo')).toBeNull()
  })

  it('trata erro retornado ao consultar estoque', async () => {
    mocks.supabase.from.mockImplementation((table: string) => (
      table === 'estoque'
        ? makeBuilder({ data: [], error: { message: 'erro de estoque' } }).builder
        : makeBuilder({ data: movements }).builder
    ))
    render(<Dashboard />)
    await waitFor(() => expect(screen.getByRole('alert').textContent)
      .toContain('Não foi possível carregar'))
    expect(mocks.supabase.from).toHaveBeenCalledTimes(1)
  })

  it('trata erro retornado ao consultar movimentações', async () => {
    mocks.supabase.from.mockImplementation((table: string) => (
      table === 'estoque'
        ? makeBuilder({ data: activeStock }).builder
        : makeBuilder({ data: [], error: { message: 'erro de histórico' } }).builder
    ))
    render(<Dashboard />)
    await waitFor(() => expect(screen.getByRole('alert').textContent)
      .toContain('Não foi possível carregar'))
  })

  it('trata rejeição inesperada do builder', async () => {
    mocks.supabase.from.mockImplementation(() =>
      makeBuilder({ reject: () => new Error('falha de rede') }).builder,
    )
    render(<Dashboard />)
    await waitFor(() => expect(screen.getByRole('alert')).toBeTruthy())
  })

  it('trata respostas nulas de estoque e movimentações como listas vazias', async () => {
    mocks.supabase.from.mockImplementation(() => makeBuilder({ data: null }).builder)
    render(<Dashboard />)
    await waitFor(() => expect(kpiValue('Total de Medicamentos')).toBe('0'))
    expect(screen.getByText('Nenhuma movimentação encontrada.')).toBeTruthy()
  })

  it('não consulta histórico se o componente for desmontado antes da resposta do estoque', async () => {
    const stock = deferred<BuilderResponse<typeof activeStock>>()
    const tables: string[] = []
    mocks.supabase.from.mockImplementation((table: string) => {
      tables.push(table)
      return table === 'estoque'
        ? makeBuilder({ promise: stock.promise }).builder
        : makeBuilder({ data: movements }).builder
    })
    const view = render(<Dashboard />)
    view.unmount()
    await act(async () => {
      stock.resolve({ data: activeStock, error: null })
      await stock.promise
      await Promise.resolve()
    })
    expect(tables).toEqual(['estoque'])
  })

  it('não consulta quando o perfil não possui id_ubs', async () => {
    mocks.auth.value.profile = { id: 'profile-test', full_name: 'Lins', id_ubs: null }
    render(<Dashboard />)
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('não possui unidade'))
    expect(mocks.supabase.from).not.toHaveBeenCalled()
  })

  it('aguarda perfil ainda não carregado', () => {
    mocks.auth.value.profile = null
    render(<Dashboard />)
    expect(mocks.supabase.from).not.toHaveBeenCalled()
    expect(screen.getByText('Dashboard')).toBeTruthy()
  })

  it('não mostra erro para usuário ainda não autenticado', () => {
    mocks.auth.value.user = null
    mocks.auth.value.profile = null
    render(<Dashboard />)
    expect(screen.queryByRole('alert')).toBeNull()
    expect(mocks.supabase.from).not.toHaveBeenCalled()
  })

  it('mostra o placeholder de KPI enquanto o estoque carrega', () => {
    const stock = deferred<BuilderResponse<typeof activeStock>>()
    mocks.supabase.from.mockImplementation((table: string) => (
      table === 'estoque'
        ? makeBuilder({ promise: stock.promise }).builder
        : makeBuilder({ data: movements }).builder
    ))
    const { container } = render(<Dashboard />)
    expect(container.querySelectorAll('[aria-hidden="true"]').length).toBeGreaterThan(0)
  })

  it('abre modal crítico e fecha com Escape', async () => {
    configureSuccess()
    render(<Dashboard />)
    await waitFor(() => expect(kpiValue('Estoque Crítico')).toBe('1'))
    fireEvent.click(screen.getByText('Estoque Crítico').closest('button')!)
    expect(screen.getByRole('dialog', { name: 'Estoque Crítico' })).toBeTruthy()
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('fecha pelo botão superior e pelo botão inferior', async () => {
    configureSuccess()
    render(<Dashboard />)
    await waitFor(() => expect(kpiValue('Estoque Crítico')).toBe('1'))
    fireEvent.click(screen.getByText('Estoque Crítico').closest('button')!)
    fireEvent.click(screen.getAllByRole('button', { name: 'Fechar' })[0])
    expect(screen.queryByRole('dialog')).toBeNull()
    fireEvent.click(screen.getByText('Estoque Crítico').closest('button')!)
    fireEvent.click(screen.getAllByRole('button', { name: 'Fechar' })[1])
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('fecha com clique fora e permanece aberto ao clicar dentro', async () => {
    configureSuccess()
    render(<Dashboard />)
    await waitFor(() => expect(kpiValue('Estoque Crítico')).toBe('1'))
    fireEvent.click(screen.getByText('Estoque Crítico').closest('button')!)
    const dialog = screen.getByRole('dialog')
    fireEvent.click(dialog.querySelector('.w-full.max-w-2xl')!)
    expect(screen.getByRole('dialog')).toBeTruthy()
    fireEvent.click(dialog)
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('exibe item vencido no modal de vencimento', async () => {
    mocks.supabase.from.mockImplementation((table: string) => (
      table === 'estoque'
        ? makeBuilder({ data: [{
            id: 'expired',
            lote: 'LOTE-VENCIDO',
            quantidade: 1,
            quantidade_minima: 2,
            data_vencimento: '2020-01-01',
            medicamentos: { nome: 'Medicamento de teste vencido', dosagem: '1mg', ativo: true },
          }] }).builder
        : makeBuilder({ data: [] }).builder
    ))
    render(<Dashboard />)
    await waitFor(() => expect(kpiValue('Próximos do Vencimento')).toBe('1'))
    fireEvent.click(screen.getByText('Próximos do Vencimento').closest('button')!)
    expect(screen.getByText('Vencido')).toBeTruthy()
  })

  it('formata vencimento futuro como quantidade singular de dias', async () => {
    const tomorrow = new Date()
    tomorrow.setDate(tomorrow.getDate() + 1)
    const date = tomorrow.toISOString().slice(0, 10)
    mocks.supabase.from.mockImplementation((table: string) => (
      table === 'estoque'
        ? makeBuilder({ data: [{
            id: 'soon',
            lote: 'LOTE-AMANHÃ',
            quantidade: 10,
            quantidade_minima: 1,
            data_vencimento: date,
            medicamentos: { nome: 'Medicamento perto do vencimento', dosagem: '1mg', ativo: true },
          }] }).builder
        : makeBuilder({ data: [] }).builder
    ))
    render(<Dashboard />)
    await waitFor(() => expect(kpiValue('Próximos do Vencimento')).toBe('1'))
    fireEvent.click(screen.getByText('Próximos do Vencimento').closest('button')!)
    expect(screen.getByText('1 dia')).toBeTruthy()
  })

  it('exibe mensagem para lista de alertas vazia', async () => {
    mocks.supabase.from.mockImplementation((table: string) => (
      table === 'estoque'
        ? makeBuilder({ data: [{
            id: 'healthy',
            lote: 'LOTE-SAUDAVEL',
            quantidade: 10,
            quantidade_minima: 1,
            data_vencimento: '2035-01-01',
            medicamentos: { nome: 'Medicamento saudável', dosagem: '1mg', ativo: true },
          }] }).builder
        : makeBuilder({ data: [] }).builder
    ))
    render(<Dashboard />)
    await waitFor(() => expect(kpiValue('Estoque Crítico')).toBe('0'))
    fireEvent.click(screen.getByText('Estoque Crítico').closest('button')!)
    expect(screen.getByText('Nenhum item em estoque crítico.')).toBeTruthy()
  })

  it('recarrega dados quando inventoryReloadKey muda', async () => {
    configureSuccess()
    const view = render(<Dashboard />)
    await waitFor(() => expect(mocks.supabase.from).toHaveBeenCalledTimes(2))
    mocks.supabase.from.mockClear()
    mocks.auth.value.inventoryReloadKey = 1
    view.rerender(<Dashboard />)
    await waitFor(() => expect(mocks.supabase.from).toHaveBeenCalledTimes(2))
  })
})
