"use client"

import { useState } from "react"
import { BookOpen, Eye, EyeOff, Lock, Mail, LogIn, ArrowLeft, KeyRound, CheckCircle2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { createClient } from "@/lib/supabase/client"
import { saveProfessorSession, clearProfessorSession, MASTER_CREDENTIALS, ensureProfessorSync, getProfessorByEmail } from "@/lib/store"

interface Props {
  onLogin: () => void
  onBack?: () => void
}

export function ProfessorLogin({ onLogin, onBack }: Props) {
  const [isForgot, setIsForgot] = useState(false)
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [showPassword, setShowPassword] = useState(false)
  const [error, setError] = useState("")
  const [message, setMessage] = useState("")
  const [loading, setLoading] = useState(false)
  const supabase = createClient()

  function reset() {
    setError("")
    setMessage("")
    setIsForgot(false)
  }

  async function handleForgotPassword(e: React.FormEvent) {
    e.preventDefault()
    setError("")
    setMessage("")
    if (!email.trim()) { setError("Informe o e-mail."); return }
    setLoading(true)
    try {
      const { error: err } = await supabase.auth.resetPasswordForEmail(email.trim(), {
        redirectTo: `${window.location.origin}/reset-password`
      })
      if (err) throw err
      setMessage("E-mail de recuperação enviado! Verifique sua caixa de entrada.")
    } catch (err: any) {
      setError(err.message || "Erro ao enviar e-mail.")
    } finally {
      setLoading(false)
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError("")
    setMessage("")
    setLoading(true)
    try {
      const normalizedEmail = email.toLowerCase().trim()
      const isHardcodedMaster = normalizedEmail === MASTER_CREDENTIALS.email || normalizedEmail === "professor@ibad.com"

      if (isHardcodedMaster && password === MASTER_CREDENTIALS.password) {
        await supabase.auth.signOut({ scope: "local" }).catch(() => {})
        const dbProfile = await getProfessorByEmail(normalizedEmail)
        const finalAvatar = dbProfile?.avatar_url || null
        saveProfessorSession("master", "master", finalAvatar)
        onLogin()
        return
      }

      const { data, error: signInError } = await supabase.auth.signInWithPassword({ email: normalizedEmail, password })
      if (signInError) throw signInError
      if (data.session) {
        if (data.user.user_metadata?.type === "student") {
          clearProfessorSession()
          await supabase.auth.signOut({ scope: "local" }).catch(() => {})
          throw new Error("Acesso negado. Alunos não têm permissão para acessar o painel administrativo.")
        }

        const metaType = data.user.user_metadata?.type
        const fallbackRole =
          metaType === "master" || metaType === "professor" || metaType === "secretary"
            ? metaType
            : undefined
        const authRole = data.user.user_metadata?.role || fallbackRole
        let finalRole = authRole
        let finalId = data.user.id
        let finalAvatar = null

        const dbProfile = data.user.email ? await getProfessorByEmail(data.user.email) : null
        if (dbProfile) {
          finalId = dbProfile.id
          finalRole = dbProfile.role
          finalAvatar = dbProfile?.avatar_url || null
        } else {
          const { data: studentRow } = await supabase
            .from("students")
            .select("id")
            .eq("auth_user_id", data.user.id)
            .maybeSingle()

          if (studentRow) {
            clearProfessorSession()
            await supabase.auth.signOut()
            throw new Error("Acesso negado. Esta área é restrita a professores e administração.")
          }
        }

        if (finalRole !== "master" && finalRole !== "professor" && finalRole !== "secretary") {
          clearProfessorSession()
          await supabase.auth.signOut()
          throw new Error("Acesso negado. Esta área é restrita a professores e secretários.")
        }

        saveProfessorSession(finalId, finalRole, finalAvatar)
        if (data.user.email) {
          await ensureProfessorSync(data.user.email, data.user.id)
        }
        onLogin()
      }
    } catch (err: any) {
      setError(err.message || "Ocorreu um erro na autenticação.")
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="w-full max-w-sm mx-auto">
      <div className="text-center mb-10 group">
        <div className="inline-flex items-center justify-center w-24 h-24 mb-6 rounded-full relative overflow-hidden shadow-xl border border-white/5 transition-transform duration-500 group-hover:scale-105">
          <div className="absolute inset-0 bg-gradient-to-br from-accent/20 to-transparent opacity-0 group-hover:opacity-100 transition-opacity z-20" />
          <img src="/ieteo-logo.jpg" alt="IETEO" className="w-full h-full object-cover relative z-10" />
        </div>
        <h1 className="text-2xl font-extrabold text-foreground tracking-tight leading-tight">Painel do Professor</h1>
        <p className="text-accent text-xs font-bold uppercase tracking-widest mt-2">Instituto de Ensino Teológico</p>
        <div className="h-1 w-8 bg-accent mx-auto mt-4 rounded-full" />
      </div>

      <div className="bg-card border border-border rounded-2xl p-6 shadow-sm">
        {/* Forgot Password */}
        {isForgot ? (
          <form onSubmit={handleForgotPassword} className="flex flex-col gap-4">
            <div className="text-center">
              <div className="inline-flex items-center justify-center w-10 h-10 rounded-full bg-accent/10 mb-2">
                <KeyRound className="h-5 w-5 text-accent" />
              </div>
              <h2 className="font-semibold text-foreground">Recuperar Senha</h2>
              <p className="text-xs text-muted-foreground mt-1">Enviaremos um link de recuperação para seu e-mail</p>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="forgot-email" className="text-sm font-medium">E-mail</Label>
              <div className="relative">
                <Mail className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground pointer-events-none" />
                <Input id="forgot-email" type="email" placeholder="professor@ibad.com" value={email} onChange={e => setEmail(e.target.value)} className="pl-9" required autoFocus />
              </div>
            </div>
            {error && <p className="text-sm text-destructive bg-destructive/10 rounded-lg px-3 py-2">{error}</p>}
            {message && <p className="text-sm text-green-600 bg-green-50 rounded-lg px-3 py-2 flex items-center gap-2"><CheckCircle2 className="h-4 w-4 shrink-0" />{message}</p>}
            <Button type="submit" className="w-full font-semibold" disabled={loading}>
              {loading ? "Enviando..." : "Enviar link de recuperação"}
            </Button>
            <button type="button" onClick={reset} className="text-sm text-primary hover:underline text-center transition-all">← Voltar ao login</button>
          </form>
        ) : (
          <form onSubmit={handleSubmit} className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="prof-email" className="text-sm font-medium">E-mail</Label>
              <div className="relative">
                <Mail className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground pointer-events-none" />
                <Input id="prof-email" type="email" placeholder="professor@ieteo.com" value={email} onChange={e => setEmail(e.target.value)} className="pl-9" required autoFocus />
              </div>
            </div>
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between">
                <Label htmlFor="prof-password" className="text-sm font-medium">Senha</Label>
                <button type="button" onClick={() => { setIsForgot(true); setError(""); setMessage("") }} className="text-xs text-primary hover:underline transition-colors">
                  Esqueci minha senha
                </button>
              </div>
              <div className="relative">
                <Lock className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground pointer-events-none" />
                <Input id="prof-password" type={showPassword ? "text" : "password"} placeholder="••••••••" value={password} onChange={e => setPassword(e.target.value)} className="pl-9 pr-10" required />
                <button type="button" onClick={() => setShowPassword(p => !p)} className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors" aria-label={showPassword ? "Ocultar senha" : "Mostrar senha"}>
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>
            {error && <p className="text-sm text-destructive bg-destructive/10 rounded-lg px-3 py-2">{error}</p>}
            {message && <p className="text-sm text-green-600 bg-green-50 rounded-lg px-3 py-2">{message}</p>}
            <Button type="submit" className="w-full mt-2 font-semibold" disabled={loading}>
              {loading ? "Processando..." : <><LogIn className="w-4 h-4 mr-2" /> Entrar</>}
            </Button>
          </form>
        )}
      </div>

      <p className="text-center text-xs text-muted-foreground mt-6 mb-4">Acesso exclusivo para professores e coordenadores</p>
      {onBack && (
        <div className="text-center">
          <button type="button" onClick={onBack} className="text-sm font-medium text-primary hover:underline inline-flex items-center gap-1 transition-colors">
            ← Voltar
          </button>
        </div>
      )}
    </div>
  )
}
