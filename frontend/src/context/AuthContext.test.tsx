// @vitest-environment jsdom

import '@testing-library/jest-dom/vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AuthProvider, useAuth } from './AuthContext'
import { deferred } from '../test/helpers'

const mocks = vi.hoisted(() => ({
  from: vi.fn(),
  getSession: vi.fn(),
  signInWithPassword: vi.fn(),
  signOut: vi.fn(),
  onAuthStateChange: vi.fn(),
  unsubscribe: vi.fn(),
}))

vi.mock('@/lib/supabase', () => ({
  supabase: {
    from: mocks.from,
    auth: {
      getSession: mocks.getSession,
      signInWithPassword: mocks.signInWithPassword,
      signOut: mocks.signOut,
      onAuthStateChange: mocks.onAuthStateChange,
    },
  },
}))

const profile = { id: 'user-1', full_name: 'Ana Teste', id_ubs: 1 }

function profileQuery(result: { data?: unknown; error?: unknown; reject?: unknown }) {
  const promise = result.reject !== undefined
    ? Promise.reject(result.reject)
    : Promise.resolve({ data: result.data ?? null, error: result.error ?? null })
  const builder: Record<string, unknown> = {
    then: (
      onFulfilled?: ((value: unknown) => unknown) | null,
      onRejected?: ((reason: unknown) => unknown) | null,
    ) => promise.then(onFulfilled ?? undefined, onRejected ?? undefined),
  }
  builder.select = () => builder
  builder.eq = () => builder
  builder.single = () => builder
  return builder
}

function SessionProbe() {
  const auth = useAuth()
  const [failure, setFailure] = useState('')
  return (
    <div>
      <p>{auth.user ? auth.user.email || 'email-vazio' : 'sem-usuario'}</p>
      <p>{auth.profile?.full_name ?? 'sem-perfil'}</p>
      <p>reload-{auth.inventoryReloadKey}</p>
      <p>{auth.sessionReady ? 'sessao-pronta' : 'sessao-carregando'}</p>
      <button type="button" onClick={() => auth.triggerInventoryReload()}>recarregar</button>
      <button
        type="button"
        onClick={() => {
          void auth.signIn('ana@example.test', 'senha-ficticia').catch(() => setFailure('login-falhou'))
        }}
      >
        entrar
      </button>
      <button
        type="button"
        onClick={() => {
          void auth.signOut().catch(() => setFailure('saida-falhou'))
        }}
      >
        sair
      </button>
      {failure && <p>{failure}</p>}
    </div>
  )
}

let authListener: ((event: string, session: { user?: { id: string; email?: string | null } } | null) => void) | null

beforeEach(() => {
  authListener = null
  vi.spyOn(console, 'error').mockImplementation(() => {})
  mocks.getSession.mockResolvedValue({ data: { session: null }, error: null })
  mocks.signInWithPassword.mockResolvedValue({ data: { user: null }, error: null })
  mocks.signOut.mockResolvedValue({ error: null })
  mocks.from.mockImplementation(() => profileQuery({ data: profile }))
  mocks.onAuthStateChange.mockImplementation((callback: typeof authListener) => {
    authListener = callback
    return { data: { subscription: { unsubscribe: mocks.unsubscribe } } }
  })
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.clearAllMocks()
})

describe('AuthContext', () => {
  it('exige o provider para usar o hook', () => {
    function Broken() {
      useAuth()
      return null
    }
    expect(() => render(<Broken />)).toThrow('useAuth must be used within AuthProvider')
  })

  it('permanece sem usuário quando não há sessão', async () => {
    render(<AuthProvider><SessionProbe /></AuthProvider>)
    expect(await screen.findByText('sem-usuario')).toBeInTheDocument()
    expect(screen.getByText('sem-perfil')).toBeInTheDocument()
    expect(screen.getByText('sessao-pronta')).toBeInTheDocument()
  })

  it('restaura a sessão e o perfil, inclusive com e-mail ausente', async () => {
    mocks.getSession.mockResolvedValue({
      data: { session: { user: { id: 'user-1', email: null } } },
      error: null,
    })
    render(<AuthProvider><SessionProbe /></AuthProvider>)
    expect(await screen.findByText('email-vazio')).toBeInTheDocument()
    expect(await screen.findByText('Ana Teste')).toBeInTheDocument()
  })

  it('registra falha ao iniciar a sessão e ao carregar o perfil', async () => {
    mocks.getSession.mockResolvedValueOnce({ data: { session: null }, error: { message: 'sessão' } })
    const first = render(<AuthProvider><SessionProbe /></AuthProvider>)
    await waitFor(() => expect(console.error).toHaveBeenCalled())
    first.unmount()

    mocks.getSession.mockResolvedValue({
      data: { session: { user: { id: 'user-1', email: 'ana@example.test' } } },
      error: null,
    })
    mocks.from.mockImplementation(() => profileQuery({ error: { message: 'perfil' } }))
    render(<AuthProvider><SessionProbe /></AuthProvider>)
    expect(await screen.findByText('ana@example.test')).toBeInTheDocument()
    expect(screen.getByText('sem-perfil')).toBeInTheDocument()
  })

  it('ignora sessão e erro que chegam depois do componente desmontar', async () => {
    const session = deferred<{ data: unknown; error: unknown }>()
    mocks.getSession.mockReturnValue(session.promise)
    const first = render(<AuthProvider><SessionProbe /></AuthProvider>)
    first.unmount()
    await act(async () => {
      session.resolve({
        data: { session: { user: { id: 'user-1', email: 'ana@example.test' } } },
        error: null,
      })
    })

    const failing = deferred<{ data: unknown; error: unknown }>()
    mocks.getSession.mockReturnValue(failing.promise)
    const second = render(<AuthProvider><SessionProbe /></AuthProvider>)
    second.unmount()
    await act(async () => {
      failing.reject(new Error('rede'))
    })
    expect(screen.queryByText('ana@example.test')).not.toBeInTheDocument()
  })

  it('atualiza a sessão pelo listener e limpa ao sair do provedor', async () => {
    const view = render(<AuthProvider><SessionProbe /></AuthProvider>)
    await screen.findByText('sem-usuario')

    act(() => {
      authListener?.('SIGNED_IN', { user: { id: 'user-1', email: 'ana@example.test' } })
    })
    expect(await screen.findByText('Ana Teste')).toBeInTheDocument()

    act(() => {
      authListener?.('SIGNED_OUT', null)
    })
    expect(screen.getByText('sem-usuario')).toBeInTheDocument()
    expect(screen.getByText('sem-perfil')).toBeInTheDocument()

    view.unmount()
    expect(mocks.unsubscribe).toHaveBeenCalled()
    act(() => {
      authListener?.('SIGNED_IN', { user: { id: 'user-2', email: 'outro@example.test' } })
    })
  })

  it('desmonta sem assinatura de autenticação', () => {
    mocks.onAuthStateChange.mockReturnValue({ data: undefined })
    const view = render(<AuthProvider><SessionProbe /></AuthProvider>)
    expect(() => view.unmount()).not.toThrow()
  })

  it('entra com sucesso, trata perfil vazio e credencial recusada', async () => {
    render(<AuthProvider><SessionProbe /></AuthProvider>)
    await screen.findByText('sem-usuario')

    mocks.signInWithPassword.mockResolvedValueOnce({
      data: { user: { id: 'user-1', email: 'ana@example.test' } },
      error: null,
    })
    screen.getByRole('button', { name: 'entrar' }).click()
    expect(await screen.findByText('Ana Teste')).toBeInTheDocument()

    mocks.signInWithPassword.mockResolvedValueOnce({ data: { user: null }, error: null })
    screen.getByRole('button', { name: 'entrar' }).click()

    mocks.signInWithPassword.mockResolvedValueOnce({
      data: { user: null },
      error: { message: 'credencial' },
    })
    screen.getByRole('button', { name: 'entrar' }).click()
    expect(await screen.findByText('login-falhou')).toBeInTheDocument()
  })

  it('limpa o perfil quando o identificador da sessão é vazio e quando a consulta rejeita', async () => {
    mocks.getSession.mockResolvedValue({
      data: { session: { user: { id: '', email: 'ana@example.test' } } },
      error: null,
    })
    const view = render(<AuthProvider><SessionProbe /></AuthProvider>)
    expect(await screen.findByText('ana@example.test')).toBeInTheDocument()
    expect(screen.getByText('sem-perfil')).toBeInTheDocument()
    view.unmount()

    mocks.getSession.mockResolvedValue({
      data: { session: { user: { id: 'user-1', email: 'ana@example.test' } } },
      error: null,
    })
    mocks.from.mockImplementation(() => profileQuery({ reject: new Error('offline') }))
    render(<AuthProvider><SessionProbe /></AuthProvider>)
    expect(await screen.findByText('sem-perfil')).toBeInTheDocument()
  })

  it('sai da sessão, preserva o usuário se a saída falhar e incrementa o recarregamento', async () => {
    mocks.getSession.mockResolvedValue({
      data: { session: { user: { id: 'user-1', email: 'ana@example.test' } } },
      error: null,
    })
    render(<AuthProvider><SessionProbe /></AuthProvider>)
    expect(await screen.findByText('Ana Teste')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'recarregar' }))
    expect(screen.getByText('reload-1')).toBeInTheDocument()

    screen.getByRole('button', { name: 'sair' }).click()
    expect(await screen.findByText('sem-usuario')).toBeInTheDocument()

    mocks.getSession.mockResolvedValue({ data: { session: null }, error: null })
    mocks.signInWithPassword.mockResolvedValue({
      data: { user: { id: 'user-1', email: 'ana@example.test' } },
      error: null,
    })
    screen.getByRole('button', { name: 'entrar' }).click()
    expect(await screen.findByText('Ana Teste')).toBeInTheDocument()

    mocks.signOut.mockResolvedValueOnce({ error: { message: 'rede' } })
    screen.getByRole('button', { name: 'sair' }).click()
    expect(await screen.findByText('saida-falhou')).toBeInTheDocument()
    expect(screen.getByText('ana@example.test')).toBeInTheDocument()

    mocks.signOut.mockRejectedValueOnce(new Error('offline'))
    screen.getByRole('button', { name: 'sair' }).click()
    await waitFor(() => expect(console.error).toHaveBeenCalled())
    expect(screen.getByText('ana@example.test')).toBeInTheDocument()
  })
})
