export type EnrollmentPlan = "single" | "trimester" | "semester"
export type PaymentMethod = "pix" | "card"

export interface AsaasCardFeeTable {
    operationValue: number
    oneInstallmentPercentage: number
    upToSixInstallmentsPercentage: number
    upToTwelveInstallmentsPercentage: number
    upToTwentyOneInstallmentsPercentage?: number
}

export interface CardInstallmentOption {
    count: number
    feePercentage: number
    operationFee: number
    feeAmount: number
    totalWithFees: number
    installmentValue: number
}

export function getCardPercentageForInstallments(
    installments: number,
    fees: AsaasCardFeeTable
): number {
    if (installments <= 1) return Number(fees.oneInstallmentPercentage || 0)
    if (installments <= 6) return Number(fees.upToSixInstallmentsPercentage || 0)
    if (installments <= 12) return Number(fees.upToTwelveInstallmentsPercentage || 0)
    return Number(fees.upToTwentyOneInstallmentsPercentage ?? fees.upToTwelveInstallmentsPercentage ?? 0)
}

export function calculateCardGrossUp(
    netAmount: number,
    installments: number,
    fees: AsaasCardFeeTable
): CardInstallmentOption {
    const safeCount = Math.max(1, Math.min(21, Math.trunc(installments)))
    const safeNet = Number(Math.max(0, netAmount).toFixed(2))
    const feePercentage = Number(getCardPercentageForInstallments(safeCount, fees).toFixed(2))
    const operationFee = Number(Math.max(0, fees.operationValue ?? 0.49).toFixed(2))

    if (safeNet <= 0) {
        return {
            count: safeCount,
            feePercentage,
            operationFee,
            feeAmount: 0,
            totalWithFees: 0,
            installmentValue: 0,
        }
    }

    const rate = feePercentage / 100
    const denom = 1 - rate
    const totalWithFees = denom > 0
        ? Number(((safeNet + operationFee) / denom).toFixed(2))
        : Number((safeNet + operationFee).toFixed(2))
    const feeAmount = Number(Math.max(0, totalWithFees - safeNet).toFixed(2))
    const installmentValue = Number((totalWithFees / safeCount).toFixed(2))

    return {
        count: safeCount,
        feePercentage,
        operationFee,
        feeAmount,
        totalWithFees,
        installmentValue,
    }
}

export function buildCardInstallmentOptions(
    netAmount: number,
    fees: AsaasCardFeeTable,
    maxAllowed = 12
): CardInstallmentOption[] {
    const safeMax = Math.max(1, Math.min(maxAllowed, Math.floor(netAmount / 5) || 1))
    const list: CardInstallmentOption[] = []
    for (let count = 1; count <= safeMax; count++) {
        const option = calculateCardGrossUp(netAmount, count, fees)
        if (count > 1 && option.installmentValue < 5) break
        list.push(option)
    }
    return list
}

const MONTH_NAME_MAP: Record<string, number> = {
    jan: 1,
    janeiro: 1,
    fev: 2,
    fevereiro: 2,
    mar: 3,
    marco: 3,
    abr: 4,
    abril: 4,
    mai: 5,
    maio: 5,
    jun: 6,
    junho: 6,
    jul: 7,
    julho: 7,
    ago: 8,
    agosto: 8,
    set: 9,
    setembro: 9,
    out: 10,
    outubro: 10,
    nov: 11,
    novembro: 11,
    dez: 12,
    dezembro: 12,
}

export function parseMonthNumber(raw?: string | number | null): number {
    if (typeof raw === "number" && Number.isFinite(raw)) {
        return Math.min(12, Math.max(1, Math.trunc(raw)))
    }
    const str = String(raw ?? "").trim()
    if (!str) return 1

    const numeric = parseInt(str, 10)
    if (!Number.isNaN(numeric) && numeric >= 1 && numeric <= 12) {
        return numeric
    }

    const normalized = str
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
    return MONTH_NAME_MAP[normalized] || MONTH_NAME_MAP[normalized.slice(0, 3)] || 1
}

export function getCurrentYearMonthBR(date: Date = new Date()): string {
    return new Intl.DateTimeFormat("en-CA", {
        timeZone: "America/Sao_Paulo",
        year: "numeric",
        month: "2-digit",
    }).format(date)
}

export function toYearMonthBR(input?: string | Date | null): string {
    if (!input) return getCurrentYearMonthBR()
    if (typeof input === "string") {
        // Date-only strings like "2026-11-10" or "2026-11" should not suffer UTC midnight shift
        const ymMatch = input.trim().match(/^(\d{4}-\d{2})/)
        if (ymMatch && input.length <= 10) {
            return ymMatch[1]
        }
        const parsed = new Date(input)
        if (!Number.isNaN(parsed.getTime())) {
            return getCurrentYearMonthBR(parsed)
        }
        return ymMatch ? ymMatch[1] : getCurrentYearMonthBR()
    }
    return getCurrentYearMonthBR(input)
}

export function buildDisciplineDueDate(
    yearRaw?: string | number | null,
    monthRaw?: string | number | null
): string {
    const year = parseInt(String(yearRaw || "2026"), 10) || 2026
    const monthNum = parseMonthNumber(monthRaw)
    const mm = String(monthNum).padStart(2, "0")
    return `${year}-${mm}-10`
}

export function isMonthBefore(
    chargeDueDate?: string | null,
    referenceDateOrYM?: string | Date | null
): boolean {
    if (!chargeDueDate) return false
    const chargeYM = toYearMonthBR(chargeDueDate)
    const refYM = toYearMonthBR(referenceDateOrYM)
    return chargeYM < refYM
}

export function isCurrentOrFutureMonth(
    chargeDueDate?: string | null,
    now: Date = new Date()
): boolean {
    if (!chargeDueDate) return false
    return toYearMonthBR(chargeDueDate) >= getCurrentYearMonthBR(now)
}

export function pickPackageDisciplineCharges<
    T extends {
        type?: string | null
        status?: string | null
        dueDate?: string | null
        due_date?: string | null
    }
>(charges: T[], count: 3 | 6, now: Date = new Date()): T[] {
    const currentYM = getCurrentYearMonthBR(now)
    return [...charges]
        .filter((c) => {
            if (c.type && c.type !== "monthly") return false
            if (c.status && c.status !== "pending" && c.status !== "late") return false
            const due = c.dueDate ?? c.due_date
            if (!due) return false
            return toYearMonthBR(due) >= currentYM
        })
        .sort((a, b) => {
            const da = a.dueDate ?? a.due_date ?? ""
            const db = b.dueDate ?? b.due_date ?? ""
            return da.localeCompare(db)
        })
        .slice(0, count)
}

/**
 * Single source of truth for the 5% multi-month discount rule:
 * - Discounts apply ONLY on Pix (`paymentMethod !== "card"`).
 * - Enrollment packages (Trimestre/Semestre at enrollment, or any charge batch while student is pending / includes enrollment fee) do NOT get the 5% discount.
 * - Already-enrolled (active) students paying via Pix with 2+ monthly charges receive 5% off.
 */
export function calculateChargesTotal(
    charges: Array<{ type?: string | null; amount: number | string }>,
    options?: {
        studentStatus?: string | null
        disableDiscount?: boolean
        paymentMethod?: PaymentMethod
    }
): {
    totalAmount: number
    finalAmount: number
    hasDiscount: boolean
    discountAmount: number
    monthlyCount: number
} {
    const totalAmount = Number(
        charges.reduce((acc, curr) => acc + Number(curr.amount || 0), 0).toFixed(2)
    )
    const hasEnrollmentCharge = charges.some((c) => c.type === "enrollment")
    const isInEnrollmentAct = hasEnrollmentCharge || options?.studentStatus === "pending"
    const isCardPayment = options?.paymentMethod === "card"
    const monthlyCount = charges.filter((c) => c.type === "monthly").length
    const hasDiscount =
        !options?.disableDiscount && !isCardPayment && !isInEnrollmentAct && monthlyCount >= 2
    const finalAmount = hasDiscount ? Number((totalAmount * 0.95).toFixed(2)) : totalAmount
    const discountAmount = Number((totalAmount - finalAmount).toFixed(2))

    return {
        totalAmount,
        finalAmount,
        hasDiscount,
        discountAmount,
        monthlyCount,
    }
}

export function calculateEnrollmentPlanSummary<
    T extends {
        type?: string | null
        status?: string | null
        dueDate?: string | null
        due_date?: string | null
        amount: number
    }
>(params: {
    plan: EnrollmentPlan
    baseEnrollmentFee: number
    monthlyCharges: T[]
    paymentMethod?: PaymentMethod
    now?: Date
}): {
    plan: EnrollmentPlan
    enrollmentAmount: number
    isEnrollmentExempt: boolean
    includedMonths: T[]
    monthlyTotal: number
    totalAmount: number
    enrollmentSavings: number
} {
    const {
        plan,
        baseEnrollmentFee,
        monthlyCharges,
        paymentMethod = "pix",
        now = new Date(),
    } = params
    const isCard = paymentMethod === "card"

    if (plan === "trimester") {
        const includedMonths = pickPackageDisciplineCharges(monthlyCharges, 3, now)
        const enrollmentAmount = isCard
            ? Number(baseEnrollmentFee.toFixed(2))
            : Number((baseEnrollmentFee * 0.5).toFixed(2))
        const monthlyTotal = Number(
            includedMonths.reduce((s, c) => s + Number(c.amount || 0), 0).toFixed(2)
        )
        return {
            plan,
            enrollmentAmount,
            isEnrollmentExempt: false,
            includedMonths,
            monthlyTotal,
            totalAmount: Number((enrollmentAmount + monthlyTotal).toFixed(2)),
            enrollmentSavings: Number((baseEnrollmentFee - enrollmentAmount).toFixed(2)),
        }
    }

    if (plan === "semester") {
        const includedMonths = pickPackageDisciplineCharges(monthlyCharges, 6, now)
        const monthlyTotal = Number(
            includedMonths.reduce((s, c) => s + Number(c.amount || 0), 0).toFixed(2)
        )
        const enrollmentAmount = isCard ? Number(baseEnrollmentFee.toFixed(2)) : 0
        const isEnrollmentExempt = !isCard
        return {
            plan,
            enrollmentAmount,
            isEnrollmentExempt,
            includedMonths,
            monthlyTotal,
            totalAmount: Number((enrollmentAmount + monthlyTotal).toFixed(2)),
            enrollmentSavings: isCard ? 0 : Number(baseEnrollmentFee.toFixed(2)),
        }
    }

    return {
        plan: "single",
        enrollmentAmount: Number(baseEnrollmentFee.toFixed(2)),
        isEnrollmentExempt: false,
        includedMonths: [],
        monthlyTotal: 0,
        totalAmount: Number(baseEnrollmentFee.toFixed(2)),
        enrollmentSavings: 0,
    }
}

