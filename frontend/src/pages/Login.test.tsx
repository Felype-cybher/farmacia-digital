// @vitest-environment jsdom

import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Login from './Login'
import { deferred } from '../test/helpers'

const mocks = vi.hoisted(() => ({
  signIn: vi.fn(),
  theme: { isDark: false, toggleTheme: vi.fn() },
}))

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({ signIn: mocks.signIn }),
}))

vi.mock('../context/ThemeContext.context', () => ({
  useTheme: () => mocks.theme,
}))

function renderLogin() {
  return render(
    <MemoryRouter initialEntries={['/login']}>
      <Routes>
        <Route path="/" element={<p>inicio</p>} />
        <Route path="/login" element={<Login />} />
        <Route path="/app" element={<p>painel</p>} />
      </Routes>
    </MemoryRouter>,
  )
}

beforeEach(() => {
  mocks.theme.isDark = false
  mocks.signIn.mockReset()
  mocks.theme.toggleTheme.mockReset()
})

afterEach(() => {
  cleanup()
})

describe('Login', () => {
  it('entra no painel quando a autenticação é aceita', async () => {
    mocks.signIn.mockResolvedValue(undefined)
    renderLogin()

    fireEvent.change(screen.getByLabelText('E-mail'), { target: { value: 'ana@example.test' } })
    fireEvent.change(screen.getByLabelText('Senha'), { target: { value: 'senha-ficticia' } })
    fireEvent.click(screen.getByRole('button', { name: 'Entrar' }))

    expect(await screen.findByText('painel')).toBeInTheDocument()
    expect(mocks.signIn).toHaveBeenCalledWith('ana@example.test', 'senha-ficticia')
  })

  it('mostra a validação e o erro quando o login é recusado ou interrompido', async () => {
    const pending = deferred<void>()
    mocks.signIn.mockReturnValueOnce(pending.promise)
    renderLogin()

    fireEvent.change(screen.getByLabelText('E-mail'), { target: { value: 'ana@example.test' } })
    fireEvent.change(screen.getByLabelText('Senha'), { target: { value: 'senha-ficticia' } })
    fireEvent.click(screen.getByRole('button', { name: 'Entrar' }))

    expect(screen.getByRole('button', { name: 'Validando...' })).toBeDisabled()
    pending.reject(new Error('credencial'))
    expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível fazer login. Verifique suas credenciais.')
    expect(screen.getByRole('button', { name: 'Entrar' })).toBeEnabled()

    mocks.signIn.mockRejectedValueOnce(new Error('rede'))
    fireEvent.click(screen.getByRole('button', { name: 'Entrar' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Entrar' })).toBeEnabled())
    expect(screen.getByRole('alert')).toBeInTheDocument()
  })

  it('volta para o início e alterna o tema claro ou escuro', () => {
    const view = renderLogin()
    fireEvent.click(screen.getByRole('button', { name: 'Voltar' }))
    expect(screen.getByText('inicio')).toBeInTheDocument()
    view.unmount()

    mocks.theme.isDark = true
    const dark = renderLogin()
    fireEvent.click(screen.getByRole('button', { name: 'Ativar modo claro' }))
    expect(mocks.theme.toggleTheme).toHaveBeenCalledTimes(1)
    dark.unmount()

    mocks.theme.isDark = false
    renderLogin()
    fireEvent.click(screen.getByRole('button', { name: 'Ativar modo escuro' }))
    expect(mocks.theme.toggleTheme).toHaveBeenCalledTimes(2)
  })
})
