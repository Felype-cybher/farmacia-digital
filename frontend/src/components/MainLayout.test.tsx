// @vitest-environment jsdom

import '@testing-library/jest-dom/vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import MainLayout from './MainLayout'
import { APP_NAME } from '../lib/brand'
import { deferred } from '../test/helpers'

const mocks = vi.hoisted(() => ({
  auth: {
    user: { id: 'user-1', email: 'ana@example.test' },
    profile: { id: 'user-1', full_name: 'Ana Teste', id_ubs: 1 },
    signOut: vi.fn(),
  } as {
    user: { id?: string; email: string } | null
    profile: { id: string; full_name: string; id_ubs: number | string | null } | null
    signOut: ReturnType<typeof vi.fn>
  },
  theme: { isDark: false, toggleTheme: vi.fn() },
  from: vi.fn(),
}))

vi.mock('../context/AuthContext', () => ({ useAuth: () => mocks.auth }))
vi.mock('../context/ThemeContext.context', () => ({ useTheme: () => mocks.theme }))
vi.mock('../lib/supabase', () => ({ supabase: { from: mocks.from } }))

interface QueryResult {
  data?: unknown
  error?: unknown
  reject?: unknown
  promise?: Promise<{ data: unknown; error: unknown }>
}

function chain(result: QueryResult = {}) {
  const promise = result.promise
    ?? (result.reject !== undefined
      ? Promise.reject(result.reject)
      : Promise.resolve({ data: result.data ?? null, error: result.error ?? null }))
  const builder: Record<string, unknown> = {
    then: (
      onFulfilled?: ((value: unknown) => unknown) | null,
      onRejected?: ((reason: unknown) => unknown) | null,
    ) => promise.then(onFulfilled ?? undefined, onRejected ?? undefined),
  }
  for (const method of ['select', 'eq', 'order', 'single']) builder[method] = () => builder
  return builder
}

let reads: QueryResult[] = []
let stocks: QueryResult[] = []
let inserts: QueryResult[] = []

function installSupabase() {
  mocks.from.mockImplementation((table: string) => {
    if (table === 'notificacoes_lidas') {
      return {
        select: () => chain(reads.shift()),
        insert: () => chain(inserts.shift()),
      }
    }
    return chain(stocks.shift())
  })
}

function stockItem(overrides: Record<string, unknown> = {}) {
  return {
    id: 10,
    quantidade: 1,
    quantidade_minima: 5,
    data_vencimento: null,
    medicamentos: { nome: 'Medicamento fictício' },
    ...overrides,
  }
}

function layoutTree(path = '/app') {
  return (
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/" element={<p>inicio</p>} />
        <Route path="/app" element={<MainLayout />}>
          <Route index element={<p>dashboard</p>} />
          <Route path="inventory" element={<p>pagina-estoque</p>} />
          <Route path="*" element={<p>desconhecida</p>} />
        </Route>
      </Routes>
    </MemoryRouter>
  )
}

function renderLayout(path = '/app') {
  return render(layoutTree(path))
}

const openNotifications = () => {
  fireEvent.click(screen.getAllByRole('button', { name: 'Notificações' })[0])
}

beforeEach(() => {
  reads = []
  stocks = []
  inserts = []
  mocks.auth.user = { id: 'user-1', email: 'ana@example.test' }
  mocks.auth.profile = { id: 'user-1', full_name: 'Ana Teste', id_ubs: 1 }
  mocks.theme.isDark = false
  mocks.auth.signOut.mockReset()
  mocks.auth.signOut.mockResolvedValue(undefined)
  mocks.theme.toggleTheme.mockReset()
  installSupabase()
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  cleanup()
  document.body.style.overflow = ''
  vi.restoreAllMocks()
  vi.clearAllMocks()
})

describe('MainLayout', () => {
  it('mostra a unidade, o perfil e a navegação sem alertas', async () => {
    renderLayout()
    expect(await screen.findByRole('heading', { name: 'CAF - Central de Abastecimento Farmacêutico' })).toBeInTheDocument()
    expect(screen.getAllByText('Ana Teste').length).toBeGreaterThan(0)
    expect(screen.getAllByText('ana@example.test').length).toBeGreaterThan(0)
    expect(screen.getByText('dashboard')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Movimentações' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Pacientes' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Relatórios' })).toBeInTheDocument()

    openNotifications()
    expect(await screen.findAllByText('Nenhum alerta no momento')).not.toHaveLength(0)
    expect(screen.getAllByText('Tudo certo com o estoque da UBS.').length).toBeGreaterThan(0)

    fireEvent.click(screen.getAllByRole('button', { name: 'Ativar modo escuro' })[0])
    expect(mocks.theme.toggleTheme).toHaveBeenCalled()
  })

  it('usa o rótulo da unidade CAPS, o modo escuro e o título da página desconhecida', async () => {
    mocks.auth.profile = { id: 'user-1', full_name: 'Ana Teste', id_ubs: 2 }
    mocks.theme.isDark = true
    renderLayout('/app/desconhecida')
    expect(await screen.findByRole('heading', { name: 'CAPS - Centro de Atenção Psicossocial' })).toBeInTheDocument()
    expect(screen.getAllByText(APP_NAME).length).toBeGreaterThan(1)
    fireEvent.click(screen.getAllByRole('button', { name: 'Ativar modo claro' })[0])
    expect(mocks.theme.toggleTheme).toHaveBeenCalled()
  })

  it('não consulta alertas sem unidade ou sem usuário e usa o e-mail quando o perfil falta', async () => {
    mocks.auth.profile = null
    const view = renderLayout()
    expect(await screen.findByRole('heading', { name: 'Painel de Gestão' })).toBeInTheDocument()
    expect(screen.getAllByText('ana@example.test').length).toBeGreaterThan(0)
    expect(mocks.from).not.toHaveBeenCalled()
    view.unmount()

    mocks.auth.user = null
    mocks.auth.profile = { id: 'user-1', full_name: 'Ana Teste', id_ubs: '' }
    renderLayout()
    expect(await screen.findByRole('heading', { name: 'Painel de Gestão' })).toBeInTheDocument()
    expect(mocks.from).not.toHaveBeenCalled()
  })

  it('classifica estoque crítico, vencimento e leituras já registradas', async () => {
    const soon = new Date(Date.now() + 12 * 60 * 60 * 1000).toISOString()
    const inTwoDays = new Date(Date.now() + 36 * 60 * 60 * 1000).toISOString()
    const expired = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()
    const far = new Date(Date.now() + 40 * 86400000).toISOString()
    reads = [{
      data: [
        { estoque_id: 20, kind: 'critical' },
        { estoque_id: null, kind: 'expiring' },
      ],
    }]
    stocks = [{
      data: [
        stockItem({ id: 10, data_vencimento: soon }),
        stockItem({ id: 11, quantidade: 20, data_vencimento: inTwoDays, medicamentos: { nome: 'Medicamento distante' } }),
        stockItem({ id: 12, quantidade: 20, data_vencimento: expired, medicamentos: { nome: 'Medicamento vencido' } }),
        stockItem({ id: 13, quantidade: 20, data_vencimento: far, medicamentos: { nome: 'Medicamento futuro' } }),
        stockItem({ id: 14, quantidade: 20, medicamentos: { nome: 'Medicamento sem validade' } }),
        stockItem({ id: 15, medicamentos: null }),
        stockItem({ id: 16, medicamentos: { nome: null } }),
        stockItem({ id: 20, data_vencimento: soon, medicamentos: { nome: 'Medicamento lido' } }),
        null,
      ],
    }]

    renderLayout()
    openNotifications()
    expect(await screen.findAllByText('Estoque Crítico: 1 un.')).not.toHaveLength(0)
    expect(screen.getAllByText('Vence em 1 dia').length).toBeGreaterThan(0)
    expect(screen.getAllByText('Vence em 2 dias').length).toBeGreaterThan(0)
    expect(screen.getAllByText('Lote vencido').length).toBeGreaterThan(0)
    expect(screen.queryByText('Medicamento futuro')).not.toBeInTheDocument()
    expect(screen.queryByText('Medicamento sem validade')).not.toBeInTheDocument()
    expect(screen.getAllByText(/alertas/).length).toBeGreaterThan(0)
  })

  it('resume mais de nove alertas', async () => {
    stocks = [{
      data: Array.from({ length: 10 }, (_, index) => stockItem({
        id: index + 1,
        medicamentos: { nome: `Item ${index + 1}` },
      })),
    }]
    renderLayout()
    expect(await screen.findAllByText('9+')).not.toHaveLength(0)
    openNotifications()
    expect(screen.getAllByText('10 alertas').length).toBeGreaterThan(0)
  })

  it('trata lista nula como ausência de alertas e falhas de consulta', async () => {
    reads = [{ data: null }]
    stocks = [{ data: null }]
    let view = renderLayout()
    openNotifications()
    expect(await screen.findAllByText('Nenhum alerta no momento')).not.toHaveLength(0)
    view.unmount()

    reads = [{ error: { message: 'leitura' } }]
    view = renderLayout()
    openNotifications()
    expect(await screen.findAllByText('Não foi possível carregar as notificações.')).not.toHaveLength(0)
    view.unmount()

    reads = [{ data: [] }]
    stocks = [{ error: { message: 'estoque' } }]
    renderLayout()
    openNotifications()
    expect(await screen.findAllByText('Não foi possível carregar as notificações.')).not.toHaveLength(0)
  })

  it('ignora resposta antiga e rejeição da consulta', async () => {
    const firstRead = deferred<{ data: unknown; error: unknown }>()
    const secondRead = deferred<{ data: unknown; error: unknown }>()
    const firstStock = deferred<{ data: unknown; error: unknown }>()
    const secondStock = deferred<{ data: unknown; error: unknown }>()
    reads = [{ promise: firstRead.promise }, { promise: secondRead.promise }]
    stocks = [{ promise: firstStock.promise }, { promise: secondStock.promise }]
    const view = renderLayout()
    await act(async () => {
      await Promise.resolve()
    })
    await act(async () => {
      firstRead.resolve({ data: [], error: null })
    })
    mocks.auth.profile = { id: 'user-1', full_name: 'Ana Teste', id_ubs: 2 }
    await act(async () => {
      view.rerender(layoutTree())
    })
    await act(async () => {
      firstStock.resolve({ data: [stockItem({ medicamentos: { nome: 'Consulta antiga' } })], error: null })
      secondRead.resolve({ data: [], error: null })
      secondStock.resolve({ data: [stockItem({ medicamentos: { nome: 'Consulta nova' } })], error: null })
    })
    openNotifications()
    expect(await screen.findAllByText('Consulta nova')).not.toHaveLength(0)
    expect(screen.queryByText('Consulta antiga')).not.toBeInTheDocument()

    view.unmount()
    const rejected = deferred<{ data: unknown; error: unknown }>()
    reads = [{ promise: rejected.promise }]
    renderLayout()
    await act(async () => {
      rejected.reject(new Error('offline'))
    })
    openNotifications()
    expect(await screen.findAllByText('Não foi possível carregar as notificações.')).not.toHaveLength(0)
  })

  it('não consulta depois de desmontar e descarta leitura atrasada', async () => {
    const early = renderLayout()
    early.unmount()
    await act(async () => { await Promise.resolve() })
    expect(mocks.from).not.toHaveBeenCalled()

    const read = deferred<{ data: unknown; error: unknown }>()
    reads = [{ promise: read.promise }, { data: [] }]
    stocks = [{ data: [] }, { data: [stockItem({ medicamentos: { nome: 'Não deve aparecer' } })] }]
    const view = renderLayout()
    await act(async () => { await Promise.resolve() })
    mocks.auth.profile = { id: 'user-1', full_name: 'Ana Teste', id_ubs: 2 }
    await act(async () => { view.rerender(layoutTree()) })
    await act(async () => { read.resolve({ data: [], error: null }) })
    openNotifications()
    expect(await screen.findAllByText('Nenhum alerta no momento')).not.toHaveLength(0)
    expect(screen.queryByText('Não deve aparecer')).not.toBeInTheDocument()
    view.unmount()

    const failing = deferred<{ data: unknown; error: unknown }>()
    reads = [{ promise: failing.promise }]
    const late = renderLayout()
    await act(async () => { await Promise.resolve() })
    late.unmount()
    await act(async () => { failing.reject(new Error('tarde')) })
  })

  it('abre, fecha e navega pelo menu móvel', async () => {
    renderLayout()
    await screen.findByRole('heading', { name: /CAF/ })
    fireEvent.click(screen.getByRole('button', { name: 'Abrir menu' }))
    const drawer = document.querySelector('.w-72')
    expect(drawer).not.toBeNull()

    fireEvent.click(drawer as HTMLElement)
    expect(document.querySelector('.w-72')).not.toBeNull()

    fireEvent.keyDown(document, { key: 'Enter' })
    expect(document.querySelector('.w-72')).not.toBeNull()
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(document.querySelector('.w-72')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Abrir menu' }))
    fireEvent.click(document.querySelector('.bg-black\\/40') as HTMLElement)
    expect(document.querySelector('.w-72')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Abrir menu' }))
    const openDrawer = document.querySelector('.w-72') as HTMLElement
    fireEvent.click(within(openDrawer).getByRole('button', { name: 'Fechar menu' }))
    expect(document.querySelector('.w-72')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Abrir menu' }))
    fireEvent.click(within(document.querySelector('.w-72') as HTMLElement).getByRole('link', { name: 'Estoque' }))
    expect(await screen.findByText('pagina-estoque')).toBeInTheDocument()
    expect(document.querySelector('.w-72')).toBeNull()
    expect(document.body.style.overflow).toBe('')
  })

  it('marca uma notificação, marca todas e abre o estoque', async () => {
    const pending = deferred<{ data: unknown; error: unknown }>()
    stocks = [{ data: [stockItem(), stockItem({ id: 11, medicamentos: { nome: 'Segundo item' } })] }]
    inserts = [{ promise: pending.promise }, { data: null }]
    renderLayout()
    openNotifications()
    expect(await screen.findAllByText('Estoque Crítico: 1 un.')).not.toHaveLength(0)

    fireEvent.click(screen.getAllByRole('button', { name: 'Marcar como lida' })[0])
    expect(screen.getAllByRole('button', { name: 'Marcar como lida' })[0]).toBeDisabled()
    await act(async () => {
      pending.resolve({ data: null, error: null })
    })
    await waitFor(() => expect(screen.getAllByText('Estoque Crítico: 1 un.')).toHaveLength(2))

    fireEvent.click(screen.getAllByRole('button', { name: /Ver todos no Estoque/ })[0])
    expect(await screen.findByText('pagina-estoque')).toBeInTheDocument()
  })

  it('mantém os alertas quando a marcação individual ou geral falha', async () => {
    stocks = [{ data: [stockItem()] }]
    inserts = [{ error: { message: 'insert' } }, { error: { message: 'geral' } }, { reject: new Error('offline') }, { data: null }]
    renderLayout()
    openNotifications()
    expect(await screen.findAllByText('Medicamento fictício')).not.toHaveLength(0)

    fireEvent.click(screen.getAllByRole('button', { name: 'Marcar como lida' })[0])
    expect(await screen.findAllByText('Não foi possível marcar a notificação como lida.')).not.toHaveLength(0)
    expect(screen.getAllByText('Medicamento fictício').length).toBeGreaterThan(0)

    fireEvent.click(screen.getAllByRole('button', { name: 'Marcar todas como lidas' })[0])
    expect(await screen.findAllByText('Não foi possível marcar as notificações como lidas.')).not.toHaveLength(0)

    fireEvent.click(screen.getAllByRole('button', { name: 'Marcar todas como lidas' })[0])
    expect(await screen.findAllByText('Não foi possível marcar as notificações como lidas.')).not.toHaveLength(0)

    fireEvent.click(screen.getAllByRole('button', { name: 'Marcar todas como lidas' })[0])
    await waitFor(() => expect(screen.getAllByText('Nenhum alerta no momento').length).toBeGreaterThan(0))
  })

  it('fecha as notificações ao clicar fora ou pressionar Escape', async () => {
    renderLayout()
    await screen.findByRole('heading', { name: /CAF/ })
    openNotifications()
    expect(screen.getAllByText('Notificações').length).toBeGreaterThan(0)
    fireEvent.mouseDown(screen.getAllByText('Notificações')[0])
    expect(screen.getAllByText('Nenhum alerta no momento').length).toBeGreaterThan(0)
    fireEvent.mouseDown(document.body)
    await waitFor(() => expect(screen.queryByText('Nenhum alerta no momento')).not.toBeInTheDocument())

    openNotifications()
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByText('Nenhum alerta no momento')).not.toBeInTheDocument()
  })

  it('encerra a sessão e informa quando a saída falha', async () => {
    renderLayout()
    await screen.findByRole('heading', { name: /CAF/ })
    fireEvent.click(screen.getAllByRole('button', { name: 'Sair' })[0])
    expect(await screen.findByText('inicio')).toBeInTheDocument()

    mocks.auth.signOut.mockRejectedValueOnce(new Error('rede'))
    renderLayout()
    await screen.findByRole('heading', { name: /CAF/ })
    fireEvent.click(screen.getAllByRole('button', { name: 'Sair' })[0])
    expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível encerrar a sessão.')
    expect(screen.getByRole('heading', { name: /CAF/ })).toBeInTheDocument()
  })

  it('abre o estoque ao escolher um alerta', async () => {
    stocks = [{ data: [stockItem()] }]
    renderLayout()
    openNotifications()
    expect(await screen.findAllByText('Medicamento fictício')).not.toHaveLength(0)
    fireEvent.click(screen.getAllByRole('button', { name: /Medicamento fictício/ })[0])
    expect(await screen.findByText('pagina-estoque')).toBeInTheDocument()
  })
})
