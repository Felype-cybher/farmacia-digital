import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { supabase } from '@/lib/supabase'
import type { Profile, UserProfile } from '../types'

interface AuthContextType {
  user: UserProfile | null
  profile: Profile | null
  signIn: (email: string, password: string) => Promise<void>
  signOut: () => Promise<void>
  triggerInventoryReload: () => void
  inventoryReloadKey: number
  sessionReady: boolean
}

const AuthContext = createContext<AuthContextType | undefined>(undefined)

interface AuthProviderProps {
  children: ReactNode
}

function toUserProfile(user: { id: string; email?: string | null }): UserProfile {
  return { id: user.id, email: user.email ?? '' }
}

export function AuthProvider({ children }: AuthProviderProps) {
  const [user, setUser] = useState<UserProfile | null>(null)
  const [profile, setProfile] = useState<Profile | null>(null)
  const [inventoryReloadKey, setInventoryReloadKey] = useState(0)
  const [sessionReady, setSessionReady] = useState(false)

  const triggerInventoryReload = useCallback(() => {
    setInventoryReloadKey(prev => prev + 1)
  }, [])

  const loadProfile = useCallback(async (userId: string | null) => {
    if (!userId) {
      setProfile(null)
      return
    }

    try {
      const { data, error } = await supabase
        .from('profiles')
        .select('id, full_name, id_ubs')
        .eq('id', userId)
        .single()

      if (error) throw error
      setProfile(data as Profile)
    } catch (error) {
      console.error('Falha ao carregar perfil:', error)
      setProfile(null)
    }
  }, [])

  const signIn = useCallback(async (email: string, password: string) => {
    try {
      const { data, error } = await supabase.auth.signInWithPassword({
        email,
        password,
      })
      if (error) throw error
      if (!data?.user) return

      setUser(toUserProfile(data.user))
      await loadProfile(data.user.id)
    } catch (error) {
      console.error('Falha ao fazer login:', error)
      throw error
    }
  }, [loadProfile])

  const signOut = useCallback(async () => {
    try {
      const { error } = await supabase.auth.signOut()
      if (error) throw error
      setUser(null)
      setProfile(null)
    } catch (error) {
      console.error('Falha ao sair:', error)
      throw error
    }
  }, [])

  useEffect(() => {
    let cancelled = false

    const initializeAuth = async () => {
      try {
        const { data, error } = await supabase.auth.getSession()
        if (cancelled) return
        if (error) throw error

        const currentUser = data.session?.user
        if (!currentUser) return

        setUser(toUserProfile(currentUser))
        await loadProfile(currentUser.id)
      } catch (error) {
        if (!cancelled) console.error('Falha ao iniciar a sessão.', error)
      } finally {
        if (!cancelled) setSessionReady(true)
      }
    }

    void initializeAuth()

    const { data: authListener } = supabase.auth.onAuthStateChange((_event, session) => {
      if (cancelled) return
      if (session?.user) {
        setUser(toUserProfile(session.user))
        void loadProfile(session.user.id)
        return
      }
      setUser(null)
      setProfile(null)
    })

    return () => {
      cancelled = true
      authListener?.subscription.unsubscribe()
    }
  }, [loadProfile])

  const value = useMemo(
    () => ({ user, profile, signIn, signOut, triggerInventoryReload, inventoryReloadKey, sessionReady }),
    [user, profile, signIn, signOut, triggerInventoryReload, inventoryReloadKey, sessionReady],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth() {
  const context = useContext(AuthContext)
  if (!context) {
    throw new Error('useAuth must be used within AuthProvider')
  }
  return context
}
