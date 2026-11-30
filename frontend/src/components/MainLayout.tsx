import { useCallback, useEffect, useRef, useState } from 'react'
import {
  Home, Box, Activity, BarChart3, UserCircle, LogOut, Users,
  Menu, X, Bell, AlertTriangle, Clock, Check, Moon, Sun,
} from 'lucide-react'
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { supabase } from '../lib/supabase'
import { useTheme } from '../context/ThemeContext.context'
import logo from '../assets/logo.png'
import { APP_NAME, getUnitLabel } from '../lib/brand'

const navigation = [
  { label: 'Dashboard', path: '/app', icon: Home },
  { label: 'Estoque', path: '/app/inventory', icon: Box },
  { label: 'Movimentações', path: '/app/transactions', icon: Activity },
  { label: 'Pacientes', path: '/app/patients', icon: Users },
  { label: 'Relatórios', path: '/app/reports', icon: BarChart3 },
]

type AlertKind = 'critical' | 'expiring'

interface NotificationItem {
  key: string
  estoqueId: string
  kind: AlertKind
  medicamentoNome: string
  quantidade: number
  quantidade_minima: number
  data_vencimento: string | null
  daysToExpiry: number | null
}

interface StockAlertRow {
  id: string | number
  quantidade: number
  quantidade_minima: number
  data_vencimento: string | null
  medicamentos: { nome?: string | null } | null
}

function expiryDays(date: string) {
  return Math.ceil((new Date(date).getTime() - Date.now()) / 86400000)
}

function collectNotifications(rows: StockAlertRow[], readKeys: Set<string>): NotificationItem[] {
  const items: NotificationItem[] = []

  for (const item of rows) {
    if (!item?.medicamentos) continue
    const estoqueId = String(item.id)
    const medicamentoNome = item.medicamentos.nome ?? ''

    if (item.quantidade <= item.quantidade_minima && !readKeys.has(`${estoqueId}:critical`)) {
      items.push({
        key: `${estoqueId}:critical`,
        estoqueId,
        kind: 'critical',
        medicamentoNome,
        quantidade: item.quantidade,
        quantidade_minima: item.quantidade_minima,
        data_vencimento: item.data_vencimento,
        daysToExpiry: null,
      })
    }

    if (!item.data_vencimento) continue
    const days = expiryDays(item.data_vencimento)
    if (days <= 30 && !readKeys.has(`${estoqueId}:expiring`)) {
      items.push({
        key: `${estoqueId}:expiring`,
        estoqueId,
        kind: 'expiring',
        medicamentoNome,
        quantidade: item.quantidade,
        quantidade_minima: item.quantidade_minima,
        data_vencimento: item.data_vencimento,
        daysToExpiry: days,
      })
    }
  }

  return items
}

function expiryLabel(item: NotificationItem) {
  if (item.kind === 'critical') return `Estoque Crítico: ${item.quantidade} un.`
  const days = item.daysToExpiry ?? 0
  if (days <= 0) return 'Lote vencido'
  return `Vence em ${days} dia${days !== 1 ? 's' : ''}`
}

function SidebarContent({
  unitLabel,
  profileName,
  email,
  onClose,
  onSignOut,
}: {
  unitLabel: string
  profileName: string | undefined
  email: string | undefined
  onClose: () => void
  onSignOut: () => void
}) {
  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between border-b border-slate-100 px-6 py-5 dark:border-slate-700">
        <div>
          <div className="flex items-center gap-3">
            <img src={logo} alt={`Logo ${APP_NAME}`} className="h-10 w-10 object-contain" />
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.25em] text-blue-600 dark:text-blue-400">
                {APP_NAME}
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                {unitLabel}
              </p>
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="rounded-xl p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-700 dark:hover:text-slate-300 md:hidden"
          aria-label="Fechar menu"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      <nav className="flex-1 space-y-1 px-3 py-5">
        {navigation.map((item) => {
          const Icon = item.icon
          return (
            <NavLink
              key={item.path}
              to={item.path}
              end={item.path === '/app'}
              className={({ isActive }) =>
                `flex items-center gap-3 rounded-2xl px-4 py-3 text-sm font-medium transition-all duration-150 ${isActive
                  ? 'bg-blue-600 text-white shadow-sm shadow-blue-200'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-700 dark:hover:text-white'
                }`
              }
            >
              <Icon className="h-[18px] w-[18px] shrink-0" />
              {item.label}
            </NavLink>
          )
        })}
      </nav>

      <div className="border-t border-slate-100 px-4 py-4 dark:border-slate-700">
        <div className="flex items-center gap-3 rounded-2xl bg-slate-50 px-3 py-3 dark:bg-slate-700/60">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-blue-100 text-blue-600 dark:bg-blue-900/50 dark:text-blue-400">
            <UserCircle className="h-5 w-5" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium text-slate-900 dark:text-slate-100">
              {profileName}
            </p>
            <p className="truncate text-xs text-slate-500 dark:text-slate-400">{email}</p>
          </div>
          <button
            type="button"
            onClick={onSignOut}
            title="Sair"
            className="shrink-0 rounded-xl p-1.5 text-slate-400 transition hover:bg-red-50 hover:text-red-500 dark:hover:bg-red-900/30 dark:hover:text-red-400"
            aria-label="Sair"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  )
}

function BellMenu({
  size,
  menuRef,
  open,
  onToggle,
  notifications,
  notificationCount,
  markingRead,
  markingAllRead,
  notifError,
  onMarkAllRead,
  onItemClick,
  onMarkRead,
  onSeeAll,
}: {
  size: 'sm' | 'md'
  menuRef: React.RefObject<HTMLDivElement | null>
  open: boolean
  onToggle: () => void
  notifications: NotificationItem[]
  notificationCount: number
  markingRead: string | null
  markingAllRead: boolean
  notifError: string | null
  onMarkAllRead: () => void
  onItemClick: () => void
  onMarkRead: (item: NotificationItem) => void
  onSeeAll: () => void
}) {
  return (
    <div ref={menuRef} className="relative">
      <button
        type="button"
        aria-label="Notificações"
        onClick={onToggle}
        className="relative rounded-xl p-2 text-slate-500 transition-all hover:bg-slate-100 hover:scale-110 hover:text-slate-700 dark:text-slate-400 dark:hover:bg-slate-700 dark:hover:text-slate-200"
      >
        <Bell className={size === 'sm' ? 'h-4 w-4' : 'h-5 w-5'} />
        {notificationCount > 0 && (
          <span
            className={`absolute -right-0.5 -top-0.5 flex items-center justify-center rounded-full bg-red-500 font-bold leading-none text-white ${size === 'sm'
              ? 'h-3.5 w-3.5 text-[9px]'
              : 'h-4 w-4 text-[10px]'
              }`}
          >
            {notificationCount > 9 ? '9+' : notificationCount}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 top-full z-50 mt-2 w-80 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl dark:border-slate-700 dark:bg-slate-800">
          <div className="border-b border-slate-100 px-4 py-3 dark:border-slate-700">
            <div className="flex items-center justify-between gap-2">
              <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">Notificações</p>
              {notificationCount > 0 && (
                <span className="shrink-0 rounded-full bg-red-50 px-2 py-0.5 text-xs font-medium text-red-600 dark:bg-red-900/30 dark:text-red-400">
                  {notificationCount} alerta{notificationCount !== 1 ? 's' : ''}
                </span>
              )}
            </div>
            {notificationCount > 0 && (
              <button
                type="button"
                onClick={onMarkAllRead}
                disabled={markingAllRead}
                className="mt-2 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 transition hover:border-green-200 hover:bg-green-50 hover:text-green-700 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-600 dark:bg-slate-700 dark:text-slate-300 dark:hover:border-green-700 dark:hover:bg-green-900/30 dark:hover:text-green-400"
              >
                {markingAllRead ? 'Marcando...' : 'Marcar todas como lidas'}
              </button>
            )}
          </div>

          <div className="max-h-80 overflow-y-auto">
            {notifError && (
              <p role="alert" className="px-4 py-3 text-center text-sm text-red-600 dark:text-red-400">
                {notifError}
              </p>
            )}
            {!notifError && notifications.length === 0 ? (
              <div className="flex flex-col items-center justify-center gap-2 py-10 text-center">
                <Bell className="h-7 w-7 text-slate-200 dark:text-slate-600" />
                <p className="text-sm font-medium text-slate-500 dark:text-slate-400">
                  Nenhum alerta no momento
                </p>
                <p className="text-xs text-slate-400 dark:text-slate-500">
                  Tudo certo com o estoque da UBS.
                </p>
              </div>
            ) : notifications.length > 0 ? (
              <ul className="divide-y divide-slate-100 dark:divide-slate-700">
                {notifications.map(item => (
                  <li
                    key={item.key}
                    className="flex items-start gap-3 px-4 py-3 transition-colors hover:bg-slate-50 dark:hover:bg-slate-700/50"
                  >
                    <div className="mt-0.5 shrink-0">
                      {item.kind === 'critical' ? (
                        <AlertTriangle className="h-4 w-4 text-red-500" />
                      ) : (
                        <Clock className="h-4 w-4 text-orange-500" />
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={onItemClick}
                      className="min-w-0 flex-1 text-left"
                    >
                      <p className="truncate text-sm font-medium text-slate-900 dark:text-slate-100">
                        {item.medicamentoNome}
                      </p>
                      <p className={`mt-0.5 text-xs ${item.kind === 'critical' ? 'text-red-500' : 'text-orange-500'}`}>
                        {expiryLabel(item)}
                      </p>
                    </button>

                    <button
                      type="button"
                      title="Marcar como lida"
                      onClick={(event) => {
                        event.stopPropagation()
                        onMarkRead(item)
                      }}
                      disabled={markingRead === item.key || markingAllRead}
                      className="shrink-0 rounded-full border border-slate-200 bg-slate-100 p-1.5 text-slate-500 transition hover:border-green-200 hover:bg-green-100 hover:text-green-600 disabled:opacity-40 dark:border-slate-600 dark:bg-slate-700 dark:text-slate-400 dark:hover:border-green-700 dark:hover:bg-green-900/30 dark:hover:text-green-400"
                      aria-label="Marcar como lida"
                    >
                      <Check className="h-3.5 w-3.5" />
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>

          {notifications.length > 0 && (
            <div className="border-t border-slate-100 px-4 py-2.5 dark:border-slate-700">
              <button
                type="button"
                onClick={onSeeAll}
                className="text-xs font-medium text-blue-600 transition hover:text-blue-700 dark:text-blue-400 dark:hover:text-blue-300"
              >
                Ver todos no Estoque →
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

function MainLayout() {
  const { user, profile, signOut } = useAuth()
  const location = useLocation()
  const navigate = useNavigate()
  const { isDark, toggleTheme } = useTheme()

  const [drawerOpen, setDrawerOpen] = useState(false)
  const [notifications, setNotifications] = useState<NotificationItem[]>([])
  const [notifOpen, setNotifOpen] = useState(false)
  const [markingRead, setMarkingRead] = useState<string | null>(null)
  const [markingAllRead, setMarkingAllRead] = useState(false)
  const [signOutError, setSignOutError] = useState<string | null>(null)
  const [notifError, setNotifError] = useState<string | null>(null)
  const [trackedPath, setTrackedPath] = useState(location.pathname)
  const drawerRef = useRef<HTMLDivElement>(null)
  const notifRef = useRef<HTMLDivElement>(null)
  const mobileNotifRef = useRef<HTMLDivElement>(null)
  const notificationsRequestId = useRef(0)

  if (trackedPath !== location.pathname) {
    setTrackedPath(location.pathname)
    setDrawerOpen(false)
    setNotifOpen(false)
  }

  const handleSignOut = useCallback(async () => {
    setSignOutError(null)
    try {
      await signOut()
      void navigate('/')
    } catch (error) {
      console.error('Falha ao sair:', error)
      setSignOutError('Não foi possível encerrar a sessão.')
    }
  }, [navigate, signOut])

  const closeDrawer = useCallback(() => setDrawerOpen(false), [])
  const toggleNotifications = useCallback(() => setNotifOpen(prev => !prev), [])
  const openInventory = useCallback(() => {
    setNotifOpen(false)
    void navigate('/app/inventory')
  }, [navigate])

  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      setDrawerOpen(false)
      setNotifOpen(false)
    }
    document.addEventListener('keydown', handleKey)
    return () => document.removeEventListener('keydown', handleKey)
  }, [])

  useEffect(() => {
    document.body.style.overflow = drawerOpen ? 'hidden' : ''
    return () => { document.body.style.overflow = '' }
  }, [drawerOpen])

  useEffect(() => {
    const handleClick = (event: MouseEvent) => {
      const target = event.target as Node
      const insideDesktop = notifRef.current?.contains(target)
      const insideMobile = mobileNotifRef.current?.contains(target)
      if (!insideDesktop && !insideMobile) setNotifOpen(false)
    }
    document.addEventListener('mousedown', handleClick)
    return () => document.removeEventListener('mousedown', handleClick)
  }, [])

  const fetchNotifications = useCallback(async () => {
    const requestId = ++notificationsRequestId.current
    const idUbs = profile?.id_ubs
    const userId = user?.id
    if (!idUbs || !userId) {
      setNotifications([])
      setNotifError(null)
      return
    }

    try {
      const { data: readData, error: readError } = await supabase
        .from('notificacoes_lidas')
        .select('estoque_id, kind')
        .eq('user_id', userId)

      if (requestId !== notificationsRequestId.current) return
      if (readError) throw readError

      const readKeys = new Set(
        (readData ?? []).map(row => `${String(row.estoque_id)}:${row.kind}`),
      )

      const { data, error } = await supabase
        .from('estoque')
        .select('id, quantidade, quantidade_minima, data_vencimento, medicamentos(nome, ativo)')
        .eq('id_ubs', idUbs)
        .eq('medicamentos.ativo', true)

      if (requestId !== notificationsRequestId.current) return
      if (error) throw error

      setNotifications(collectNotifications((data ?? []) as StockAlertRow[], readKeys))
      setNotifError(null)
    } catch (error) {
      if (requestId !== notificationsRequestId.current) return
      console.error('Falha ao carregar as notificações.', error)
      setNotifications([])
      setNotifError('Não foi possível carregar as notificações.')
    }
  }, [profile?.id_ubs, user?.id])

  useEffect(() => {
    let cancelled = false
    queueMicrotask(() => {
      if (!cancelled) void fetchNotifications()
    })
    return () => {
      cancelled = true
      notificationsRequestId.current += 1
    }
  }, [fetchNotifications])

  const handleMarkRead = async (item: NotificationItem) => {
    if (!user?.id || markingAllRead) return
    setMarkingRead(item.key)
    setNotifError(null)

    try {
      const { error } = await supabase.from('notificacoes_lidas').insert({
        user_id: user.id,
        estoque_id: item.estoqueId,
        kind: item.kind,
      })
      if (error) throw error
      setNotifications(prev => prev.filter(entry => entry.key !== item.key))
    } catch (error) {
      console.error('Falha ao marcar a notificação como lida.', error)
      setNotifError('Não foi possível marcar a notificação como lida.')
    } finally {
      setMarkingRead(null)
    }
  }

  const handleMarkAllRead = async () => {
    if (!user?.id || notifications.length === 0 || markingAllRead) return
    setMarkingAllRead(true)
    setNotifError(null)

    try {
      const rows = notifications.map(item => ({
        user_id: user.id,
        estoque_id: item.estoqueId,
        kind: item.kind,
      }))
      const { error } = await supabase.from('notificacoes_lidas').insert(rows)
      if (error) throw error
      setNotifications([])
    } catch (error) {
      console.error('Falha ao marcar as notificações como lidas.', error)
      setNotifError('Não foi possível marcar as notificações como lidas.')
    } finally {
      setMarkingAllRead(false)
    }
  }

  const requestSignOut = () => { void handleSignOut() }
  const requestMarkAll = () => { void handleMarkAllRead() }
  const requestMarkRead = (item: NotificationItem) => { void handleMarkRead(item) }

  const notificationCount = notifications.length
  const unitLabel = getUnitLabel(profile?.id_ubs, {
    profileLoading: Boolean(user && !profile),
  })
  const profileName = profile?.full_name ?? user?.email
  const sidebarProps = {
    unitLabel,
    profileName,
    email: user?.email,
    onClose: closeDrawer,
    onSignOut: requestSignOut,
  }

  const handleBackdropClick = (event: React.MouseEvent) => {
    if (drawerRef.current && !drawerRef.current.contains(event.target as Node)) {
      setDrawerOpen(false)
    }
  }

  const currentPage = navigation.find(item =>
    item.path === '/app'
      ? location.pathname === '/app' || location.pathname === '/app/'
      : location.pathname.startsWith(item.path)
  )

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-900 dark:text-slate-100">
      <div className="flex min-h-screen">
        <aside className="hidden md:flex md:w-64 md:shrink-0 md:flex-col bg-white border-r border-slate-100 shadow-sm dark:bg-slate-800 dark:border-slate-700">
          <SidebarContent {...sidebarProps} />
        </aside>

        {drawerOpen && (
          <div
            className="fixed inset-0 z-40 flex md:hidden"
            onClick={handleBackdropClick}
          >
            <div className="absolute inset-0 bg-black/40 backdrop-blur-sm transition-opacity" aria-hidden="true" />
            <div
              ref={drawerRef}
              className="relative z-50 flex w-72 flex-col bg-white shadow-2xl animate-in slide-in-from-left duration-200 dark:bg-slate-800"
            >
              <SidebarContent {...sidebarProps} />
            </div>
          </div>
        )}

        <div className="flex min-w-0 flex-1 flex-col">
          <header className="sticky top-0 z-30 flex items-center justify-between border-b border-slate-100 bg-white/90 px-4 py-3 backdrop-blur-md md:hidden dark:border-slate-700 dark:bg-slate-800/90">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              className="rounded-xl p-2 text-slate-600 transition hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-700"
              aria-label="Abrir menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              {currentPage?.label ?? APP_NAME}
            </p>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={toggleTheme}
                aria-label={isDark ? 'Ativar modo claro' : 'Ativar modo escuro'}
                className="rounded-xl p-2 text-slate-500 transition hover:bg-slate-100 hover:text-slate-700 dark:text-slate-400 dark:hover:bg-slate-700 dark:hover:text-slate-200"
              >
                {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
              </button>
              <BellMenu
                size="sm"
                menuRef={mobileNotifRef}
                open={notifOpen}
                onToggle={toggleNotifications}
                notifications={notifications}
                notificationCount={notificationCount}
                markingRead={markingRead}
                markingAllRead={markingAllRead}
                notifError={notifError}
                onMarkAllRead={requestMarkAll}
                onItemClick={openInventory}
                onMarkRead={requestMarkRead}
                onSeeAll={openInventory}
              />
              <button
                type="button"
                onClick={requestSignOut}
                className="rounded-xl p-2 text-slate-400 transition hover:bg-red-50 hover:text-red-500 dark:hover:bg-red-900/30 dark:hover:text-red-400"
                aria-label="Sair"
              >
                <LogOut className="h-4 w-4" />
              </button>
            </div>
          </header>

          <header className="hidden md:flex items-center justify-between border-b border-slate-100 bg-white px-8 py-4 dark:border-slate-700 dark:bg-slate-800">
            <div>
              <p className="text-xs font-medium uppercase tracking-[0.25em] text-blue-500 dark:text-blue-400">
                Painel Principal
              </p>
              <h1 className="mt-0.5 text-lg font-semibold text-slate-900 dark:text-slate-100">
                {unitLabel}
              </h1>
            </div>
            <div className="flex items-center gap-4 text-sm text-slate-500 dark:text-slate-400">
              <button
                type="button"
                onClick={toggleTheme}
                aria-label={isDark ? 'Ativar modo claro' : 'Ativar modo escuro'}
                className="rounded-xl p-2 text-slate-500 transition hover:bg-slate-100 hover:text-slate-700 dark:text-slate-400 dark:hover:bg-slate-700 dark:hover:text-slate-200"
              >
                {isDark ? <Sun className="h-5 w-5" /> : <Moon className="h-5 w-5" />}
              </button>
              <BellMenu
                size="md"
                menuRef={notifRef}
                open={notifOpen}
                onToggle={toggleNotifications}
                notifications={notifications}
                notificationCount={notificationCount}
                markingRead={markingRead}
                markingAllRead={markingAllRead}
                notifError={notifError}
                onMarkAllRead={requestMarkAll}
                onItemClick={openInventory}
                onMarkRead={requestMarkRead}
                onSeeAll={openInventory}
              />
              <div className="flex items-center gap-2">
                <UserCircle className="h-4 w-4 text-blue-500 dark:text-blue-400" />
                <span>{profileName}</span>
              </div>
            </div>
          </header>

          <main className="flex-1 overflow-auto p-4 md:p-8">
            {signOutError && (
              <p role="alert" className="mb-4 rounded-2xl bg-red-50 px-4 py-2.5 text-sm text-red-600 dark:bg-red-900/30 dark:text-red-400">
                {signOutError}
              </p>
            )}
            <Outlet />
          </main>
        </div>
      </div>
    </div>
  )
}

export default MainLayout
