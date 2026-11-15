"use client"

import { useEffect, useRef, useState } from "react"
import { clearProfessorSession, validateCurrentAdminAccess } from "@/lib/store"
import { createClient } from "@/lib/supabase/client"
import { ProfessorLogin } from "@/components/professor-login"
import { AdminDashboard } from "@/components/admin-dashboard"

export function AdminShell() {
  const [authed, setAuthed] = useState<boolean | null>(null)
  const loginVersionRef = useRef(0)

  useEffect(() => {
    let active = true
    let timerId: number | null = null
    const supabase = createClient()

    async function verify(knownUser?: any) {
      const versionAtStart = loginVersionRef.current
      const res = await validateCurrentAdminAccess(knownUser)
      if (!active || loginVersionRef.current !== versionAtStart) return
      setAuthed(res.valid)
    }
    verify()

    // Defer async checks outside onAuthStateChange to avoid deadlocking GoTrueClient's Navigator Lock
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event: string, authSession: any) => {
      if (!active) return
      if (authSession?.user?.user_metadata?.type === "student") {
        clearProfessorSession()
        setAuthed(false)
        return
      }
      if (event === "USER_UPDATED" || event === "SIGNED_IN") {
        if (timerId !== null) window.clearTimeout(timerId)
        timerId = window.setTimeout(() => {
          verify(authSession?.user ?? null)
        }, 0)
      }
    })

    return () => {
      active = false
      if (timerId !== null) window.clearTimeout(timerId)
      subscription.unsubscribe()
    }
  }, [])

  // Avoid flash on SSR
  if (authed === null) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="h-8 w-8 rounded-full border-4 border-primary border-t-transparent animate-spin" />
      </div>
    )
  }

  if (!authed) {
    return (
      <ProfessorLogin
        onLogin={() => {
          loginVersionRef.current += 1
          setAuthed(true)
        }}
      />
    )
  }

  return (
    <AdminDashboard
      onLogout={() => {
        loginVersionRef.current += 1
        setAuthed(false)
      }}
    />
  )
}
