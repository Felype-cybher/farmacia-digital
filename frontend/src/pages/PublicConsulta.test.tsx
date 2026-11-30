// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import PublicConsulta from './PublicConsulta'
import { makeBuilder } from '../test/helpers'

const mocks = vi.hoisted(() => ({
  supabase: { from: vi.fn() },
  navigate: vi.fn(),
  toggleTheme: vi.fn(),
  theme: { isDark: false },
}))

vi.mock('../lib/supabase', () => ({ supabase: mocks.supabase }))
vi.mock('react-router-dom', () => ({ useNavigate: () => mocks.navigate }))
vi.mock('../context/ThemeContext.context', () => ({
  useTheme: () => ({ isDark: mocks.theme.isDark, toggleTheme: mocks.toggleTheme }),
}))

const publicStock = [
  {
    quantidade: 4,
    medicamentos: { nome: 'Paracetamol', dosagem: '500 mg', tipo: 'Comprimido', ativo: true },
    ubs: { nome_ubs: 'UBS Central', endereco: 'Rua de Teste, 10' },
  },
  {
    quantidade: 5,
    medicamentos: { nome: 'Paracetamol', dosagem: '500 mg', tipo: 'Comprimido', ativo: true },
    ubs: { nome_ubs: 'UBS Norte', endereco: 'Avenida Fictícia, 20' },
  },
  {
    quantidade: 2,
    medicamentos: { nome: 'Paracetamol', dosagem: '500 mg', tipo: 'Comprimido', ativo: true },
    ubs: { nome_ubs: 'UBS Central', endereco: 'Endereço duplicado' },
  },
  {
    quantidade: '0',
    medicamentos: { nome: 'Xarope Teste', dosagem: '100 ml', tipo: 'Xarope', ativo: true },
    ubs: { nome_ubs: 'UBS Leste', endereco: null },
  },
  {
    quantidade: 3,
    medicamentos: { nome: null, dosagem: '5 mg', tipo: null, ativo: true },
    ubs: { nome_ubs: 'UBS Sul', endereco: null },
  },
  {
    quantidade: 10,
    medicamentos: { nome: 'Item inativo', dosagem: '10 mg', tipo: 'Comprimido', ativo: false },
    ubs: { nome_ubs: 'UBS Central', endereco: null },
  },
  { quantidade: 1, medicamentos: null, ubs: null },
  {
    quantidade: 1,
    medicamentos: { nome: null, dosagem: null, tipo: 'Sem nome', ativo: true },
    ubs: null,
  },
]

const configureStock = (data: unknown, error: unknown = null) => {
  mocks.supabase.from.mockImplementation(() => makeBuilder({ data, error }).builder)
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.clearAllMocks()
  mocks.theme.isDark = false
})

describe('PublicConsulta', () => {
  it('carrega, filtra relações inválidas, agrupa medicamentos e deduplica UBS', async () => {
    configureStock(publicStock)
    render(<PublicConsulta />)

    await screen.findByText('Paracetamol')
    expect(screen.getByText('3 medicamentos cadastrados')).toBeTruthy()
    expect(screen.getAllByText('Disponível').length).toBeGreaterThan(0)
    expect(screen.getByText('Em falta temporária')).toBeTruthy()
    expect(screen.getByText('Medicamento sem nome')).toBeTruthy()
    expect(screen.queryByText('Item inativo')).toBeNull()
    expect(screen.queryByText('Sem nome')).toBeNull()

    expect(screen.getByRole('button', { name: 'Ver endereço de UBS Central' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Ver endereço de UBS Norte' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Ver endereço de UBS Sul' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Ver endereço de UBS Central' }))
    expect(screen.getByText('Rua de Teste, 10')).toBeTruthy()
    expect(screen.queryByText('Endereço duplicado')).toBeNull()
    expect(screen.getByText('Cadastrado em:')).toBeTruthy()
    fireEvent.blur(screen.getByRole('button', { name: 'Ver endereço de UBS Central' }))
    expect(screen.queryByText('Rua de Teste, 10')).toBeNull()
  })

  it('busca por nome, dosagem e tipo, e limpa o filtro', async () => {
    configureStock(publicStock)
    render(<PublicConsulta />)
    const search = screen.getByPlaceholderText('Buscar por nome ou dosagem...')
    await screen.findByText('Paracetamol')

    fireEvent.change(search, { target: { value: '  paracetamol ' } })
    expect(screen.getByText(/1 resultado para/).textContent).toContain('paracetamol')
    expect(screen.queryByText('Xarope Teste')).toBeNull()

    fireEvent.change(search, { target: { value: '100 ML' } })
    expect(screen.getByText('Xarope Teste')).toBeTruthy()
    expect(screen.queryByText('Paracetamol')).toBeNull()

    fireEvent.change(search, { target: { value: 'xarope' } })
    expect(screen.getByText('Xarope Teste')).toBeTruthy()
    fireEvent.change(search, { target: { value: 'sem resultado' } })
    expect(screen.getByText(/Nenhum medicamento encontrado para/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Limpar busca' }))
    expect(screen.getByText('Paracetamol')).toBeTruthy()
  })

  it('mostra estado vazio para retorno nulo e para lista sem resultados ativos', async () => {
    configureStock(null)
    const view = render(<PublicConsulta />)
    expect(await screen.findByText('Nenhum medicamento cadastrado no momento.')).toBeTruthy()
    view.unmount()

    configureStock([
      { quantidade: 1, medicamentos: null, ubs: null },
      {
        quantidade: 1,
        medicamentos: { nome: 'Desativado', dosagem: '1 mg', tipo: 'Cápsula', ativo: false },
        ubs: null,
      },
    ])
    render(<PublicConsulta />)
    expect(await screen.findByText('Nenhum medicamento cadastrado no momento.')).toBeTruthy()
  })

  it.each([
    ['erro retornado pelo Supabase', () => configureStock([], new Error('falha de consulta'))],
    ['promise rejeitada', () => mocks.supabase.from.mockReturnValue(
      makeBuilder({ reject: () => new Error('falha de rede') }).builder,
    )],
  ])('mostra erro recuperável quando a consulta pública tem %s', async (_label, configure) => {
    configure()
    render(<PublicConsulta />)
    expect((await screen.findByRole('alert')).textContent)
      .toContain('Não foi possível carregar os medicamentos. Tente novamente.')
    expect(screen.queryByText('Nenhum medicamento cadastrado no momento.')).toBeNull()
  })

  it('exibe paginação de dez resultados e carrega o restante', async () => {
    const manyRows = Array.from({ length: 12 }, (_, index) => ({
      quantidade: index + 1,
      medicamentos: {
        nome: `Medicamento ${String(index + 1).padStart(2, '0')}`,
        dosagem: '1 mg',
        tipo: 'Comprimido',
        ativo: true,
      },
      ubs: null,
    }))
    configureStock(manyRows)
    render(<PublicConsulta />)
    await screen.findByText('Medicamento 01')
    expect(screen.getByText('12 medicamentos cadastrados')).toBeTruthy()
    expect(screen.queryByText('Medicamento 11')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Ver mais medicamentos (2 restantes)' }))
    expect(screen.getByText('Medicamento 11')).toBeTruthy()
    expect(screen.getByText('Medicamento 12')).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Ver mais medicamentos/ })).toBeNull()
  })

  it('volta para a página inicial pelo botão do cabeçalho', async () => {
    configureStock([])
    render(<PublicConsulta />)
    await screen.findByText('Nenhum medicamento cadastrado no momento.')
    fireEvent.click(screen.getByRole('button', { name: 'Voltar' }))
    expect(mocks.navigate).toHaveBeenCalledWith('/')
  })

  it('reflete o tema escuro no controle e delega a alternância', async () => {
    mocks.theme.isDark = true
    configureStock([])
    render(<PublicConsulta />)
    await screen.findByText('Nenhum medicamento cadastrado no momento.')
    fireEvent.click(screen.getByRole('button', { name: 'Ativar modo claro' }))
    expect(mocks.toggleTheme).toHaveBeenCalledOnce()
  })

  it('singulariza o restante quando falta apenas um resultado na paginação', async () => {
    const rows = Array.from({ length: 11 }, (_, index) => ({
      quantidade: 1,
      medicamentos: {
        nome: `Item singular ${index + 1}`,
        dosagem: '1 mg',
        tipo: 'Comprimido',
        ativo: true,
      },
      ubs: null,
    }))
    configureStock(rows)
    render(<PublicConsulta />)
    await screen.findByText('Item singular 1')
    fireEvent.click(screen.getByRole('button', { name: 'Ver mais medicamentos (1 restante)' }))
    expect(screen.getByText('Item singular 11')).toBeTruthy()
  })

  it('envia voto e campos opcionais normalizados e confirma sucesso', async () => {
    configureStock([])
    const insert = vi.fn().mockResolvedValue({ error: null })
    mocks.supabase.from.mockImplementation((table: string) => (
      table === 'feedbacks' ? { insert } : makeBuilder({ data: [] }).builder
    ))
    render(<PublicConsulta />)
    await screen.findByText('Nenhum medicamento cadastrado no momento.')
    fireEvent.click(screen.getByRole('button', { name: 'Sim' }))
    fireEvent.change(screen.getByLabelText('Seu nome (opcional)'), {
      target: { value: '  Usuária fictícia  ' },
    })
    fireEvent.change(screen.getByLabelText('Deixe seu comentário ou sugestão'), {
      target: { value: '  Comentário de teste  ' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Enviar Avaliação' }))

    expect(await screen.findByText('Obrigado pela sua avaliação!')).toBeTruthy()
    expect(insert).toHaveBeenCalledWith({
      util: true,
      nome: 'Usuária fictícia',
      comentario: 'Comentário de teste',
    })
  })

  it('mantém o formulário e permite nova tentativa após rejeição de feedback', async () => {
    configureStock([])
    const insert = vi.fn()
      .mockRejectedValueOnce(new Error('sem conexão'))
      .mockResolvedValueOnce({ error: null })
    mocks.supabase.from.mockImplementation((table: string) => (
      table === 'feedbacks' ? { insert } : makeBuilder({ data: [] }).builder
    ))
    render(<PublicConsulta />)
    await screen.findByText('Nenhum medicamento cadastrado no momento.')
    fireEvent.click(screen.getByRole('button', { name: 'Não' }))
    fireEvent.click(screen.getByRole('button', { name: 'Enviar Avaliação' }))

    expect((await screen.findByRole('alert')).textContent)
      .toContain('Não foi possível enviar sua avaliação. Tente novamente.')
    expect(screen.getByRole('button', { name: 'Enviar Avaliação' }).hasAttribute('disabled')).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: 'Enviar Avaliação' }))
    expect(await screen.findByText('Obrigado pela sua avaliação!')).toBeTruthy()
    expect(insert).toHaveBeenCalledTimes(2)
  })

  it('apresenta erro Supabase de feedback e mantém o voto selecionável', async () => {
    configureStock([])
    const insert = vi.fn().mockResolvedValue({ error: new Error('rejeitado pelo banco') })
    mocks.supabase.from.mockImplementation((table: string) => (
      table === 'feedbacks' ? { insert } : makeBuilder({ data: [] }).builder
    ))
    render(<PublicConsulta />)
    await screen.findByText('Nenhum medicamento cadastrado no momento.')
    fireEvent.click(screen.getByRole('button', { name: 'Sim' }))
    fireEvent.click(screen.getByRole('button', { name: 'Enviar Avaliação' }))
    expect((await screen.findByRole('alert')).textContent)
      .toContain('Não foi possível enviar sua avaliação. Tente novamente.')
    expect(screen.getByRole('button', { name: 'Não' })).toBeTruthy()
  })

  it('limpa o carregamento se a consulta for rejeitada após desmontar', async () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    let rejectQuery!: (reason: Error) => void
    const pending = new Promise((_, reject) => { rejectQuery = reject })
    mocks.supabase.from.mockReturnValue(makeBuilder({ promise: pending as Promise<never> }).builder)
    const view = render(<PublicConsulta />)

    view.unmount()

    await act(async () => {
      rejectQuery(new Error('cancelada'))
      await Promise.resolve()
    })

    expect(consoleSpy).not.toHaveBeenCalled()
    expect(screen.queryByRole('alert')).toBeNull()
    consoleSpy.mockRestore()
  })
})