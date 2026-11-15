"use client"

import { useEffect, useMemo, useState } from "react"
import { Loader2, Info } from "lucide-react"
import type { CardInstallmentOption } from "@/lib/tuition"

interface CardInstallmentSelectorProps {
    chargeIds?: string[]
    netAmount?: number
    selectedInstallments: number
    onSelectInstallments: (count: number) => void
    onOptionChange?: (option: CardInstallmentOption | null, baseNetAmount: number) => void
    variant?: "light" | "dark"
}

export function CardInstallmentSelector({
    chargeIds,
    netAmount,
    selectedInstallments,
    onSelectInstallments,
    onOptionChange,
    variant = "light",
}: CardInstallmentSelectorProps) {
    const [loading, setLoading] = useState(true)
    const [error, setError] = useState<string | null>(null)
    const [baseNetAmount, setBaseNetAmount] = useState<number>(netAmount || 0)
    const [options, setOptions] = useState<CardInstallmentOption[]>([])

    const serializedIds = useMemo(() => (chargeIds || []).join(","), [chargeIds])

    useEffect(() => {
        let active = true
        async function loadSimulation() {
            if (!serializedIds && (!netAmount || netAmount <= 0)) {
                setLoading(false)
                return
            }
            setLoading(true)
            setError(null)
            try {
                const payload = serializedIds
                    ? { chargeIds: serializedIds.split(",") }
                    : { netAmount }
                const res = await fetch("/api/asaas/simulate-card", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify(payload),
                })
                const data = await res.json()
                if (!res.ok) throw new Error(data.error || "Erro ao calcular parcelas.")
                if (!active) return
                const list: CardInstallmentOption[] = data.installments || []
                const resolvedNet = Number(data.netAmount ?? netAmount ?? 0)
                setBaseNetAmount(resolvedNet)
                setOptions(list)

                const maxCount = list.length > 0 ? list[list.length - 1].count : 1
                const clamped = Math.min(maxCount, Math.max(1, selectedInstallments))
                if (clamped !== selectedInstallments) {
                    onSelectInstallments(clamped)
                }
                const picked = list.find((o) => o.count === clamped) || list[0] || null
                onOptionChange?.(picked, resolvedNet)
            } catch (err: any) {
                if (active) setError(err.message || "Falha ao simular parcelamento.")
            } finally {
                if (active) setLoading(false)
            }
        }
        loadSimulation()
        return () => {
            active = false
        }
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [serializedIds, netAmount])

    const activeOption =
        options.find((o) => o.count === selectedInstallments) || options[0] || null

    useEffect(() => {
        if (!loading && activeOption) {
            onOptionChange?.(activeOption, baseNetAmount)
        }
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [selectedInstallments, options])

    const isDark = variant === "dark"

    if (loading) {
        return (
            <div className={`rounded-xl p-4 flex items-center justify-center gap-2 text-xs ${isDark ? "bg-white/5 text-slate-300 border border-white/10" : "bg-muted/40 text-muted-foreground border border-border"}`}>
                <Loader2 className="h-4 w-4 animate-spin" /> Calculando taxas de cartão e parcelas...
            </div>
        )
    }

    if (error) {
        return (
            <div className={`rounded-xl p-3 text-xs ${isDark ? "bg-red-500/15 text-red-300 border border-red-500/30" : "bg-red-50 text-red-700 border border-red-200"}`}>
                {error}
            </div>
        )
    }

    if (options.length === 0) return null

    return (
        <div className={`rounded-2xl p-4 space-y-3 border ${isDark ? "bg-white/5 border-white/15 text-white" : "bg-blue-50/50 border-blue-200 text-foreground"}`}>
            <div className="space-y-1.5">
                <label className={`text-xs font-bold uppercase tracking-wider block ${isDark ? "text-slate-300" : "text-blue-900"}`}>
                    Escolha o parcelamento no Cartão
                </label>
                <select
                    value={activeOption?.count || 1}
                    onChange={(e) => onSelectInstallments(Number(e.target.value))}
                    className={`w-full rounded-xl px-3 py-2.5 text-sm font-semibold border outline-none ${
                        isDark
                            ? "bg-slate-900 border-white/20 text-white"
                            : "bg-white border-blue-200 text-foreground"
                    }`}
                >
                    {options.map((opt) => (
                        <option key={opt.count} value={opt.count}>
                            {opt.count === 1
                                ? `1x à vista — R$ ${opt.totalWithFees.toFixed(2)}`
                                : `${opt.count}x de R$ ${opt.installmentValue.toFixed(2)} — Total R$ ${opt.totalWithFees.toFixed(2)}`}
                        </option>
                    ))}
                </select>
            </div>

            {activeOption && (
                <div className={`text-xs space-y-1 pt-2 border-t ${isDark ? "border-white/10 text-slate-300" : "border-blue-200/70 text-slate-600"}`}>
                    <div className="flex justify-between">
                        <span>Valor das faturas (sem descontos):</span>
                        <span className="font-semibold">R$ {baseNetAmount.toFixed(2)}</span>
                    </div>
                    <div className="flex justify-between">
                        <span>Taxas Asaas ({activeOption.feePercentage.toFixed(2)}% + R$ {activeOption.operationFee.toFixed(2)}):</span>
                        <span className="font-semibold">+ R$ {activeOption.feeAmount.toFixed(2)}</span>
                    </div>
                    <div className={`flex justify-between font-bold text-sm pt-1 ${isDark ? "text-white" : "text-blue-900"}`}>
                        <span>Total no Cartão ({activeOption.count}x):</span>
                        <span>R$ {activeOption.totalWithFees.toFixed(2)}</span>
                    </div>
                    <p className={`text-[11px] flex items-center gap-1 pt-1 ${isDark ? "text-amber-300/90" : "text-amber-700"}`}>
                        <Info className="h-3.5 w-3.5 shrink-0" />
                        Descontos valem apenas no Pix. Taxas do cartão repassadas ao aluno.
                    </p>
                </div>
            )}
        </div>
    )
}

