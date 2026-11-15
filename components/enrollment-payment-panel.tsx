"use client"

import { useEffect, useState, useCallback } from "react"
import {
    AlertCircle,
    Calendar,
    CheckCircle2,
    Clock,
    Copy,
    CreditCard,
    ExternalLink,
    Loader2,
    MessageCircle,
    QrCode,
    RefreshCw,
    Sparkles,
} from "lucide-react"
import {
    calculateEnrollmentPlanSummary,
    type CardInstallmentOption,
    type EnrollmentPlan,
    type PaymentMethod,
} from "@/lib/tuition"
import { CardInstallmentSelector } from "@/components/card-installment-selector"

interface PreviewDiscipline {
    disciplineId: string
    name: string
    dueDate: string
    yearMonth: string
    isPast: boolean
    amount: number
}

interface CreatedEnrollmentInfo {
    chargeId: string
    chargeIds: string[]
    studentId: string
    enrollmentNumber: string
    plan: EnrollmentPlan
    paymentMethod: PaymentMethod
}

interface EnrollmentPaymentPanelProps {
    classId?: string | null
    modality?: string | null
    poloId?: string | null
    baseEnrollmentFee: number
    pixKey?: string
    returnPath: string
    creating?: boolean
    error?: string | null
    onClearError?: () => void
    onCreateEnrollment: (plan: EnrollmentPlan, paymentMethod: PaymentMethod) => Promise<{
        chargeId: string
        chargeIds?: string[]
        studentId: string
        enrollmentNumber: string
    }>
    onPaymentConfirmed: (info: {
        enrollmentNumber: string
        plan: EnrollmentPlan
        method: "pix" | "card"
    }) => void
    onPayLater: () => Promise<void>
    onWhatsAppConfirm: (enrollmentNumber: string) => void
}

function formatMonthLabel(dueDate: string): string {
    const [y, m] = dueDate.split("-")
    const names = [
        "Jan", "Fev", "Mar", "Abr", "Mai", "Jun",
        "Jul", "Ago", "Set", "Out", "Nov", "Dez",
    ]
    const idx = (parseInt(m || "1", 10) || 1) - 1
    return `${names[idx] || m}/${y}`
}

export function EnrollmentPaymentPanel({
    classId,
    modality,
    poloId,
    baseEnrollmentFee,
    pixKey,
    returnPath,
    creating = false,
    error,
    onClearError,
    onCreateEnrollment,
    onPaymentConfirmed,
    onPayLater,
    onWhatsAppConfirm,
}: EnrollmentPaymentPanelProps) {
    const [selectedPlan, setSelectedPlan] = useState<EnrollmentPlan>("single")
    const [payMethod, setPayMethod] = useState<"pix" | "card" | null>(null)
    const [previewLoading, setPreviewLoading] = useState(false)
    const [upcomingDisciplines, setUpcomingDisciplines] = useState<PreviewDiscipline[]>([])
    const [pastCount, setPastCount] = useState(0)
    const [localError, setLocalError] = useState<string | null>(null)

    const [createdInfo, setCreatedInfo] = useState<CreatedEnrollmentInfo | null>(null)
    const [generatingMethod, setGeneratingMethod] = useState<"pix" | "card" | null>(null)
    const [pixData, setPixData] = useState<{ qrcode: string; copyPaste: string } | null>(null)
    const [pixCopied, setPixCopied] = useState(false)
    const [checkoutData, setCheckoutData] = useState<{
        checkoutUrl: string
        maxInstallments: number
        selectedInstallments: number
        totalValue: number
        installmentValue?: number
    } | null>(null)
    const [selectedInstallments, setSelectedInstallments] = useState(1)
    const [cardOption, setCardOption] = useState<CardInstallmentOption | null>(null)
    const [checkingStatus, setCheckingStatus] = useState(false)

    useEffect(() => {
        let active = true
        async function fetchPreview() {
            setPreviewLoading(true)
            try {
                const params = new URLSearchParams()
                if (classId) params.set("classId", classId)
                if (modality) params.set("modality", modality)
                if (poloId) params.set("poloId", poloId)

                const res = await fetch(`/api/enrollment/preview-disciplines?${params.toString()}`)
                if (!res.ok) return
                const data = await res.json()
                if (!active) return
                setUpcomingDisciplines(data.upcomingDisciplines || [])
                setPastCount((data.pastDisciplines || []).length)
            } catch {
                // Keep empty preview silently
            } finally {
                if (active) setPreviewLoading(false)
            }
        }
        fetchPreview()
        return () => {
            active = false
        }
    }, [classId, modality, poloId])

    const canTrimester = upcomingDisciplines.length >= 3
    const canSemester = upcomingDisciplines.length >= 6

    const planSummary = calculateEnrollmentPlanSummary({
        plan: selectedPlan,
        baseEnrollmentFee,
        paymentMethod: "pix",
        monthlyCharges: upcomingDisciplines.map((d) => ({
            ...d,
            type: "monthly",
            status: "pending",
        })),
    })

    const cardPlanSummary = calculateEnrollmentPlanSummary({
        plan: selectedPlan,
        baseEnrollmentFee,
        paymentMethod: "card",
        monthlyCharges: upcomingDisciplines.map((d) => ({
            ...d,
            type: "monthly",
            status: "pending",
        })),
    })

    const trimesterSummary = calculateEnrollmentPlanSummary({
        plan: "trimester",
        baseEnrollmentFee,
        monthlyCharges: upcomingDisciplines.map((d) => ({
            ...d,
            type: "monthly",
            status: "pending",
        })),
    })

    const semesterSummary = calculateEnrollmentPlanSummary({
        plan: "semester",
        baseEnrollmentFee,
        monthlyCharges: upcomingDisciplines.map((d) => ({
            ...d,
            type: "monthly",
            status: "pending",
        })),
    })

    const handleSelectPlan = (plan: EnrollmentPlan) => {
        if (plan === "trimester" && !canTrimester) return
        if (plan === "semester" && !canSemester) return
        setSelectedPlan(plan)
        setPayMethod(null)
        setPixData(null)
        setCheckoutData(null)
        setCreatedInfo(null)
        setLocalError(null)
        onClearError?.()
    }

    const checkPaymentStatus = useCallback(
        async (manual = false) => {
            if (!createdInfo || createdInfo.chargeIds.length === 0) return
            if (manual) setCheckingStatus(true)
            try {
                const res = await fetch("/api/asaas/check-status", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ chargeIds: createdInfo.chargeIds }),
                })
                if (!res.ok) return
                const data = await res.json()
                if (data.status === "paid") {
                    onPaymentConfirmed({
                        enrollmentNumber: createdInfo.enrollmentNumber,
                        plan: createdInfo.plan,
                        method: payMethod === "card" ? "card" : "pix",
                    })
                }
            } catch {
                // Silent background poll retry
            } finally {
                if (manual) setCheckingStatus(false)
            }
        },
        [createdInfo, payMethod, onPaymentConfirmed]
    )

    useEffect(() => {
        const waitingPix = payMethod === "pix" && !!pixData && !!createdInfo
        const waitingCard = payMethod === "card" && !!checkoutData && !!createdInfo
        if (!waitingPix && !waitingCard) return

        const timer = setInterval(() => {
            checkPaymentStatus(false)
        }, 4000)

        return () => clearInterval(timer)
    }, [payMethod, pixData, checkoutData, createdInfo, checkPaymentStatus])

    async function ensureEnrollmentCreated(method: PaymentMethod): Promise<CreatedEnrollmentInfo> {
        if (
            createdInfo &&
            createdInfo.plan === selectedPlan &&
            createdInfo.paymentMethod === method
        ) {
            return createdInfo
        }
        const res = await onCreateEnrollment(selectedPlan, method)
        const chargeIds =
            res.chargeIds && res.chargeIds.length > 0
                ? res.chargeIds
                : [res.chargeId].filter(Boolean)

        const info: CreatedEnrollmentInfo = {
            chargeId: res.chargeId,
            chargeIds,
            studentId: res.studentId,
            enrollmentNumber: res.enrollmentNumber,
            plan: selectedPlan,
            paymentMethod: method,
        }
        setCreatedInfo(info)
        return info
    }

    async function handleStartPix() {
        setLocalError(null)
        onClearError?.()
        setGeneratingMethod("pix")
        setPayMethod("pix")
        try {
            const info = await ensureEnrollmentCreated("pix")
            const res = await fetch("/api/asaas/create-pix", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ chargeIds: info.chargeIds }),
            })
            const data = await res.json()
            if (!res.ok) {
                throw new Error(data.error || "Erro ao gerar QR Code Pix.")
            }
            setPixData({
                qrcode: data.pixQrcode || "",
                copyPaste: data.pixCopyPaste || "",
            })
        } catch (err: any) {
            setLocalError(err.message || "Não foi possível gerar o Pix.")
        } finally {
            setGeneratingMethod(null)
        }
    }

    async function handleStartCheckout() {
        setLocalError(null)
        onClearError?.()
        setGeneratingMethod("card")
        setPayMethod("card")
        try {
            const info = await ensureEnrollmentCreated("card")
            const res = await fetch("/api/asaas/create-checkout", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    chargeIds: info.chargeIds,
                    returnPath,
                    installments: selectedInstallments,
                }),
            })
            const data = await res.json()
            if (!res.ok) {
                throw new Error(data.error || "Erro ao abrir Checkout do Asaas.")
            }
            setCheckoutData({
                checkoutUrl: data.checkoutUrl,
                maxInstallments: data.maxInstallments,
                selectedInstallments: data.selectedInstallments || selectedInstallments,
                totalValue: data.totalValue,
                installmentValue: data.installmentValue,
            })
            if (data.checkoutUrl) {
                window.open(data.checkoutUrl, "_blank")
            }
        } catch (err: any) {
            setLocalError(err.message || "Não foi possível iniciar o Checkout Asaas.")
        } finally {
            setGeneratingMethod(null)
        }
    }

    const activeError = localError || error

    return (
        <div className="space-y-5">
            {/* 1. Plan selector */}
            <div className="space-y-2.5">
                <p className="text-xs font-bold text-muted-foreground uppercase tracking-widest">
                    1. Escolha a modalidade de pagamento na matrícula
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    {/* Single Enrollment */}
                    <button
                        type="button"
                        onClick={() => handleSelectPlan("single")}
                        disabled={!!createdInfo}
                        className={`p-3.5 rounded-2xl border-2 text-left transition-all ${
                            selectedPlan === "single"
                                ? "border-primary bg-primary/5 shadow-sm"
                                : "border-border bg-card hover:border-primary/40"
                        } disabled:opacity-60`}
                    >
                        <p className="font-bold text-sm text-foreground">Matrícula Simples</p>
                        <p className="text-[11px] text-muted-foreground mt-0.5">
                            Somente taxa de matrícula integral
                        </p>
                        <p className="text-base font-black text-foreground mt-2">
                            R$ {baseEnrollmentFee.toFixed(2)}
                        </p>
                    </button>

                    {/* Trimester (50% off enrollment ONLY ON PIX + 3 upcoming months) */}
                    <button
                        type="button"
                        onClick={() => handleSelectPlan("trimester")}
                        disabled={!!createdInfo || !canTrimester}
                        className={`p-3.5 rounded-2xl border-2 text-left transition-all relative ${
                            selectedPlan === "trimester"
                                ? "border-blue-600 bg-blue-50/70 shadow-sm"
                                : "border-border bg-card hover:border-blue-400"
                        } disabled:opacity-50 disabled:cursor-not-allowed`}
                    >
                        <span className="inline-block text-[10px] font-extrabold bg-blue-600 text-white px-2 py-0.5 rounded-full mb-1">
                            50% MATRÍCULA NO PIX
                        </span>
                        <p className="font-bold text-sm text-foreground">Trimestre (3 meses)</p>
                        <p className="text-[11px] text-muted-foreground mt-0.5">
                            No Pix: meia matrícula + 3 meses
                        </p>
                        {canTrimester ? (
                            <p className="text-base font-black text-blue-700 mt-2">
                                R$ {trimesterSummary.totalAmount.toFixed(2)}
                            </p>
                        ) : (
                            <p className="text-[11px] text-amber-600 font-semibold mt-2">
                                Requer 3+ meses futuros
                            </p>
                        )}
                    </button>

                    {/* Semester (100% exempt enrollment ONLY ON PIX + 6 upcoming months) */}
                    <button
                        type="button"
                        onClick={() => handleSelectPlan("semester")}
                        disabled={!canSemester || !!createdInfo}
                        className={`p-3.5 rounded-2xl border-2 text-left transition-all relative ${
                            selectedPlan === "semester"
                                ? "border-emerald-600 bg-emerald-50/70 shadow-sm"
                                : "border-border bg-card hover:border-emerald-400"
                        } disabled:opacity-50 disabled:cursor-not-allowed`}
                    >
                        <span className="inline-flex items-center gap-1 text-[10px] font-extrabold bg-emerald-600 text-white px-2 py-0.5 rounded-full mb-1">
                            <Sparkles className="h-2.5 w-2.5" /> ISENTA NO PIX
                        </span>
                        <p className="font-bold text-sm text-foreground">Semestre (6 meses)</p>
                        <p className="text-[11px] text-muted-foreground mt-0.5">
                            No Pix: matrícula grátis + 6 meses
                        </p>
                        {canSemester ? (
                            <p className="text-base font-black text-emerald-700 mt-2">
                                R$ {semesterSummary.totalAmount.toFixed(2)}
                            </p>
                        ) : (
                            <p className="text-[11px] text-amber-600 font-semibold mt-2">
                                Requer 6+ meses futuros
                            </p>
                        )}
                    </button>
                </div>
            </div>

            {/* 2. Summary box & included upcoming disciplines */}
            <div className="bg-muted/40 border border-border rounded-2xl p-4 space-y-3">
                <div className="flex items-center justify-between gap-4">
                    <div>
                        <p className="text-xs font-bold text-muted-foreground uppercase tracking-widest">
                            {payMethod === "card" ? "Resumo no Cartão (Sem Descontos)" : "Resumo do Pacote Selecionado"}
                        </p>
                        <p className="text-xs text-muted-foreground mt-0.5">
                            {payMethod === "card" ? (
                                selectedPlan === "single"
                                    ? "Taxa de matrícula integral + taxas do cartão"
                                    : `Matrícula integral (R$ ${cardPlanSummary.enrollmentAmount.toFixed(2)}) + ${cardPlanSummary.includedMonths.length} mensalidades (R$ ${cardPlanSummary.monthlyTotal.toFixed(2)})`
                            ) : (
                                <>
                                    {selectedPlan === "single" && "Taxa de matrícula integral"}
                                    {selectedPlan === "trimester" &&
                                        `No Pix: matrícula 50% (R$ ${planSummary.enrollmentAmount.toFixed(2)}) + 3 mensalidades (R$ ${planSummary.monthlyTotal.toFixed(2)})`}
                                    {selectedPlan === "semester" &&
                                        `No Pix: Matrícula ISENTA (R$ 0,00) + 6 mensalidades (R$ ${planSummary.monthlyTotal.toFixed(2)})`}
                                </>
                            )}
                        </p>
                    </div>
                    <div className="text-right shrink-0">
                        <span className="text-2xl font-black text-foreground">
                            R$ {(payMethod === "card" ? (cardOption?.totalWithFees ?? cardPlanSummary.totalAmount) : planSummary.totalAmount).toFixed(2)}
                        </span>
                        {payMethod !== "card" && planSummary.enrollmentSavings > 0 && (
                            <p className="text-[11px] font-bold text-emerald-600">
                                Economia de R$ {planSummary.enrollmentSavings.toFixed(2)} no Pix
                            </p>
                        )}
                    </div>
                </div>

                {selectedPlan !== "single" && (
                    <div className="pt-2 border-t border-border/60 space-y-1.5">
                        <p className="text-[11px] font-bold text-foreground flex items-center gap-1.5">
                            <Calendar className="h-3.5 w-3.5 text-primary" />
                            Disciplinas incluídas (mês atual e seguintes):
                        </p>
                        {previewLoading ? (
                            <div className="flex items-center gap-2 text-xs text-muted-foreground">
                                <Loader2 className="h-3.5 w-3.5 animate-spin" /> Carregando grade...
                            </div>
                        ) : (
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                                {planSummary.includedMonths.map((item) => (
                                    <div
                                        key={item.disciplineId}
                                        className="text-[11px] bg-background border border-border rounded-lg px-2.5 py-1.5 flex items-center justify-between gap-2"
                                    >
                                        <span className="truncate font-medium text-foreground">
                                            {item.name}
                                        </span>
                                        <span className="text-muted-foreground font-mono shrink-0">
                                            {formatMonthLabel(item.dueDate)}
                                        </span>
                                    </div>
                                ))}
                            </div>
                        )}
                        <p className="text-[10px] text-muted-foreground">
                            Descontos de matrícula e pacotes valem exclusivamente para pagamento no Pix. No cartão, aplica-se valor integral com repasse das taxas Asaas.
                            {pastCount > 0 &&
                                ` ${pastCount} disciplina(s) de meses anteriores serão geradas como desabilitadas automaticamente.`}
                        </p>
                    </div>
                )}
            </div>

            {activeError && (
                <div className="bg-red-50 border border-red-200 text-red-700 rounded-xl px-4 py-3 text-sm flex items-center gap-2">
                    <AlertCircle className="h-4 w-4 shrink-0" />
                    <span>{activeError}</span>
                </div>
            )}

            {/* 3. Payment Method Selection or Active Session */}
            {!payMethod ? (
                <div className="space-y-2.5">
                    <p className="text-xs font-bold text-muted-foreground uppercase tracking-widest">
                        2. Como deseja pagar agora?
                    </p>

                    <button
                        type="button"
                        onClick={handleStartPix}
                        disabled={creating || generatingMethod !== null}
                        className="w-full flex items-center gap-3 border-2 border-green-600 bg-green-50/70 hover:bg-green-100/80 rounded-2xl p-4 transition-all text-left disabled:opacity-60"
                    >
                        <div className="h-11 w-11 bg-green-600 rounded-xl flex items-center justify-center text-white shrink-0">
                            {generatingMethod === "pix" ? (
                                <Loader2 className="h-6 w-6 animate-spin" />
                            ) : (
                                <QrCode className="h-6 w-6" />
                            )}
                        </div>
                        <div className="flex-1">
                            <p className="font-bold text-green-800">Pagar com Pix Automático</p>
                            <p className="text-xs text-green-700/80">
                                QR Code instantâneo • Liberação automática após o pagamento
                            </p>
                        </div>
                    </button>

                    <button
                        type="button"
                        onClick={() => {
                            setLocalError(null)
                            onClearError?.()
                            setPayMethod("card")
                        }}
                        disabled={creating || generatingMethod !== null}
                        className="w-full flex items-center gap-3 border-2 border-blue-600 bg-blue-50/70 hover:bg-blue-100/80 rounded-2xl p-4 transition-all text-left disabled:opacity-60"
                    >
                        <div className="h-11 w-11 bg-blue-600 rounded-xl flex items-center justify-center text-white shrink-0">
                            <CreditCard className="h-6 w-6" />
                        </div>
                        <div className="flex-1">
                            <p className="font-bold text-blue-800">
                                Cartão de Crédito • Checkout Asaas (até 12x)
                            </p>
                            <p className="text-xs text-blue-700/80">
                                Base R$ {cardPlanSummary.totalAmount.toFixed(2)} (sem descontos) + taxas de operação e parcelamento Asaas
                            </p>
                        </div>
                    </button>

                    {selectedPlan === "single" && (
                        <button
                            type="button"
                            onClick={onPayLater}
                            disabled={creating || generatingMethod !== null}
                            className="w-full flex items-center gap-3 border-2 border-amber-500 bg-amber-50/70 hover:bg-amber-100/80 rounded-2xl p-4 transition-all text-left disabled:opacity-60"
                        >
                            <div className="h-11 w-11 bg-amber-500 rounded-xl flex items-center justify-center text-white shrink-0">
                                {creating ? (
                                    <Loader2 className="h-6 w-6 animate-spin" />
                                ) : (
                                    <Clock className="h-6 w-6" />
                                )}
                            </div>
                            <div className="flex-1">
                                <p className="font-bold text-amber-800">
                                    Efetuar matrícula e pagar depois
                                </p>
                                <p className="text-xs text-amber-700/80">
                                    Sua vaga fica reservada por até 5 dias até a compensação
                                </p>
                            </div>
                        </button>
                    )}
                </div>
            ) : payMethod === "pix" ? (
                <div className="border-2 border-green-200 bg-white rounded-2xl p-5 space-y-4 shadow-sm">
                    <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5">
                            <QrCode className="h-6 w-6 text-green-600" />
                            <div>
                                <p className="font-bold text-green-800">Pix Automático gerado</p>
                                {createdInfo && (
                                    <p className="text-xs text-muted-foreground">
                                        Matrícula nº {createdInfo.enrollmentNumber}
                                    </p>
                                )}
                            </div>
                        </div>
                        <span className="font-black text-green-700">
                            R$ {planSummary.totalAmount.toFixed(2)}
                        </span>
                    </div>

                    {generatingMethod === "pix" ? (
                        <div className="py-8 flex flex-col items-center gap-2 text-muted-foreground text-sm">
                            <Loader2 className="h-7 w-7 animate-spin text-green-600" />
                            Gerando matrícula e QR Code Pix...
                        </div>
                    ) : pixData?.copyPaste ? (
                        <div className="space-y-3">
                            {pixData.qrcode && (
                                <div className="flex justify-center">
                                    <img
                                        src={`data:image/png;base64,${pixData.qrcode}`}
                                        alt="QR Code Pix"
                                        className="w-48 h-48 border rounded-xl p-2 bg-white shadow-sm"
                                    />
                                </div>
                            )}
                            <p className="text-xs font-mono break-all bg-muted p-3 rounded-xl text-center text-muted-foreground">
                                {pixData.copyPaste}
                            </p>
                            <button
                                type="button"
                                onClick={async () => {
                                    await navigator.clipboard.writeText(pixData.copyPaste)
                                    setPixCopied(true)
                                    setTimeout(() => setPixCopied(false), 2500)
                                }}
                                className="w-full bg-green-600 hover:bg-green-700 text-white font-bold py-3 rounded-xl flex items-center justify-center gap-2 text-sm transition-all"
                            >
                                <Copy className="h-4 w-4" />
                                {pixCopied ? "Código Pix Copiado!" : "Copiar Código Pix"}
                            </button>

                            <div className="flex items-center justify-center gap-2 bg-green-50 border border-green-200 rounded-xl py-2.5 px-3">
                                <Loader2 className="h-4 w-4 text-green-600 animate-spin" />
                                <p className="text-xs text-green-700 font-medium">
                                    Aguardando confirmação automática...
                                </p>
                            </div>

                            <div className="grid grid-cols-2 gap-2">
                                <button
                                    type="button"
                                    onClick={() => checkPaymentStatus(true)}
                                    disabled={checkingStatus}
                                    className="py-2.5 px-3 rounded-xl border border-green-300 text-green-700 hover:bg-green-50 font-bold text-xs flex items-center justify-center gap-1.5"
                                >
                                    <RefreshCw className={`h-3.5 w-3.5 ${checkingStatus ? "animate-spin" : ""}`} />
                                    {checkingStatus ? "Verificando..." : "Já paguei • Verificar"}
                                </button>
                                {createdInfo && (
                                    <button
                                        type="button"
                                        onClick={() => onWhatsAppConfirm(createdInfo.enrollmentNumber)}
                                        className="py-2.5 px-3 rounded-xl bg-green-500 hover:bg-green-600 text-white font-bold text-xs flex items-center justify-center gap-1.5"
                                    >
                                        <MessageCircle className="h-3.5 w-3.5" /> WhatsApp
                                    </button>
                                )}
                            </div>
                        </div>
                    ) : pixKey ? (
                        <div className="space-y-2 text-xs text-muted-foreground">
                            <p className="font-semibold">Chave Pix alternativa:</p>
                            <code className="block bg-muted p-2.5 rounded-lg break-all">{pixKey}</code>
                        </div>
                    ) : null}

                    <button
                        type="button"
                        onClick={() => {
                            setPayMethod(null)
                            setPixData(null)
                        }}
                        className="w-full text-xs text-muted-foreground hover:text-foreground font-semibold py-1"
                    >
                        ← Escolher outra forma de pagamento
                    </button>
                </div>
            ) : (
                <div className="border-2 border-blue-200 bg-white rounded-2xl p-5 space-y-4 shadow-sm">
                    <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5">
                            <CreditCard className="h-6 w-6 text-blue-600" />
                            <div>
                                <p className="font-bold text-blue-800">Checkout Asaas • Cartão</p>
                                {createdInfo && (
                                    <p className="text-xs text-muted-foreground">
                                        Matrícula nº {createdInfo.enrollmentNumber}
                                    </p>
                                )}
                            </div>
                        </div>
                        <span className="font-black text-blue-700">
                            R$ {(checkoutData?.totalValue ?? cardOption?.totalWithFees ?? cardPlanSummary.totalAmount).toFixed(2)}
                        </span>
                    </div>

                    {generatingMethod === "card" ? (
                        <div className="py-8 flex flex-col items-center gap-2 text-muted-foreground text-sm">
                            <Loader2 className="h-7 w-7 animate-spin text-blue-600" />
                            Preparando Checkout Asaas...
                        </div>
                    ) : checkoutData ? (
                        <div className="space-y-3">
                            <p className="text-xs text-muted-foreground leading-relaxed">
                                Checkout gerado em {checkoutData.selectedInstallments}x (Total R$ {checkoutData.totalValue.toFixed(2)} com taxas repassadas). Conclua no ambiente oficial do Asaas; sua matrícula será confirmada automaticamente.
                            </p>

                            <a
                                href={checkoutData.checkoutUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="w-full bg-blue-600 hover:bg-blue-700 text-white font-bold py-3.5 rounded-xl flex items-center justify-center gap-2 text-sm shadow-md transition-all"
                            >
                                <ExternalLink className="h-4 w-4" /> Abrir Checkout Asaas
                            </a>

                            <div className="flex items-center justify-center gap-2 bg-blue-50 border border-blue-200 rounded-xl py-2.5 px-3">
                                <Loader2 className="h-4 w-4 text-blue-600 animate-spin" />
                                <p className="text-xs text-blue-700 font-medium">
                                    Aguardando confirmação automática...
                                </p>
                            </div>

                            <div className="grid grid-cols-2 gap-2">
                                <button
                                    type="button"
                                    onClick={() => checkPaymentStatus(true)}
                                    disabled={checkingStatus}
                                    className="py-2.5 px-3 rounded-xl border border-blue-300 text-blue-700 hover:bg-blue-50 font-bold text-xs flex items-center justify-center gap-1.5"
                                >
                                    <RefreshCw className={`h-3.5 w-3.5 ${checkingStatus ? "animate-spin" : ""}`} />
                                    {checkingStatus ? "Verificando..." : "Já paguei • Verificar"}
                                </button>
                                {createdInfo && (
                                    <button
                                        type="button"
                                        onClick={() => onWhatsAppConfirm(createdInfo.enrollmentNumber)}
                                        className="py-2.5 px-3 rounded-xl bg-green-600 hover:bg-green-700 text-white font-bold text-xs flex items-center justify-center gap-1.5"
                                    >
                                        <CheckCircle2 className="h-3.5 w-3.5" /> Falar no WhatsApp
                                    </button>
                                )}
                            </div>
                        </div>
                    ) : (
                        <div className="space-y-3">
                            <CardInstallmentSelector
                                netAmount={cardPlanSummary.totalAmount}
                                selectedInstallments={selectedInstallments}
                                onSelectInstallments={setSelectedInstallments}
                                onOptionChange={(opt) => setCardOption(opt)}
                                variant="light"
                            />
                            <button
                                type="button"
                                onClick={handleStartCheckout}
                                disabled={creating || generatingMethod !== null}
                                className="w-full bg-blue-600 hover:bg-blue-700 text-white font-bold py-3.5 rounded-xl flex items-center justify-center gap-2 text-sm shadow-md transition-all disabled:opacity-60"
                            >
                                <CreditCard className="h-4 w-4" /> Ir para Checkout Asaas ({selectedInstallments}x)
                            </button>
                        </div>
                    )}

                    <button
                        type="button"
                        onClick={() => {
                            setPayMethod(null)
                            setCheckoutData(null)
                        }}
                        className="w-full text-xs text-muted-foreground hover:text-foreground font-semibold py-1"
                    >
                        ← Escolher outra forma de pagamento
                    </button>
                </div>
            )}
        </div>
    )
}

