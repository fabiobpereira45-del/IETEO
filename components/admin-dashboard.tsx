"use client"

import { useEffect, useState, useMemo, useCallback, useRef } from "react"
import {
  Users, FileText, BookOpen, Settings, BarChart3, Download, LogOut,
  Plus, Pencil, Trash2, Eye, EyeOff, Trophy, CheckCircle2, Link2, FileCheck,
  ShieldCheck, Loader2, DollarSign, MessageSquare, CalendarCheck, GraduationCap, XCircle, ArrowLeft, Building2, UserCircle, Briefcase, Send, PlaySquare, CalendarDays, KeyRound, Save,
  Menu, ChevronRight, Archive, ArchiveRestore, Sparkles, Calculator, Activity, MonitorPlay, BookCopy, MessageSquareQuote
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle,
} from "@/components/ui/dialog"
import {
  type Assessment, type StudentSubmission, type Question, type Discipline, type StudentGrade, type StudentProfile,
  getAssessments, updateAssessment, deleteAssessment,
  getSubmissions, deleteSubmission, updateSubmissionScore,
  getQuestions, getDisciplines, clearProfessorSession, MASTER_CREDENTIALS,
  getProfessorSession, getStudentGrades, saveStudentGrade, deleteStudentGrade, getStudents, updateProfessorAccount,
  saveProfessorSession, validateCurrentAdminAccess,
  type Semester, type StudyMaterial, type FinancialCharge, type ClassRoom, type ClassSchedule,
  POLOS, type Polo,
} from "@/lib/store"
import { printStudentPDF, printBlankAssessmentPDF, printCompiledSubmissionsPDF, printOverviewPDF, printAnswerKeyPDF, printSubmissionsTablePDF } from "@/lib/pdf"
import { ErrorBoundary } from "@/components/error-boundary"
import dynamic from "next/dynamic"
import { Sheet, SheetContent, SheetTrigger, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { ScrollArea } from "@/components/ui/scroll-area"
import { cn } from "@/lib/utils"
import { AvatarUpload } from "@/components/avatar-upload"
import { createClient } from "@/lib/supabase/client"

const LoadingFallback = () => (
  <div className="flex flex-col items-center justify-center p-20 min-h-[60vh]">
    <div className="relative">
      <div className="w-16 h-16 border-4 border-primary/20 border-t-primary rounded-full animate-spin"></div>
      <div className="absolute inset-0 flex items-center justify-center">
        <div className="w-8 h-8 premium-gradient rounded-lg animate-pulse" />
      </div>
    </div>
    <p className="mt-6 font-medium text-muted-foreground">Carregando módulo...</p>
  </div>
)

const QuestionBank = dynamic(() => import("@/components/question-bank").then(m => m.QuestionBank), { loading: LoadingFallback })
const AssessmentBuilder = dynamic(() => import("@/components/assessment-builder").then(m => m.AssessmentBuilder), { loading: LoadingFallback })
const ProfessorManager = dynamic(() => import("@/components/professor-manager").then(m => m.ProfessorManager), { loading: LoadingFallback })
const SemesterManager = dynamic(() => import("@/components/semester-manager").then(m => m.SemesterManager), { loading: LoadingFallback })
const StudyMaterialManager = dynamic(() => import("@/components/study-material-manager").then(m => m.StudyMaterialManager), { loading: LoadingFallback })
const FinancialConfig = dynamic(() => import("@/components/financial-config").then(m => m.FinancialConfig), { loading: LoadingFallback })
const FinancialDashboard = dynamic(() => import("@/components/financial-dashboard").then(m => m.FinancialDashboard), { loading: LoadingFallback })
const ProfessorChatView = dynamic(() => import("@/components/professor-chat-view").then(m => m.ProfessorChatView), { loading: LoadingFallback })
const AttendanceManager = dynamic(() => import("@/components/attendance-manager").then(m => m.AttendanceManager), { loading: LoadingFallback })
const ClassManager = dynamic(() => import("@/components/class-manager").then(m => m.ClassManager), { loading: LoadingFallback })
const StudentManager = dynamic(() => import("@/components/student-manager").then(m => m.StudentManager), { loading: LoadingFallback })
const ClassScheduleManager = dynamic(() => import("@/components/class-schedule-manager").then(m => m.ClassScheduleManager), { loading: LoadingFallback })
const GradesManager = dynamic(() => import("@/components/grades-manager").then(m => m.GradesManager), { loading: LoadingFallback })
const GradeConfig = dynamic(() => import("@/components/grade-config").then(m => m.GradeConfig), { loading: LoadingFallback })
const ChallengeManager = dynamic(() => import("@/components/admin/challenge-manager").then(m => m.ChallengeManager), { loading: LoadingFallback })
const InstitutionalManager = dynamic(() => import("@/components/institutional-manager").then(m => m.InstitutionalManager), { loading: LoadingFallback })
const EadManager = dynamic(() => import("./admin/ead-manager").then(m => m.EadManager), { loading: LoadingFallback })
const OverviewTab = dynamic(() => import("./admin/tabs/OverviewTab").then(m => m.OverviewTab), { loading: LoadingFallback })
const SubmissionsTab = dynamic(() => import("./admin/tabs/SubmissionsTab").then(m => m.SubmissionsTab), { loading: LoadingFallback })
const AssessmentsTab = dynamic(() => import("./admin/tabs/AssessmentsTab").then(m => m.AssessmentsTab), { loading: LoadingFallback })
const SettingsTab = dynamic(() => import("./admin/tabs/SettingsTab").then(m => m.SettingsTab), { loading: LoadingFallback })
const TestimonialsTab = dynamic(() => import("./admin/tabs/TestimonialsTab").then(m => m.TestimonialsTab), { loading: LoadingFallback })
const UsageDashboard = dynamic(() => import("@/components/usage-dashboard").then(m => m.UsageDashboard), { loading: LoadingFallback })
const BookManager = dynamic(() => import("@/components/admin/book-manager").then(m => m.BookManager), { loading: LoadingFallback })

// ─── Helpers ──────────────────────────────────────────────────────────────────

function formatDate(iso: string) {
  return new Date(iso).toLocaleString("pt-BR", {
    day: "2-digit", month: "2-digit", year: "numeric",
    hour: "2-digit", minute: "2-digit",
  })
}

function formatTime(s: number) {
  const m = Math.floor(s / 60)
  const sec = s % 60
  return `${m}m${sec.toString().padStart(2, "0")}s`
}

type Tab = "overview" | "students" | "grades" | "submissions" | "questions" | "assessments" | "challenges" | "professors" | "semesters" | "class_schedules" | "materials" | "financial" | "settings" | "chat" | "attendance" | "classes" | "institutional" | "testimonials" | "grade_config" | "usage_logs" | "ead" | "book_loans"

interface Props {
  onLogout: () => void
}

// ─── Main Dashboard ───────────────────────────────────────────────────────────

export function AdminDashboard({ onLogout }: Props) {
  const session = typeof window !== "undefined" ? getProfessorSession() : null
  const isMaster = session?.role === "master"
  const isSecretary = session?.role === "secretary"

  const [tab, setTab] = useState<Tab>("overview")
  const [loading, setLoading] = useState(false)
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false)

  // Polo filter: master can switch between polos, others see only theirs
  const [selectedPoloId, setSelectedPoloId] = useState<string>("all")
  const activePolo = selectedPoloId === "all" ? null : POLOS.find(p => p.id === selectedPoloId) ?? null

  const [username, setUsername] = useState("")
  const [userEmail, setUserEmail] = useState("")
  const supabase = createClient()

  // Improved refresh mechanism: individual tabs now manage their own fetching.
  // We provide this callback for backward compatibility and potential triggers.
  const refresh = useCallback(async (showLoading: boolean = true) => {
    // Logic moved to components
  }, [])

  async function handleLogout() {
    clearProfessorSession()
    await supabase.auth.signOut()
    onLogout()
  }

  const onLogoutRef = useRef(onLogout)
  onLogoutRef.current = onLogout

  useEffect(() => {
    let active = true
    let timerId: number | null = null

    async function fetchUser(knownUser?: any) {
      const check = await validateCurrentAdminAccess(knownUser)
      if (!active) return
      if (!check.valid) {
        clearProfessorSession()
        onLogoutRef.current()
        return
      }

      if (check.session?.professorId === "master") {
        setUsername(MASTER_CREDENTIALS.name)
        setUserEmail(MASTER_CREDENTIALS.email)
      } else if (check.user) {
        setUsername(check.user.user_metadata?.full_name || "Professor")
        setUserEmail(check.user.email || "")
      }
    }
    fetchUser()

    // Keep onAuthStateChange synchronous so Supabase auth locks are never deadlocked
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event: string, authSession: any) => {
      if (!active) return
      if (authSession?.user?.user_metadata?.type === "student") {
        clearProfessorSession()
        onLogoutRef.current()
        return
      }
      if (event === "SIGNED_IN" || event === "USER_UPDATED") {
        if (timerId !== null) window.clearTimeout(timerId)
        timerId = window.setTimeout(() => {
          fetchUser(authSession?.user ?? null)
        }, 0)
      }
    })

    return () => {
      active = false
      if (timerId !== null) window.clearTimeout(timerId)
      subscription.unsubscribe()
    }
  }, [supabase.auth, session?.professorId])

  const menuGroups = useMemo(() => {
    return [
      {
        title: "Principal",
        items: [
          { id: "overview", label: "Visão Geral", icon: <BarChart3 className="h-4 w-4" /> },
          { id: "chat", label: "Chat Alunos", icon: <MessageSquare className="h-4 w-4" /> },
        ]
      },
      {
        title: "Administração",
        items: [
          // Financeiro é o único item exclusivo do master — o secretário não tem acesso.
          { id: "financial", label: "Financeiro", icon: <DollarSign className="h-4 w-4" />, masterOnly: true },
          { id: "grade_config", label: "Configuração de Notas", icon: <Calculator className="h-4 w-4" />, masterOnly: true, secretaryAllowed: true },
          { id: "professors", label: "Professores", icon: <ShieldCheck className="h-4 w-4" />, masterOnly: true, secretaryAllowed: true },
          { id: "usage_logs", label: "Logs de Uso", icon: <Activity className="h-4 w-4" />, masterOnly: true, secretaryAllowed: true },
          { id: "settings", label: "Configurações", icon: <Settings className="h-4 w-4" /> },
        ]
      },
      {
        title: "Institucional",
        items: [
          { id: "institutional", label: "Quem Somos / Missão", icon: <Building2 className="h-4 w-4" /> },
          { id: "testimonials", label: "Depoimentos", icon: <MessageSquareQuote className="h-4 w-4" />, masterOnly: true, secretaryAllowed: true },
        ]
      },
      {
        title: "Acadêmico",
        items: [
          { id: "students", label: "Alunos", icon: <Users className="h-4 w-4" /> },
          { id: "grades", label: "Notas e Diários", icon: <GraduationCap className="h-4 w-4" /> },
          { id: "attendance", label: "Frequência", icon: <CalendarCheck className="h-4 w-4" /> },
          { id: "classes", label: "Turmas", icon: <Briefcase className="h-4 w-4" />, masterOnly: true, secretaryAllowed: true },
          { id: "ead", label: "EAD / Vídeos", icon: <MonitorPlay className="h-4 w-4" /> },
        ]
      },
      {
        title: "Avaliações",
        items: [
          { id: "questions", label: "Banco de Questões", icon: <BookOpen className="h-4 w-4" /> },
          { id: "assessments", label: "Provas", icon: <FileText className="h-4 w-4" /> },
          { id: "challenges", label: "Missões Semanais", icon: <Sparkles className="h-4 w-4" /> },
          { id: "submissions", label: "Respostas de Provas", icon: <CheckCircle2 className="h-4 w-4" /> },
        ]
      },
      {
        title: "Recursos",
        items: [
          { id: "materials", label: "Biblioteca (PDFs)", icon: <BookOpen className="h-4 w-4" /> },
          { id: "book_loans", label: "Locação de Livros", icon: <BookCopy className="h-4 w-4" /> },
          { id: "semesters", label: "Grade Curricular", icon: <GraduationCap className="h-4 w-4" /> },
          { id: "class_schedules", label: "Quadro de Horários", icon: <CalendarDays className="h-4 w-4" />, masterOnly: true, secretaryAllowed: true },
        ]
      }
    ]
  }, [])


  const renderNavItem = (item: any) => (
    <button
      key={item.id}
      onClick={() => {
        setTab(item.id as Tab)
        setIsMobileMenuOpen(false)
      }}
      className={cn(
        "flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-medium transition-all group w-full",
        tab === item.id
          ? "accent-gradient text-white shadow-md shadow-orange-500/20 font-semibold"
          : "text-slate-400 hover:text-slate-100 hover:bg-white/10"
      )}
    >
      <div className={cn(
        "p-1.5 rounded-lg transition-colors shrink-0",
        tab === item.id ? "bg-white/20 text-white" : "bg-white/5 text-slate-400 group-hover:bg-white/15 group-hover:text-white"
      )}>
        {item.icon}
      </div>
      <span className="flex-1 text-left truncate">{item.label}</span>
      {tab === item.id && <ChevronRight className="h-3.5 w-3.5 shrink-0 opacity-80" />}
    </button>
  )

  const renderSidebar = () => (
    <div className="flex flex-col h-full bg-card border-r border-border/50 overflow-hidden">
      <div className="flex flex-col h-full text-slate-100 bg-navy">
        {/* Perfil Header na Sidebar */}
        <div className="p-3.5 border-b border-white/10 bg-black/25 shrink-0">
          <div className="flex items-center gap-3">
            <AvatarUpload 
              currentUrl={session?.avatar_url}
              userId={session?.professorId || ""}
              userName={username || "Professor"}
              type="professor"
              size="sm"
              onUploadSuccess={(url) => {
                if (session) saveProfessorSession(session.professorId, session.role, url)
                refresh(false)
              }}
            />
            <div className="min-w-0 flex-1">
              <h2 className="text-xs font-bold tracking-tight text-white leading-tight truncate">{username || "Professor"}</h2>
              <p className="text-[9px] text-slate-400 uppercase tracking-wider font-semibold truncate mt-0.5">
                IETEO • {isMaster ? "Painel Master" : isSecretary ? "Secretaria" : "Docente"}
              </p>
            </div>
          </div>

          {/* Polo filter for master */}
          {isMaster && (
            <div className="mt-2.5 pt-2.5 border-t border-white/10">
              <div className="flex items-center justify-between mb-1 px-0.5">
                <span className="text-[9px] uppercase tracking-widest text-slate-400 font-bold">Filtrar Polo</span>
                {selectedPoloId !== "all" && (
                  <button
                    onClick={() => setSelectedPoloId("all")}
                    className="text-[9px] text-amber-400 hover:text-amber-300 font-semibold transition-colors"
                  >
                    Ver Todos
                  </button>
                )}
              </div>
              <div className="relative">
                <select
                  value={selectedPoloId}
                  onChange={(e) => setSelectedPoloId(e.target.value)}
                  className="w-full appearance-none bg-black/40 hover:bg-black/60 border border-white/15 focus:border-amber-500 text-white text-xs font-medium rounded-lg px-2.5 py-1.5 pr-7 transition-colors cursor-pointer outline-none shadow-sm"
                >
                  <option value="all" className="bg-slate-900 text-white">🌐 Todos os Polos</option>
                  {POLOS.map(polo => (
                    <option key={polo.id} value={polo.id} className="bg-slate-900 text-white">
                      📍 {polo.name}
                    </option>
                  ))}
                </select>
                <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center px-2 text-slate-400">
                  <ChevronRight className="h-3.5 w-3.5 rotate-90" />
                </div>
              </div>
            </div>
          )}
        </div>

        <ScrollArea className="flex-1 min-h-0 px-3">
          <div className="space-y-4 pb-4 pt-2">
            {menuGroups.map((group) => {
              const visibleItems = group.items.filter((i: any) => !i.masterOnly || isMaster || (isSecretary && i.secretaryAllowed))
              if (visibleItems.length === 0) return null
              return (
                <div key={group.title} className="space-y-1">
                  <h3 className="px-2 text-[9px] font-bold uppercase tracking-wider text-slate-400/80 mb-1">
                    {group.title}
                  </h3>
                  <div className="grid gap-0.5">
                    {visibleItems.map(item => renderNavItem(item))}
                  </div>
                </div>
              )
            })}
          </div>
        </ScrollArea>

        {/* Footer compacto */}
        <div className="p-2.5 mt-auto border-t border-white/10 bg-black/25 shrink-0 flex flex-col gap-1">
          <Button
            variant="ghost"
            size="sm"
            className="w-full justify-start text-xs font-medium text-slate-300 hover:text-red-400 hover:bg-red-500/10 h-8 px-2.5 rounded-lg transition-colors"
            onClick={handleLogout}
          >
            <LogOut className="h-3.5 w-3.5 mr-2 text-red-400" /> Sair do Sistema
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={onLogout}
            className="w-full justify-start text-[11px] font-medium text-slate-400 hover:text-slate-200 hover:bg-white/5 h-7 px-2.5 rounded-lg transition-colors"
          >
            <ArrowLeft className="h-3 w-3 mr-2" /> Voltar ao Portal
          </Button>
        </div>
      </div>
    </div>
  )

  return (
    <div className="min-h-screen bg-background flex text-foreground">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-72 sticky top-0 h-[100dvh] overflow-hidden">
        {renderSidebar()}
      </aside>

      <div className="flex-1 flex flex-col min-w-0">
        {/* Mobile Header */}
        <header className="lg:hidden h-16 border-b border-border/50 premium-gradient sticky top-0 z-40 px-4 flex items-center justify-between shadow-lg">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 flex items-center justify-center rounded-full shrink-0 overflow-hidden border border-white/20 shadow-md">
              <img src="/ieteo-logo.jpg" alt="Logo" className="w-full h-full object-cover" />
            </div>
            <div>
              <h1 className="font-bold text-white text-sm leading-tight">IETEO</h1>
              <p className="text-[9px] text-white/70 uppercase tracking-widest font-semibold">Painel Administrativo</p>
            </div>
          </div>

          <Sheet open={isMobileMenuOpen} onOpenChange={setIsMobileMenuOpen}>
            <SheetTrigger asChild>
              <Button variant="ghost" size="icon" className="text-white hover:bg-white/10">
                <Menu className="h-6 w-6" />
              </Button>
            </SheetTrigger>
            <SheetContent side="left" className="p-0 border-none w-72">
              {renderSidebar()}
            </SheetContent>
          </Sheet>

          <Button
            variant="ghost"
            size="icon"
            onClick={handleLogout}
            className="text-white hover:bg-white/10 lg:hidden"
          >
            <LogOut className="h-5 w-5" />
          </Button>
        </header>

        {/* Header Desktop (Optional Breadcrumb/Actions) */}
        <header className="hidden lg:flex h-16 border-b border-border/50 bg-background/50 backdrop-blur-md px-8 items-center justify-between sticky top-0 z-30">
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <span className="font-medium text-foreground capitalize">{tab.replace('_', ' ')}</span>
            <ChevronRight className="h-4 w-4 opacity-50" />
            <span className="opacity-50">Instituto de Ensino Teológico</span>
          </div>
          <div className="flex items-center gap-4">
            {isMaster && (
              <span className="text-[10px] bg-primary/10 text-primary px-2 py-1 rounded-full font-bold uppercase tracking-wider">
                Acesso Master
              </span>
            )}
            {isMaster && selectedPoloId !== "all" && activePolo && (
              <span
                className="text-[10px] px-2 py-1 rounded-full font-bold uppercase tracking-wider border"
                style={{
                  backgroundColor: `${activePolo.color}20`,
                  color: activePolo.color,
                  borderColor: `${activePolo.color}40`,
                }}
              >
                📍 {activePolo.name}
              </span>
            )}
            {isSecretary && (
              <span className="text-[10px] bg-blue-500/20 text-blue-400 border border-blue-500/30 px-2 py-1 rounded-full font-bold uppercase tracking-wider">
                Acesso Secretaria
              </span>
            )}
            <div className="flex items-center gap-3 pl-4 border-l border-border/50">
              <p className="text-xs font-semibold text-muted-foreground">{new Date().toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' })}</p>
            </div>
            <Button
              variant="ghost"
              size="icon"
              onClick={handleLogout}
              className="h-9 w-9 text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-colors"
              title="Sair do Sistema"
            >
              <LogOut className="h-5 w-5" />
            </Button>
          </div>
        </header>

        <main className="flex-1 p-4 lg:p-8 max-w-[1600px] mx-auto w-full">
          {(loading && ["overview", "submissions", "assessments", "settings"].includes(tab)) ? (
            <LoadingFallback />
          ) : (
            <div className="animate-in fade-in slide-in-from-bottom-2 duration-500">
              {tab === "overview" && (
                <OverviewTab
                  poloFilter={isMaster ? selectedPoloId : undefined}
                  onSelectTab={(t) => setTab(t as Tab)}
                />
              )}
              {tab === "students" && <StudentManager isMaster={isMaster} poloFilter={isMaster ? selectedPoloId : undefined} />}
              {tab === "grades" && <GradesManager isMaster={isMaster} poloFilter={isMaster ? selectedPoloId : undefined} />}
              {tab === "submissions" && <SubmissionsTab isMaster={isMaster} poloFilter={isMaster ? selectedPoloId : undefined} />}
              {tab === "questions" && <QuestionBank isMaster={isMaster} canDeleteQuestions={isMaster || isSecretary} />}
              {tab === "assessments" && <AssessmentsTab isMaster={isMaster} poloFilter={isMaster ? selectedPoloId : undefined} />}
              {tab === "settings" && <SettingsTab onLogout={handleLogout} />}
              {tab === "materials" && <StudyMaterialManager />}
              {tab === "semesters" && <SemesterManager isMaster={isMaster} />}
              {tab === "class_schedules" && (isMaster || isSecretary) && <ClassScheduleManager poloFilter={isMaster ? selectedPoloId : undefined} />}
              {tab === "attendance" && <AttendanceManager poloFilter={isMaster ? selectedPoloId : undefined} />}
              {tab === "classes" && (isMaster || isSecretary) && <ClassManager poloFilter={isMaster ? selectedPoloId : undefined} />}
              {tab === "ead" && <EadManager />}
              {tab === "challenges" && <ChallengeManager />}
              {tab === "chat" && <ProfessorChatView />}
              {tab === "financial" && isMaster && <FinancialDashboard poloFilter={isMaster ? selectedPoloId : undefined} />}
              {tab === "professors" && (isMaster || isSecretary) && <ProfessorManager isMaster={isMaster} />}
              {tab === "institutional" && <InstitutionalManager />}
              {tab === "testimonials" && <TestimonialsTab isMaster={isMaster} />}
              {tab === "book_loans" && <BookManager isMaster={isMaster} poloFilter={isMaster ? selectedPoloId : undefined} professorInfo={{ id: session?.professorId || "prof-0", name: username || "Professor", email: userEmail }} />}
              {tab === "grade_config" && (isMaster || isSecretary) && <GradeConfig />}
              {tab === "usage_logs" && (isMaster || isSecretary) && <UsageDashboard />}
            </div>
          )}
        </main>
      </div>
    </div>
  )
}
