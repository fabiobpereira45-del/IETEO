"use client"

import { useState, useCallback, useEffect } from "react"
import { Search, CheckCircle2, Loader2, QrCode, Copy, Check, ArrowLeft, Smartphone, BookOpen, CreditCard, ExternalLink, RefreshCw, Phone } from "lucide-react"
import Image from "next/image"
import { calculateChargesTotal, pickPackageDisciplineCharges, type CardInstallmentOption } from "@/lib/tuition"
import { CardInstallmentSelector } from "@/components/card-installment-selector"

// ── Types ──────────────────────────────────────────────────────────────────────
interface Charge {
    id: string
    type: string
    description: string
    amount: number
    dueDate: string
    status: string
    pixQrcode: string | null
    pixCopyPaste: string | null
    asaasPaymentId: string | null
}
interface Student {
    id: string
    name: string
    enrollmentNumber: string
    status: string
    phone?: string | null
    email?: string | null
}

type Step = "search" | "charges" | "pix" | "card" | "confirmed"

// ── Helpers ────────────────────────────────────────────────────────────────────
function formatCPF(val: string) {
    const d = val.replace(/\D/g, "").slice(0, 11)
    return d
        .replace(/(\d{3})(\d)/, "$1.$2")
        .replace(/(\d{3})\.(\d{3})(\d)/, "$1.$2.$3")
        .replace(/(\d{3})\.(\d{3})\.(\d{3})(\d)/, "$1.$2.$3-$4")
}
function formatCurrency(v: number) {
    return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(v)
}
function formatDate(s: string) {
    if (!s) return ""
    const d = new Date(s + "T12:00:00")
    return d.toLocaleDateString("pt-BR")
}
function isLate(dueDate: string) {
    return new Date(dueDate + "T23:59:59") < new Date()
}

// ── Main Page ─────────────────────────────────────────────────────────────────
export default function PagarPage() {
    const [step, setStep] = useState<Step>("search")
    const [identifier, setIdentifier] = useState("")
    const [isCpf, setIsCpf] = useState(true)
    const [loading, setLoading] = useState(false)
    const [error, setError] = useState("")
    const [student, setStudent] = useState<Student | null>(null)
    const [charges, setCharges] = useState<Charge[]>([])
    const [selectedIds, setSelectedIds] = useState<string[]>([])
    const [selectedInstallments, setSelectedInstallments] = useState<number>(1)
    const [cardOption, setCardOption] = useState<CardInstallmentOption | null>(null)
    const [pixData, setPixData] = useState<{ pixQrcode: string; pixCopyPaste: string; asaasPaymentId: string } | null>(null)
    const [copied, setCopied] = useState(false)
    const [checkoutData, setCheckoutData] = useState<{
        checkoutId: string
        checkoutUrl: string
        maxInstallments: number
        selectedInstallments: number
        totalValue: number
        installmentValue?: number
    } | null>(null)
    const [checkingStatus, setCheckingStatus] = useState(false)

    // ── Step 1: Search student ─────────────────────────────────────────────────
    async function handleSearch(e: React.FormEvent) {
        e.preventDefault()
        setError("")
        if (!identifier.trim()) { setError("Informe seu CPF ou número de matrícula."); return }
        setLoading(true)
        try {
            const res = await fetch("/api/pix/buscar-aluno", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ identifier: identifier.replace(/\D/g, "") || identifier })
            })
            const data = await res.json()
            if (!res.ok) { setError(data.error || "Aluno não encontrado."); return }
            if (!data.charges || data.charges.length === 0) {
                setError("Nenhuma fatura pendente encontrada para este aluno. ✅")
                return
            }
            setStudent(data.student)
            setCharges(data.charges)
            setSelectedIds([])
            setStep("charges")
        } catch {
            setError("Erro de conexão. Tente novamente.")
        } finally {
            setLoading(false)
        }
    }

    // ── Step 2: Toggle charge selection ───────────────────────────────────────
    function toggleCharge(id: string) {
        setSelectedIds(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id])
    }

    // ── Step 3A: Generate Pix ─────────────────────────────────────────────────
    async function handleGeneratePix() {
        if (selectedIds.length === 0) { setError("Selecione ao menos uma fatura."); return }
        setError("")
        setLoading(true)
        try {
            const res = await fetch("/api/asaas/create-pix", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ chargeIds: selectedIds })
            })
            const data = await res.json()
            if (!res.ok) { setError(data.error || "Erro ao gerar Pix."); return }
            setPixData({ pixQrcode: data.pixQrcode, pixCopyPaste: data.pixCopyPaste, asaasPaymentId: data.asaasPaymentId })
            setStep("pix")
        } catch {
            setError("Erro ao gerar QR Code. Tente novamente.")
        } finally {
            setLoading(false)
        }
    }

    // ── Step 3B: Generate Asaas Checkout (Credit Card with selected installment) ──
    async function handleGenerateCheckout() {
        if (selectedIds.length === 0) { setError("Selecione ao menos uma fatura."); return }
        setError("")
        setLoading(true)
        try {
            const res = await fetch("/api/asaas/create-checkout", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    chargeIds: selectedIds,
                    installments: selectedInstallments,
                    returnPath: "/pagar",
                })
            })
            const data = await res.json()
            if (!res.ok) { setError(data.error || "Erro ao criar Checkout no Asaas."); return }
            setCheckoutData({
                checkoutId: data.checkoutId,
                checkoutUrl: data.checkoutUrl,
                maxInstallments: data.maxInstallments,
                selectedInstallments: data.selectedInstallments ?? selectedInstallments,
                totalValue: data.totalValue,
                installmentValue: data.installmentValue,
            })
            setStep("card")
            if (data.checkoutUrl) {
                window.open(data.checkoutUrl, "_blank")
            }
        } catch {
            setError("Erro ao gerar Checkout Asaas. Tente novamente.")
        } finally {
            setLoading(false)
        }
    }

    function handleOpenCardStep() {
        if (selectedIds.length === 0) { setError("Selecione ao menos uma fatura."); return }
        // Guard: Asaas Checkout requires phone. Warn the student before even attempting.
        const phone = student?.phone?.replace(/\D/g, "") || ""
        if (phone.length < 10) {
            setError("MISSING_PHONE")
            return
        }
        setError("")
        setCheckoutData(null)
        setSelectedInstallments(1)
        setCardOption(null)
        setStep("card")
    }

    // ── Polling: Check payment status directly on Asaas + DB ──────────────────
    const checkPaymentStatus = useCallback(async (manual = false) => {
        if (selectedIds.length === 0) return
        if (manual) setCheckingStatus(true)
        try {
            const res = await fetch("/api/asaas/check-status", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ chargeIds: selectedIds })
            })
            if (!res.ok) return
            const data = await res.json()
            if (data.status === "paid") {
                setStep("confirmed")
            }
        } catch { /* ignore */ } finally {
            if (manual) setCheckingStatus(false)
        }
    }, [selectedIds])

    useEffect(() => {
        const waitingPix = step === "pix" && !!pixData
        const waitingCheckout = step === "card" && !!checkoutData
        if (!waitingPix && !waitingCheckout) return

        const timer = setInterval(() => {
            checkPaymentStatus(false)
        }, 4000)

        return () => clearInterval(timer)
    }, [step, pixData, checkoutData, checkPaymentStatus])

    // ── Copy to clipboard ─────────────────────────────────────────────────────
    async function handleCopy() {
        if (!pixData?.pixCopyPaste) return
        await navigator.clipboard.writeText(pixData.pixCopyPaste)
        setCopied(true)
        setTimeout(() => setCopied(false), 3000)
    }

    // ── Total selected ────────────────────────────────────────────────────────
    const selectedCharges = charges.filter(c => selectedIds.includes(c.id))
    const { totalAmount: totalSelected, finalAmount, hasDiscount } = calculateChargesTotal(
        selectedCharges,
        { studentStatus: student?.status, paymentMethod: "pix" }
    )
    const { totalAmount: cardNetAmount } = calculateChargesTotal(
        selectedCharges,
        { studentStatus: student?.status, paymentMethod: "card" }
    )
    const trimesterPackage = pickPackageDisciplineCharges(charges, 3)
    const semesterPackage = pickPackageDisciplineCharges(charges, 6)
    const canTrimester = trimesterPackage.length === 3
    const canSemester = semesterPackage.length === 6
    const isTrimesterSelected =
        canTrimester &&
        selectedIds.length === 3 &&
        trimesterPackage.every(c => selectedIds.includes(c.id))
    const isSemesterSelected =
        canSemester &&
        selectedIds.length === 6 &&
        semesterPackage.every(c => selectedIds.includes(c.id))

    // ─────────────────────────────────────────────────────────────────────────
    return (
        <div className="min-h-screen bg-gradient-to-br from-slate-900 via-blue-950 to-slate-900 flex flex-col items-center justify-center px-4 py-8">

            {/* Header */}
            <div className="flex flex-col items-center mb-8 gap-3">
                <div className="h-16 w-16 rounded-2xl bg-blue-600 flex items-center justify-center shadow-2xl shadow-blue-500/40">
                    <BookOpen className="h-8 w-8 text-white" />
                </div>
                <div className="text-center">
                    <h1 className="text-2xl font-black text-white tracking-tight">IETEO</h1>
                    <p className="text-blue-300 text-sm font-medium">Instituto de Ensino Teológico</p>
                </div>
            </div>

            {/* Card */}
            <div className="w-full max-w-md bg-white/5 backdrop-blur-xl border border-white/10 rounded-3xl shadow-2xl overflow-hidden">

                {/* Progress Dots */}
                <div className="flex items-center justify-center gap-2 pt-5 pb-2">
                    {[0, 1, 2, 3].map((i) => {
                        const activeIndex = step === "search" ? 0 : step === "charges" ? 1 : step === "confirmed" ? 3 : 2
                        return (
                            <div key={i} className={`h-2 rounded-full transition-all duration-300 ${activeIndex === i ? "w-8 bg-blue-400" : i < activeIndex ? "w-2 bg-blue-500/60" : "w-2 bg-white/20"}`} />
                        )
                    })}
                </div>

                <div className="p-6">

                    {/* ── STEP: SEARCH ─────────────────────────────── */}
                    {step === "search" && (
                        <div className="space-y-6">
                            <div className="text-center">
                                <div className="inline-flex items-center gap-2 bg-blue-500/20 text-blue-300 text-xs font-semibold px-3 py-1.5 rounded-full mb-3">
                                    <Smartphone className="h-3.5 w-3.5" /> Auto-Atendimento Pix e Cartão
                                </div>
                                <h2 className="text-xl font-bold text-white">Pagar Fatura</h2>
                                <p className="text-slate-400 text-sm mt-1">Informe seu CPF ou matrícula para localizar suas faturas em aberto.</p>
                            </div>

                            {/* How-to instructions */}
                            <div className="bg-amber-500/10 border border-amber-500/30 rounded-2xl p-4">
                                <p className="text-amber-300 text-xs font-bold uppercase tracking-widest mb-3 text-center">📋 Como funciona</p>
                                <div className="flex items-start gap-3 mb-3">
                                    <div className="shrink-0 w-7 h-7 rounded-full bg-amber-500/20 border border-amber-500/40 flex items-center justify-center text-amber-300 font-black text-xs">1</div>
                                    <div>
                                        <p className="text-white text-sm font-semibold">Câmera do celular</p>
                                        <p className="text-slate-400 text-xs">Use a câmera (não o banco) para ler o QR Code na parede e abrir este site.</p>
                                    </div>
                                </div>
                                <div className="flex items-start gap-3 mb-3">
                                    <div className="shrink-0 w-7 h-7 rounded-full bg-blue-500/20 border border-blue-500/40 flex items-center justify-center text-blue-300 font-black text-xs">2</div>
                                    <div>
                                        <p className="text-white text-sm font-semibold">Informe seu CPF</p>
                                        <p className="text-slate-400 text-xs">Digite seu CPF ou matrícula abaixo para ver suas mensalidades.</p>
                                    </div>
                                </div>
                                <div className="flex items-start gap-3">
                                    <div className="shrink-0 w-7 h-7 rounded-full bg-green-500/20 border border-green-500/40 flex items-center justify-center text-green-300 font-black text-xs">3</div>
                                    <div>
                                        <p className="text-white text-sm font-semibold">Pague no Pix ou Cartão (até 12x)</p>
                                        <p className="text-slate-400 text-xs">Selecione a fatura, escolha Pix ou Cartão de Crédito e o sistema valida automaticamente.</p>
                                    </div>
                                </div>
                            </div>

                            {/* Toggle CPF / Matrícula */}
                            <div className="flex rounded-xl overflow-hidden border border-white/10">
                                <button
                                    type="button"
                                    onClick={() => { setIsCpf(true); setIdentifier("") }}
                                    className={`flex-1 py-2.5 text-sm font-semibold transition-colors ${isCpf ? "bg-blue-600 text-white" : "text-slate-400 hover:text-white"}`}
                                >
                                    CPF
                                </button>
                                <button
                                    type="button"
                                    onClick={() => { setIsCpf(false); setIdentifier("") }}
                                    className={`flex-1 py-2.5 text-sm font-semibold transition-colors ${!isCpf ? "bg-blue-600 text-white" : "text-slate-400 hover:text-white"}`}
                                >
                                    Nº Matrícula
                                </button>
                            </div>

                            <form onSubmit={handleSearch} className="space-y-4">
                                <div className="relative">
                                    <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                                    <input
                                        type="text"
                                        inputMode="numeric"
                                        value={isCpf ? formatCPF(identifier) : identifier}
                                        onChange={e => setIdentifier(isCpf ? e.target.value.replace(/\D/g, "") : e.target.value)}
                                        placeholder={isCpf ? "000.000.000-00" : "Ex: 2024001"}
                                        maxLength={isCpf ? 14 : 20}
                                        className="w-full pl-10 pr-4 py-3.5 bg-white/10 border border-white/20 rounded-xl text-white placeholder-slate-500 font-mono text-base focus:outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/30 transition-all"
                                    />
                                </div>

                                {error && (
                                    <div className="bg-red-500/10 border border-red-500/30 text-red-300 text-sm rounded-xl px-4 py-3">
                                        {error}
                                    </div>
                                )}

                                <button
                                    type="submit"
                                    disabled={loading || identifier.length < 3}
                                    className="w-full py-3.5 rounded-xl bg-blue-600 hover:bg-blue-500 active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed text-white font-bold text-base transition-all duration-200 flex items-center justify-center gap-2 shadow-lg shadow-blue-600/30"
                                >
                                    {loading ? <Loader2 className="h-5 w-5 animate-spin" /> : <><Search className="h-5 w-5" /> Buscar Faturas</>}
                                </button>
                            </form>
                        </div>
                    )}

                    {/* ── STEP: CHARGES ────────────────────────────── */}
                    {step === "charges" && student && (
                        <div className="space-y-5">
                            <div className="flex items-center gap-3">
                                <button onClick={() => { setStep("search"); setError("") }} className="text-slate-400 hover:text-white transition-colors">
                                    <ArrowLeft className="h-5 w-5" />
                                </button>
                                <div>
                                    <h2 className="text-white font-bold text-lg">{student.name}</h2>
                                    <p className="text-slate-400 text-xs">Matrícula: {student.enrollmentNumber || "—"}</p>
                                </div>
                            </div>

                            <p className="text-slate-300 text-sm">Selecione as faturas que deseja pagar:</p>

                            {(canTrimester || canSemester) && (
                                <div className="flex flex-wrap gap-2">
                                    {canTrimester && (
                                        <button
                                            type="button"
                                            onClick={() => setSelectedIds(isTrimesterSelected ? [] : trimesterPackage.map(c => c.id))}
                                            className={`flex-1 min-w-[140px] rounded-xl border px-3 py-2 text-xs font-bold transition-all flex items-center justify-center gap-1.5 ${
                                                isTrimesterSelected
                                                    ? "border-blue-400 bg-blue-500/25 text-white"
                                                    : "border-white/15 bg-white/5 text-slate-200 hover:bg-white/10"
                                            }`}
                                        >
                                            <span>Trimestre (3 meses)</span>
                                            {student.status !== "pending" && (
                                                <span className="bg-green-500/25 text-green-300 px-1.5 py-0.5 rounded text-[10px]">-5%</span>
                                            )}
                                        </button>
                                    )}
                                    {canSemester && (
                                        <button
                                            type="button"
                                            onClick={() => setSelectedIds(isSemesterSelected ? [] : semesterPackage.map(c => c.id))}
                                            className={`flex-1 min-w-[140px] rounded-xl border px-3 py-2 text-xs font-bold transition-all flex items-center justify-center gap-1.5 ${
                                                isSemesterSelected
                                                    ? "border-blue-400 bg-blue-500/25 text-white"
                                                    : "border-white/15 bg-white/5 text-slate-200 hover:bg-white/10"
                                            }`}
                                        >
                                            <span>Semestre (6 meses)</span>
                                            {student.status !== "pending" && (
                                                <span className="bg-green-500/25 text-green-300 px-1.5 py-0.5 rounded text-[10px]">-5%</span>
                                            )}
                                        </button>
                                    )}
                                </div>
                            )}

                            <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                                {charges.map(charge => {
                                    const selected = selectedIds.includes(charge.id)
                                    const late = isLate(charge.dueDate)
                                    return (
                                        <button
                                            key={charge.id}
                                            onClick={() => toggleCharge(charge.id)}
                                            className={`w-full text-left rounded-xl border p-4 transition-all duration-200 flex items-center gap-3 ${selected ? "border-blue-500 bg-blue-500/15" : "border-white/10 bg-white/5 hover:border-white/20"}`}
                                        >
                                            <div className={`h-5 w-5 rounded-md flex-shrink-0 border-2 flex items-center justify-center transition-colors ${selected ? "bg-blue-500 border-blue-500" : "border-slate-500"}`}>
                                                {selected && <Check className="h-3 w-3 text-white" strokeWidth={3} />}
                                            </div>
                                            <div className="flex-1 min-w-0">
                                                <p className="text-white font-semibold text-sm truncate">{charge.description}</p>
                                                <p className={`text-xs mt-0.5 ${late ? "text-red-400" : "text-slate-400"}`}>
                                                    Venc. {formatDate(charge.dueDate)} {late && "• ATRASADA"}
                                                </p>
                                            </div>
                                            <span className="text-white font-bold text-sm flex-shrink-0">{formatCurrency(charge.amount)}</span>
                                        </button>
                                    )
                                })}
                            </div>

                            {hasDiscount && (
                                <div className="bg-green-500/10 border border-green-500/20 rounded-xl p-3 flex items-center justify-between">
                                    <span className="text-green-300 text-xs font-medium">🎉 Desconto 5% no Pix (2+ mensalidades)</span>
                                    <span className="text-green-400 font-bold text-sm">{formatCurrency(finalAmount)}</span>
                                </div>
                            )}

                            {error && error !== "MISSING_PHONE" && (
                                <div className="bg-red-500/10 border border-red-500/30 text-red-300 text-sm rounded-xl px-4 py-3">{error}</div>
                            )}

                            {error === "MISSING_PHONE" && (
                                <div className="bg-amber-500/10 border border-amber-500/30 rounded-xl p-4 space-y-2">
                                    <div className="flex items-center gap-2 text-amber-300 font-semibold text-sm">
                                        <Phone className="h-4 w-4 flex-shrink-0" />
                                        Telefone não cadastrado
                                    </div>
                                    <p className="text-slate-300 text-xs leading-relaxed">
                                        O pagamento via Cartão no Asaas exige um telefone cadastrado em sua conta.
                                        Acesse o <strong className="text-white">Portal do Aluno → Meu Perfil</strong> e cadastre seu telefone, depois tente novamente.
                                    </p>
                                    <p className="text-slate-400 text-xs">
                                        Enquanto isso, você pode pagar normalmente via <strong className="text-green-400">Pix</strong> sem precisar de telefone.
                                    </p>
                                </div>
                            )}

                            <div className="space-y-2.5">
                                <button
                                    onClick={handleGeneratePix}
                                    disabled={loading || selectedIds.length === 0}
                                    className="w-full py-3.5 rounded-xl bg-green-600 hover:bg-green-500 active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed text-white font-bold text-base transition-all duration-200 flex items-center justify-center gap-2 shadow-lg shadow-green-600/30"
                                >
                                    {loading ? <Loader2 className="h-5 w-5 animate-spin" /> : <><QrCode className="h-5 w-5" /> Pagar com Pix &nbsp;{selectedIds.length > 0 && `• ${formatCurrency(finalAmount)}`}</>}
                                </button>

                                <button
                                    onClick={handleOpenCardStep}
                                    disabled={loading || selectedIds.length === 0}
                                    className="w-full py-3.5 rounded-xl bg-blue-600 hover:bg-blue-500 active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed text-white font-bold text-base transition-all duration-200 flex flex-col items-center justify-center gap-0.5 shadow-lg shadow-blue-600/30"
                                >
                                    <span className="flex items-center gap-2">
                                        <CreditCard className="h-5 w-5" /> Cartão • Checkout Asaas (até 12x) &nbsp;{selectedIds.length > 0 && `• ${formatCurrency(cardNetAmount)}`}
                                    </span>
                                    <span className="text-[11px] font-medium text-blue-100/80">
                                        Sem descontos • Taxas de operação/parcelamento repassadas
                                    </span>
                                </button>
                            </div>
                        </div>
                    )}

                    {/* ── STEP: PIX ────────────────────────────────── */}
                    {step === "pix" && pixData && (
                        <div className="space-y-5">
                            <div className="flex items-center gap-3">
                                <button onClick={() => setStep("charges")} className="text-slate-400 hover:text-white transition-colors">
                                    <ArrowLeft className="h-5 w-5" />
                                </button>
                                <div>
                                    <h2 className="text-white font-bold text-lg">Pague com Pix</h2>
                                    <p className="text-slate-400 text-xs">Escaneie o QR Code ou copie o código</p>
                                </div>
                            </div>

                            {/* QR Code */}
                            <div className="flex justify-center">
                                <div className="bg-white p-4 rounded-2xl shadow-2xl">
                                    {pixData.pixQrcode ? (
                                        <Image
                                            src={`data:image/png;base64,${pixData.pixQrcode}`}
                                            alt="QR Code Pix"
                                            width={220}
                                            height={220}
                                            unoptimized
                                        />
                                    ) : (
                                        <div className="h-[220px] w-[220px] flex items-center justify-center text-slate-400 text-sm text-center p-4">
                                            QR Code indisponível. Use o Copia e Cola abaixo.
                                        </div>
                                    )}
                                </div>
                            </div>

                            {/* Copy Paste */}
                            {pixData.pixCopyPaste && (
                                <div className="bg-white/5 border border-white/10 rounded-xl p-3 space-y-2">
                                    <p className="text-slate-400 text-xs font-semibold uppercase tracking-wider">Pix Copia e Cola</p>
                                    <p className="text-slate-300 text-xs font-mono break-all leading-relaxed">{pixData.pixCopyPaste.slice(0, 60)}...</p>
                                    <button
                                        onClick={handleCopy}
                                        className="w-full py-2.5 rounded-lg bg-blue-600/30 hover:bg-blue-600/50 border border-blue-500/40 text-blue-300 font-semibold text-sm flex items-center justify-center gap-2 transition-all"
                                    >
                                        {copied ? <><Check className="h-4 w-4 text-green-400" /> Copiado!</> : <><Copy className="h-4 w-4" /> Copiar código</>}
                                    </button>
                                </div>
                            )}

                            {/* Polling status */}
                            <div className="flex items-center justify-center gap-2 bg-amber-500/10 border border-amber-500/20 rounded-xl py-3 px-4">
                                <Loader2 className="h-4 w-4 text-amber-400 animate-spin" />
                                <p className="text-amber-300 text-sm font-medium">Aguardando confirmação do pagamento...</p>
                            </div>

                            <button
                                onClick={() => checkPaymentStatus(true)}
                                disabled={checkingStatus}
                                className="w-full py-2.5 rounded-xl bg-white/10 hover:bg-white/15 disabled:opacity-50 text-white font-semibold text-sm transition-all flex items-center justify-center gap-2"
                            >
                                <RefreshCw className={`h-4 w-4 ${checkingStatus ? "animate-spin" : ""}`} />
                                {checkingStatus ? "Verificando..." : "Já paguei — Verificar agora"}
                            </button>

                            <p className="text-center text-slate-500 text-xs">Após o pagamento, esta tela será atualizada automaticamente.</p>
                        </div>
                    )}

                    {/* ── STEP: ASAAS CHECKOUT (CREDIT CARD) ──────────── */}
                    {step === "card" && (
                        <div className="space-y-5">
                            <div className="flex items-center gap-3">
                                <button
                                    onClick={() => { setError(""); setCheckoutData(null); setStep("charges") }}
                                    className="text-slate-400 hover:text-white transition-colors"
                                >
                                    <ArrowLeft className="h-5 w-5" />
                                </button>
                                <div>
                                    <h2 className="text-white font-bold text-lg">Checkout Asaas • Cartão</h2>
                                    <p className="text-slate-400 text-xs">
                                        {checkoutData
                                            ? `${checkoutData.selectedInstallments}x de ${formatCurrency(checkoutData.installmentValue ?? checkoutData.totalValue / checkoutData.selectedInstallments)} • validação automática`
                                            : "Escolha o parcelamento (taxas repassadas ao aluno)"}
                                    </p>
                                </div>
                            </div>

                            {!checkoutData ? (
                                <>
                                    <div className="bg-white/5 border border-white/10 rounded-xl p-4 flex items-center justify-between">
                                        <div>
                                            <p className="text-slate-400 text-xs">Valor base ({selectedIds.length} {selectedIds.length === 1 ? "fatura" : "faturas"})</p>
                                            <p className="text-amber-300 text-xs font-medium mt-0.5">Descontos exclusivos para Pix</p>
                                        </div>
                                        <span className="text-white font-bold text-xl">{formatCurrency(cardNetAmount)}</span>
                                    </div>

                                    <CardInstallmentSelector
                                        chargeIds={selectedIds}
                                        selectedInstallments={selectedInstallments}
                                        onSelectInstallments={setSelectedInstallments}
                                        onOptionChange={setCardOption}
                                        variant="dark"
                                    />

                                    {error && error !== "MISSING_PHONE" && (
                                        <div className="bg-red-500/10 border border-red-500/30 text-red-300 text-sm rounded-xl px-4 py-3">{error}</div>
                                    )}

                                    <button
                                        onClick={handleGenerateCheckout}
                                        disabled={loading || selectedIds.length === 0}
                                        className="w-full py-3.5 rounded-xl bg-blue-600 hover:bg-blue-500 active:scale-95 disabled:opacity-50 text-white font-bold text-base transition-all duration-200 flex items-center justify-center gap-2 shadow-lg shadow-blue-600/30"
                                    >
                                        {loading ? (
                                            <Loader2 className="h-5 w-5 animate-spin" />
                                        ) : (
                                            <>
                                                <ExternalLink className="h-5 w-5" />
                                                {cardOption
                                                    ? `Ir para Checkout Asaas (${selectedInstallments}x • ${formatCurrency(cardOption.totalWithFees)})`
                                                    : `Ir para Checkout Asaas (${selectedInstallments}x)`}
                                            </>
                                        )}
                                    </button>
                                </>
                            ) : (
                                <>
                                    <div className="bg-white/5 border border-white/10 rounded-xl p-4 flex items-center justify-between">
                                        <div>
                                            <p className="text-slate-400 text-xs">Total com taxas ({selectedIds.length} {selectedIds.length === 1 ? "fatura" : "faturas"})</p>
                                            <p className="text-blue-300 text-xs font-medium mt-0.5">
                                                {checkoutData.selectedInstallments}x no Cartão de Crédito
                                            </p>
                                        </div>
                                        <span className="text-white font-bold text-xl">{formatCurrency(checkoutData.totalValue)}</span>
                                    </div>

                                    <div className="bg-blue-500/10 border border-blue-500/30 rounded-xl p-4 space-y-2">
                                        <p className="text-blue-200 text-sm font-semibold">
                                            Checkout Asaas pronto ({checkoutData.selectedInstallments > 1 ? `${checkoutData.selectedInstallments}x` : "à vista"})
                                        </p>
                                        <p className="text-slate-300 text-xs leading-relaxed">
                                            Preencha os dados do cartão na página oficial do Asaas. Assim que aprovado, esta tela confirma automaticamente.
                                        </p>
                                    </div>

                                    <a
                                        href={checkoutData.checkoutUrl}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="w-full py-3.5 rounded-xl bg-blue-600 hover:bg-blue-500 active:scale-95 text-white font-bold text-base transition-all duration-200 flex items-center justify-center gap-2 shadow-lg shadow-blue-600/30"
                                    >
                                        <ExternalLink className="h-5 w-5" /> Abrir Checkout Asaas
                                    </a>

                                    {error && error !== "MISSING_PHONE" && (
                                <div className="bg-red-500/10 border border-red-500/30 text-red-300 text-sm rounded-xl px-4 py-3">{error}</div>
                            )}

                            {error === "MISSING_PHONE" && (
                                <div className="bg-amber-500/10 border border-amber-500/30 rounded-xl p-4 space-y-2">
                                    <div className="flex items-center gap-2 text-amber-300 font-semibold text-sm">
                                        <Phone className="h-4 w-4 flex-shrink-0" />
                                        Telefone não cadastrado
                                    </div>
                                    <p className="text-slate-300 text-xs leading-relaxed">
                                        O pagamento via Cartão no Asaas exige um telefone cadastrado em sua conta.
                                        Acesse o <strong className="text-white">Portal do Aluno → Meu Perfil</strong> e cadastre seu telefone, depois tente novamente.
                                    </p>
                                    <p className="text-slate-400 text-xs">
                                        Enquanto isso, você pode pagar normalmente via <strong className="text-green-400">Pix</strong> sem precisar de telefone.
                                    </p>
                                </div>
                            )}

                                    <div className="flex items-center justify-center gap-2 bg-amber-500/10 border border-amber-500/20 rounded-xl py-3 px-4">
                                        <Loader2 className="h-4 w-4 text-amber-400 animate-spin" />
                                        <p className="text-amber-300 text-sm font-medium">Aguardando confirmação automática...</p>
                                    </div>

                                    <button
                                        onClick={() => checkPaymentStatus(true)}
                                        disabled={checkingStatus}
                                        className="w-full py-2.5 rounded-xl bg-white/10 hover:bg-white/15 disabled:opacity-50 text-white font-semibold text-sm transition-all flex items-center justify-center gap-2"
                                    >
                                        <RefreshCw className={`h-4 w-4 ${checkingStatus ? "animate-spin" : ""}`} />
                                        {checkingStatus ? "Verificando..." : "Já paguei — Verificar agora"}
                                    </button>

                                    <button
                                        type="button"
                                        onClick={() => { setError(""); setCheckoutData(null) }}
                                        className="w-full py-2 text-xs text-slate-400 hover:text-white transition-colors"
                                    >
                                        Alterar parcelas
                                    </button>
                                </>
                            )}
                        </div>
                    )}

                    {/* ── STEP: CONFIRMED ──────────────────────────── */}
                    {step === "confirmed" && (
                        <div className="space-y-6 py-4">
                            <div className="flex flex-col items-center text-center gap-4">
                                <div className="h-20 w-20 rounded-full bg-green-500/20 flex items-center justify-center animate-pulse">
                                    <CheckCircle2 className="h-10 w-10 text-green-400" />
                                </div>
                                <div>
                                    <h2 className="text-2xl font-black text-white">Pagamento Confirmado!</h2>
                                    <p className="text-slate-400 text-sm mt-2">
                                        Suas faturas foram baixadas com sucesso. Seu acesso foi liberado.
                                    </p>
                                </div>
                                <div className="bg-green-500/10 border border-green-500/30 rounded-2xl px-6 py-4 w-full">
                                    <p className="text-green-300 font-semibold text-sm">✅ {student?.name}</p>
                                    <p className="text-green-400 text-xs mt-1">{selectedIds.length} fatura(s) paga(s) — Conta ativa</p>
                                </div>
                            </div>

                            <button
                                onClick={() => { setStep("search"); setIdentifier(""); setStudent(null); setCharges([]); setSelectedIds([]); setPixData(null); setCheckoutData(null) }}
                                className="w-full py-3 rounded-xl bg-white/10 hover:bg-white/15 text-white font-semibold text-sm transition-all flex items-center justify-center gap-2"
                            >
                                <ArrowLeft className="h-4 w-4" /> Nova Consulta
                            </button>
                        </div>
                    )}

                </div>
            </div>

            {/* Footer */}
            <p className="text-slate-600 text-xs mt-6 text-center">
                Pagamentos processados com segurança via Asaas • IETEO © {new Date().getFullYear()}
            </p>
        </div>
    )
}
