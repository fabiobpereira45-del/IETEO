import type { SupabaseClient } from "@supabase/supabase-js"
import {
    type AsaasCardFeeTable,
    type PaymentMethod,
    calculateChargesTotal,
} from "@/lib/tuition"

export const DEFAULT_ASAAS_CARD_FEES: AsaasCardFeeTable = {
    operationValue: 0.49,
    oneInstallmentPercentage: 2.99,
    upToSixInstallmentsPercentage: 3.49,
    upToTwelveInstallmentsPercentage: 3.99,
    upToTwentyOneInstallmentsPercentage: 4.29,
}

/**
 * Retrieves current Asaas credit card operational and installment fee percentages.
 */
export async function fetchAsaasCardFeeTable(
    baseUrl: string,
    apiKey: string
): Promise<AsaasCardFeeTable> {
    try {
        const res = await fetch(`${baseUrl}/myAccount/fees`, {
            headers: { access_token: apiKey },
        })
        if (!res.ok) return DEFAULT_ASAAS_CARD_FEES
        const body = await res.json()
        const cc = body?.payment?.creditCard
        if (!cc) return DEFAULT_ASAAS_CARD_FEES

        const expRaw = cc.discountExpiration
            ? String(cc.discountExpiration).replace(" ", "T")
            : null
        const discountActive =
            Boolean(cc.hasValidDiscount) &&
            (!expRaw || new Date(expRaw).getTime() > Date.now())

        return {
            operationValue: Number(cc.operationValue ?? DEFAULT_ASAAS_CARD_FEES.operationValue),
            oneInstallmentPercentage: Number(
                (discountActive ? cc.discountOneInstallmentPercentage : undefined) ??
                    cc.oneInstallmentPercentage ??
                    DEFAULT_ASAAS_CARD_FEES.oneInstallmentPercentage
            ),
            upToSixInstallmentsPercentage: Number(
                (discountActive ? cc.discountUpToSixInstallmentsPercentage : undefined) ??
                    cc.upToSixInstallmentsPercentage ??
                    DEFAULT_ASAAS_CARD_FEES.upToSixInstallmentsPercentage
            ),
            upToTwelveInstallmentsPercentage: Number(
                (discountActive ? cc.discountUpToTwelveInstallmentsPercentage : undefined) ??
                    cc.upToTwelveInstallmentsPercentage ??
                    DEFAULT_ASAAS_CARD_FEES.upToTwelveInstallmentsPercentage
            ),
            upToTwentyOneInstallmentsPercentage: Number(
                (discountActive ? cc.discountUpToTwentyOneInstallmentsPercentage : undefined) ??
                    cc.upToTwentyOneInstallmentsPercentage ??
                    DEFAULT_ASAAS_CARD_FEES.upToTwentyOneInstallmentsPercentage
            ),
        }
    } catch {
        return DEFAULT_ASAAS_CARD_FEES
    }
}

/**
 * Validates Brazilian CPF check digits and rejects repeated-digit sequences
 * that Asaas rejects on customer creation.
 */
export function isValidCpf(raw?: string | null): boolean {
    if (!raw) return false
    const cpf = String(raw).replace(/\D/g, "")
    if (cpf.length !== 11) return false
    if (/^(\d)\1{10}$/.test(cpf)) return false

    let sum = 0
    for (let i = 0; i < 9; i++) sum += parseInt(cpf[i]) * (10 - i)
    let d1 = (sum * 10) % 11
    if (d1 === 10) d1 = 0
    if (d1 !== parseInt(cpf[9])) return false

    sum = 0
    for (let i = 0; i < 10; i++) sum += parseInt(cpf[i]) * (11 - i)
    let d2 = (sum * 10) % 11
    if (d2 === 10) d2 = 0
    return d2 === parseInt(cpf[10])
}

export function getAsaasBaseUrl(mode?: string | null): string {
    return mode === "production"
        ? "https://api.asaas.com/v3"
        : "https://api-sandbox.asaas.com/v3"
}

export function getAsaasCheckoutUrl(checkoutId: string, mode?: string | null): string {
    const origin = mode === "production"
        ? "https://www.asaas.com"
        : "https://sandbox.asaas.com"
    return `${origin}/checkoutSession/show?id=${checkoutId}`
}

export function buildCheckoutPaymentTag(checkoutId: string, externalReference: string): string {
    return `checkout:${checkoutId}:${externalReference}`
}

export function parseCheckoutPaymentTag(
    asaasPaymentId?: string | null
): { checkoutId: string; externalReference: string } | null {
    if (!asaasPaymentId || !asaasPaymentId.startsWith("checkout:")) return null
    const parts = asaasPaymentId.split(":")
    if (parts.length < 3) return null
    return {
        checkoutId: parts[1],
        externalReference: parts.slice(2).join(":"),
    }
}

export function calculateFinalAmount(
    charges: any[],
    studentStatus?: string | null,
    paymentMethod: PaymentMethod = "pix"
): number {
    return calculateChargesTotal(charges, { studentStatus, paymentMethod }).finalAmount
}

export function resolveAsaasDueDate(charges: any[]): string {
    let dueDate = charges[0]?.due_date || new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString().split("T")[0]
    const todayStr = new Date().toISOString().split("T")[0]
    if (dueDate < todayStr) {
        dueDate = todayStr
    }
    return dueDate
}

export function resolvePaymentMethod(billingType?: string | null): "cartao" | "pix" | "other" {
    if (billingType === "CREDIT_CARD") return "cartao"
    if (billingType === "PIX") return "pix"
    return "other"
}

export interface AsaasChargeContext {
    charges: any[]
    config: { api_key: string; mode: string }
    baseUrl: string
    student: any
    asaasCustomerId: string
    finalAmount: number
    dueDate: string
    description: string
}

/**
 * Shared preparation step for creating an Asaas charge (Pix or Credit Card):
 * validates charge IDs, loads Asaas config, validates student CPF, and resolves the Asaas customer.
 */
export async function prepareAsaasChargeContext(
    supabase: SupabaseClient,
    ids: string[],
    errorContextLabel = "a cobrança",
    options?: { paymentMethod?: PaymentMethod }
): Promise<{ ok: true; data: AsaasChargeContext } | { ok: false; error: string; status: number }> {
    if (!ids || ids.length === 0) {
        return { ok: false, error: "Nenhuma fatura selecionada.", status: 400 }
    }

    const { data: charges, error: chargeErr } = await supabase
        .from("financial_charges")
        .select("*")
        .in("id", ids)

    if (chargeErr || !charges || charges.length === 0) {
        return { ok: false, error: "Fatura(s) não encontrada(s).", status: 404 }
    }
    if (charges.some((c: any) => c.status === "paid")) {
        return { ok: false, error: "Uma ou mais faturas já estão pagas.", status: 400 }
    }
    if (charges.some((c: any) => c.status === "cancelled" || c.status === "isento" || c.status === "bolsa100")) {
        return { ok: false, error: "Uma ou mais faturas selecionadas estão desabilitadas ou isentas.", status: 400 }
    }

    const { data: config, error: configErr } = await supabase
        .from("asaas_config")
        .select("*")
        .limit(1)
        .single()

    if (configErr || !config || !config.api_key) {
        return { ok: false, error: "API Key do Asaas não configurada pelo administrador.", status: 500 }
    }

    const baseUrl = getAsaasBaseUrl(config.mode)

    // Validate the API key early by calling a lightweight Asaas endpoint
    try {
        const keyCheckRes = await fetch(`${baseUrl}/myAccount/status`, {
            headers: { access_token: config.api_key },
        })
        if (keyCheckRes.status === 401 || keyCheckRes.status === 403) {
            return {
                ok: false,
                error: "A chave de API do Asaas está inválida ou expirada. Verifique as configurações no painel administrativo.",
                status: 500,
            }
        }
    } catch {
        // Network error – continue and let subsequent calls surface the real problem
    }

    const { data: student } = await supabase
        .from("students")
        .select("*")
        .eq("id", charges[0].student_id)
        .single()

    if (!student) {
        return {
            ok: false,
            error: "Esta fatura não está vinculada a um aluno. Procure a secretaria para regularizar o cadastro.",
            status: 400,
        }
    }

    const paymentMethod: PaymentMethod = options?.paymentMethod || "pix"
    const finalAmount = calculateFinalAmount(charges, student.status, paymentMethod)

    if (!isValidCpf(student.cpf)) {
        return {
            ok: false,
            error: `Não foi possível gerar ${errorContextLabel} porque o CPF do seu cadastro está incompleto ou incorreto. Entre em contato com a secretaria para corrigir o CPF e tente novamente.`,
            status: 400,
        }
    }

    const cleanCpf = String(student.cpf).replace(/\D/g, "")
    let asaasCustomerId: string | null = null

    const searchRes = await fetch(`${baseUrl}/customers?cpfCnpj=${cleanCpf}`, {
        headers: { access_token: config.api_key },
    })
    const searchBody = await searchRes.json()

    // Helper: normalize a phone number to digits only (at least 10 digits for Asaas)
    const normalizePhone = (raw?: string | null): string | null => {
        if (!raw) return null
        const digits = String(raw).replace(/\D/g, "")
        return digits.length >= 10 ? digits : null
    }

    if (searchBody?.data?.length > 0) {
        const existingCustomer = searchBody.data[0]
        asaasCustomerId = existingCustomer.id

        // The Asaas Checkout API requires the customer to have email, phone AND address.
        // Patch any missing fields now so the checkout request succeeds.
        const missingFields: Record<string, any> = {}
        if (!existingCustomer.email && student.email) {
            missingFields.email = student.email
        }
        if (!existingCustomer.mobilePhone && !existingCustomer.phone) {
            const phone = normalizePhone(student.phone)
            if (phone) missingFields.mobilePhone = phone
        }
        // Asaas Checkout also requires address on the customer
        if (!existingCustomer.address) {
            missingFields.address = student.address || "Não informado"
            missingFields.addressNumber = student.address_number || "S/N"
            missingFields.province = student.neighborhood || student.province || "Não informado"
            if (student.postal_code || student.cep) {
                const cep = String(student.postal_code || student.cep).replace(/\D/g, "")
                if (cep.length === 8) missingFields.postalCode = cep
            }
        }
        if (Object.keys(missingFields).length > 0) {
            await fetch(`${baseUrl}/customers/${asaasCustomerId}`, {
                method: "PUT",
                headers: { access_token: config.api_key, "Content-Type": "application/json" },
                body: JSON.stringify(missingFields),
            })
        }
    } else {
        const phone = normalizePhone(student.phone)
        // Build address fields for customer creation (Asaas Checkout requires them)
        const addressFields: Record<string, string> = {}
        if (student.address) addressFields.address = student.address
        addressFields.addressNumber = student.address_number || "S/N"
        addressFields.province = student.neighborhood || student.province || "Não informado"
        if (student.postal_code || student.cep) {
            const cep = String(student.postal_code || student.cep).replace(/\D/g, "")
            if (cep.length === 8) addressFields.postalCode = cep
        }

        const createCustomerRes = await fetch(`${baseUrl}/customers`, {
            method: "POST",
            headers: { access_token: config.api_key, "Content-Type": "application/json" },
            body: JSON.stringify({
                name: student.name || "Aluno IETEO",
                cpfCnpj: cleanCpf,
                // Always include email, phone and address on creation to satisfy Checkout API
                ...(student.email ? { email: student.email } : {}),
                ...(phone ? { mobilePhone: phone } : {}),
                ...addressFields,
            }),
        })
        const customerBody = await createCustomerRes.json()
        if (!createCustomerRes.ok) {
            return {
                ok: false,
                error: "Erro ao criar cliente no Asaas: " + (customerBody.errors?.[0]?.description || "desconhecido"),
                status: 500,
            }
        }
        asaasCustomerId = customerBody.id
    }

    if (!asaasCustomerId) {
        return { ok: false, error: "Não foi possível identificar o cliente no Asaas.", status: 500 }
    }

    const dueDate = resolveAsaasDueDate(charges)
    const description = ids.length > 1 ? `Pagamento em Lote (${ids.length} faturas)` : charges[0].description

    return {
        ok: true,
        data: {
            charges,
            config,
            baseUrl,
            student,
            asaasCustomerId,
            finalAmount,
            dueDate,
            description,
        },
    }
}

/**
 * Marks financial charges as paid and activates any pending linked students.
 */
export async function markAsaasChargesPaid(
    supabase: SupabaseClient,
    params: {
        ids?: string[]
        externalReference?: string | null
        asaasPaymentId?: string | null
        checkoutId?: string | null
        billingType?: string | null
    }
): Promise<void> {
    const updatePayload = {
        status: "paid",
        payment_date: new Date().toISOString(),
        payment_method: resolvePaymentMethod(params.billingType),
    }

    const collectStudentIds = (rows: any[] | null): string[] =>
        (rows || []).map((r: any) => r.student_id).filter(Boolean)

    let studentIds: string[] = []

    if (params.ids && params.ids.length > 0) {
        const { data } = await supabase
            .from("financial_charges")
            .update(updatePayload)
            .in("id", params.ids)
            .neq("status", "paid")
            .select("student_id")
        studentIds = collectStudentIds(data)
    }

    if (studentIds.length === 0 && params.checkoutId) {
        const { data } = await supabase
            .from("financial_charges")
            .update(updatePayload)
            .like("asaas_payment_id", `checkout:${params.checkoutId}:%`)
            .neq("status", "paid")
            .select("student_id")
        studentIds = collectStudentIds(data)
    }

    if (studentIds.length === 0 && params.externalReference) {
        const { data: byRefTag } = await supabase
            .from("financial_charges")
            .update(updatePayload)
            .like("asaas_payment_id", `checkout:%:${params.externalReference}`)
            .neq("status", "paid")
            .select("student_id")
        studentIds = collectStudentIds(byRefTag)

        if (studentIds.length === 0) {
            const { data: byChargeId } = await supabase
                .from("financial_charges")
                .update(updatePayload)
                .eq("id", params.externalReference)
                .neq("status", "paid")
                .select("student_id")
            studentIds = collectStudentIds(byChargeId)
        }
    }

    if (studentIds.length === 0 && params.asaasPaymentId) {
        const { data } = await supabase
            .from("financial_charges")
            .update(updatePayload)
            .eq("asaas_payment_id", params.asaasPaymentId)
            .neq("status", "paid")
            .select("student_id")
        studentIds = collectStudentIds(data)
    }

    if (studentIds.length > 0) {
        await supabase
            .from("students")
            .update({ status: "active" })
            .in("id", Array.from(new Set(studentIds)))
            .eq("status", "pending")
    }
}

