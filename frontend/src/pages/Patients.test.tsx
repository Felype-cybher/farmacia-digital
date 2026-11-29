// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Patients from './Patients'
import { deferred, makeBuilder, type BuilderResponse } from '../test/helpers'

const mocks = vi.hoisted(() => ({
  supabase: { from: vi.fn() },
  auth: {
    value: {
      profile: { id: 'profile-test', full_name: 'Lins', id_ubs: 'ubs-test' as number | string | null },
    } as {
      profile: { id: string; full_name: string; id_ubs: number | string | null } | null
    },
  },
  toast: { error: vi.fn(), success: vi.fn() },
}))

vi.mock('../lib/supabase', () => ({ supabase: mocks.supabase }))
vi.mock('../context/AuthContext', () => ({ useAuth: () => mocks.auth.value }))
vi.mock('react-hot-toast', () => ({
  default: Object.assign(vi.fn(), mocks.toast),
}))

const patientHistory = [
  {
    id: 'withdrawal-1',
    created_at: '2026-11-26T12:00:00',
    quantidade: 2,
    nome_destino: 'Paciente fictício A',
    cpf_paciente: '000.000.000-01',
    estoque: { medicamentos: { nome: 'Medicamento fictício A', dosagem: '10mg' } },
  },
  {
    id: 'withdrawal-2',
    created_at: '2026-11-25T12:00:00',
    quantidade: 1,
    nome_destino: 'Paciente fictício A',
    cpf_paciente: '000.000.000-01',
    estoque: { medicamentos: { nome: 'Medicamento fictício B', dosagem: '20mg' } },
  },
  {
    id: 'withdrawal-3',
    created_at: '2026-11-24T12:00:00',
    quantidade: 1,
    nome_destino: 'Paciente fictício B',
    cpf_paciente: '000.000.000-02',
    estoque: { medicamentos: { nome: 'Medicamento fictício C', dosagem: '5mg' } },
  },
]

const advanceSearch = async () => {
  await act(async () => {
    vi.advanceTimersByTime(300)
    await Promise.resolve()
  })
}

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.clearAllMocks()
})

beforeEach(() => {
  mocks.auth.value.profile = { id: 'profile-test', full_name: 'Lins', id_ubs: 'ubs-test' }
})

describe('Patients', () => {
  it('associa o campo de busca ao label', () => {
    render(<Patients />)
    expect(screen.getByLabelText('Buscar paciente por nome ou CPF')).toBeTruthy()
  })

  it('busca e agrupa retiradas pelo CPF', async () => {
    mocks.supabase.from.mockImplementation(() => makeBuilder({ data: patientHistory }).builder)
    render(<Patients />)
    fireEvent.change(screen.getByLabelText('Buscar paciente por nome ou CPF'), {
      target: { value: 'Paciente' },
    })
    await waitFor(() => expect(screen.getAllByText('Paciente fictício A').length).toBeGreaterThan(0))
    expect(screen.getByText('2 retiradas')).toBeTruthy()
    expect(screen.getByText('1 retirada')).toBeTruthy()
    expect(mocks.supabase.from).toHaveBeenCalledWith('historico')
  })

  it('aplica filtro ILIKE e sanitiza caracteres especiais', async () => {
    const { builder, calls } = makeBuilder({ data: [] })
    mocks.supabase.from.mockImplementation(() => builder)
    render(<Patients />)
    fireEvent.change(screen.getByLabelText('Buscar paciente por nome ou CPF'), {
      target: { value: 'A%B_C, "D"\\E' },
    })
    await waitFor(() => expect(calls.or?.length).toBe(1))
    expect(calls.or?.[0][0]).toBe(
      'nome_destino.ilike."%ABC DE%",cpf_paciente.ilike."%ABC DE%"',
    )
    expect(calls.eq).toContainEqual(['id_ubs', 'ubs-test'])
    expect(calls.not).toContainEqual(['cpf_paciente', 'is', null])
  })

  it('aguarda 300 ms e várias digitações disparam uma consulta', async () => {
    vi.useFakeTimers()
    mocks.supabase.from.mockImplementation(() => makeBuilder({ data: [] }).builder)
    render(<Patients />)
    const input = screen.getByLabelText('Buscar paciente por nome ou CPF')
    fireEvent.change(input, { target: { value: 'P' } })
    fireEvent.change(input, { target: { value: 'Pa' } })
    fireEvent.change(input, { target: { value: 'Paciente' } })
    await act(async () => { vi.advanceTimersByTime(299) })
    expect(mocks.supabase.from).not.toHaveBeenCalled()
    await advanceSearch()
    expect(mocks.supabase.from).toHaveBeenCalledTimes(1)
  })

  it('não consulta texto só com espaços', async () => {
    vi.useFakeTimers()
    render(<Patients />)
    fireEvent.change(screen.getByLabelText('Buscar paciente por nome ou CPF'), {
      target: { value: '   ' },
    })
    await advanceSearch()
    expect(mocks.supabase.from).not.toHaveBeenCalled()
  })

  it('não consulta se não houver id_ubs', async () => {
    vi.useFakeTimers()
    mocks.auth.value.profile = { id: 'profile-test', full_name: 'Lins', id_ubs: null }
    render(<Patients />)
    fireEvent.change(screen.getByLabelText('Buscar paciente por nome ou CPF'), {
      target: { value: 'Paciente' },
    })
    await advanceSearch()
    expect(mocks.supabase.from).not.toHaveBeenCalled()
  })

  it('apresenta estado vazio quando não encontra pacientes', async () => {
    mocks.supabase.from.mockImplementation(() => makeBuilder({ data: [] }).builder)
    render(<Patients />)
    fireEvent.change(screen.getByLabelText('Buscar paciente por nome ou CPF'), {
      target: { value: 'Paciente ausente' },
    })
    await waitFor(() => expect(screen.getByText('Nenhum paciente encontrado.')).toBeTruthy())
  })

  it('permite trocar paciente selecionado e limpar a busca', async () => {
    mocks.supabase.from.mockImplementation(() => makeBuilder({ data: patientHistory }).builder)
    render(<Patients />)
    const input = screen.getByLabelText('Buscar paciente por nome ou CPF')
    fireEvent.change(input, { target: { value: 'Paciente' } })
    await waitFor(() => expect(screen.getAllByText('Paciente fictício B').length).toBeGreaterThan(0))
    fireEvent.click(screen.getAllByText('Paciente fictício B')[0].closest('button')!)
    expect(screen.getByText('CPF: 000.000.000-02')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Limpar busca' }))
    expect((input as HTMLInputElement).value).toBe('')
    expect(screen.getByText('Digite um nome ou CPF para buscar.')).toBeTruthy()
  })

  it('falha na busca atual mostra toast e limpa a lista', async () => {
    mocks.supabase.from
      .mockImplementationOnce(() => makeBuilder({ data: patientHistory }).builder)
      .mockImplementationOnce(() => makeBuilder({ error: { message: 'falha' } }).builder)
    render(<Patients />)
    const input = screen.getByLabelText('Buscar paciente por nome ou CPF')
    fireEvent.change(input, { target: { value: 'Paciente' } })
    await waitFor(() => expect(screen.getAllByText('Paciente fictício A').length).toBeGreaterThan(0))
    fireEvent.change(input, { target: { value: 'Outra busca' } })
    await waitFor(() => expect(mocks.toast.error).toHaveBeenCalledWith(
      'Erro ao buscar histórico de pacientes.',
    ))
    expect(screen.queryByText('Paciente fictício A')).toBeNull()
  })

  it('trata rejeição inesperada na busca atual', async () => {
    mocks.supabase.from.mockImplementation(() =>
      makeBuilder({ reject: () => new Error('falha de rede') }).builder,
    )
    render(<Patients />)
    fireEvent.change(screen.getByLabelText('Buscar paciente por nome ou CPF'), {
      target: { value: 'Paciente' },
    })
    await waitFor(() => expect(mocks.toast.error).toHaveBeenCalledWith(
      'Erro ao buscar histórico de pacientes.',
    ))
  })

  it('resposta antiga que chega por último não sobrescreve a nova', async () => {
    vi.useFakeTimers()
    const oldResponse = deferred<BuilderResponse<typeof patientHistory>>()
    const newResponse = deferred<BuilderResponse<typeof patientHistory>>()
    mocks.supabase.from
      .mockImplementationOnce(() => makeBuilder({ promise: oldResponse.promise }).builder)
      .mockImplementationOnce(() => makeBuilder({ promise: newResponse.promise }).builder)
    render(<Patients />)
    const input = screen.getByLabelText('Buscar paciente por nome ou CPF')
    fireEvent.change(input, { target: { value: 'antiga' } })
    await advanceSearch()
    fireEvent.change(input, { target: { value: 'nova' } })
    await advanceSearch()
    await act(async () => newResponse.resolve({ data: [patientHistory[2]], error: null }))
    expect(screen.getAllByText('Paciente fictício B').length).toBeGreaterThan(0)
    await act(async () => oldResponse.resolve({ data: [patientHistory[0]], error: null }))
    expect(screen.queryByText('Paciente fictício A')).toBeNull()
  })

  it('ignora erro de busca antiga após uma busca nova', async () => {
    vi.useFakeTimers()
    const oldResponse = deferred<BuilderResponse<typeof patientHistory>>()
    const newResponse = deferred<BuilderResponse<typeof patientHistory>>()
    mocks.supabase.from
      .mockImplementationOnce(() => makeBuilder({ promise: oldResponse.promise }).builder)
      .mockImplementationOnce(() => makeBuilder({ promise: newResponse.promise }).builder)
    render(<Patients />)
    const input = screen.getByLabelText('Buscar paciente por nome ou CPF')
    fireEvent.change(input, { target: { value: 'antiga' } })
    await advanceSearch()
    fireEvent.change(input, { target: { value: 'nova' } })
    await advanceSearch()
    await act(async () => newResponse.resolve({ data: [], error: null }))
    await act(async () => oldResponse.resolve({
      data: null,
      error: { message: 'erro antigo' },
    }))
    expect(mocks.toast.error).not.toHaveBeenCalled()
  })
})
