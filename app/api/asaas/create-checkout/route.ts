import crypto from "crypto"
import { NextResponse } from "next/server"
import { createClient } from "@supabase/supabase-js"
import {
    buildCheckoutPaymentTag,
    fetchAsaasCardFeeTable,
    getAsaasCheckoutUrl,
    prepareAsaasChargeContext,
} from "@/lib/asaas"
import { calculateCardGrossUp } from "@/lib/tuition"

function resolveCallbackBaseUrl(req: Request): string {
    const candidate =
        req.headers.get("origin") ||
        process.env.NEXT_PUBLIC_SITE_URL ||
        "https://ieteo.vercel.app"

    if (
        !candidate.startsWith("https://") ||
        candidate.includes("localhost") ||
        candidate.includes("127.0.0.1")
    ) {
        return "https://ieteo.vercel.app"
    }
    return candidate.replace(/\/+$/, "")
}

function sanitizeReturnPath(raw?: string | null): string {
    if (!raw || typeof raw !== "string") return "/"
    if (!raw.startsWith("/") || raw.startsWith("//")) return "/"
    return raw.split("?")[0] || "/"
}

export async function POST(req: Request) {
    try {
        const { chargeId, chargeIds, returnPath, installments } = await req.json()
        const ids: string[] = chargeIds || (chargeId ? [chargeId] : [])

        const supabase = createClient(
            process.env.NEXT_PUBLIC_SUPABASE_URL!,
            process.env.SUPABASE_SERVICE_ROLE_KEY!
        )

        // Discounts do NOT apply to Credit Card; pass paymentMethod: "card"
        const ctx = await prepareAsaasChargeContext(
            supabase,
            ids,
            "o Checkout no cartão",
            { paymentMethod: "card" }
        )
        if (!ctx.ok) {
            return NextResponse.json({ error: ctx.error }, { status: ctx.status })
        }

        const { config, baseUrl, asaasCustomerId, finalAmount, description } = ctx.data
        const netAmount = Number(finalAmount.toFixed(2))

        if (netAmount < 5) {
            return NextResponse.json(
                { error: "O valor mínimo para pagamento no Checkout do Asaas é de R$ 5,00." },
                { status: 400 }
            )
        }

        const maxInstallments = Math.min(12, Math.max(1, Math.floor(netAmount / 5)))
        const requestedInstallments = Number(installments)
        const selectedInstallments =
            Number.isFinite(requestedInstallments) && requestedInstallments >= 1
                ? Math.min(maxInstallments, Math.max(1, Math.trunc(requestedInstallments)))
                : 1

        // Fetch live Asaas card fees and gross up total so operation & installment fees pass through to the student
        const feeTable = await fetchAsaasCardFeeTable(baseUrl, config.api_key)
        const gross = calculateCardGrossUp(netAmount, selectedInstallments, feeTable)

        const totalValue = Number(gross.totalWithFees.toFixed(2))
        const externalReference =
            ids.length === 1 ? ids[0] : `ieteo-${crypto.randomUUID().slice(0, 16)}`

        const callbackBase = resolveCallbackBaseUrl(req)
        const safePath = sanitizeReturnPath(returnPath)

        // Asaas Checkout strictly enforces a maximum of 30 characters for items[].name
        const rawItemName =
            ids.length > 1 ? `Faturas IETEO (${ids.length}x)` : description || "Mensalidade IETEO"
        const itemName = rawItemName.slice(0, 30).trim()

        const itemDescription = (
            `${description || "Pagamento IETEO"} (${selectedInstallments}x no cartão com repasse de taxa Asaas)`
        ).slice(0, 140)

        // NOTE: We deliberately omit `customer` and `customerData` from the checkout payload.
        // If `customer` is passed, Asaas validates that the customer has email, phone, address, etc.
        // When omitted, the Asaas hosted checkout handles all missing customer details smoothly,
        // and attaches the payment to `externalReference` which our webhooks & check-status query.
        const checkoutPayload: Record<string, any> = {
            billingTypes: ["CREDIT_CARD"],
            chargeTypes: selectedInstallments > 1 ? ["INSTALLMENT"] : ["DETACHED"],
            minutesToExpire: 60,
            externalReference,
            callback: {
                successUrl: `${callbackBase}${safePath}?asaas=success`,
                cancelUrl: `${callbackBase}${safePath}?asaas=cancel`,
                expiredUrl: `${callbackBase}${safePath}?asaas=expired`,
            },
            items: [
                {
                    name: itemName,
                    description: itemDescription,
                    quantity: 1,
                    value: totalValue,
                },
            ],
        }

        if (selectedInstallments > 1) {
            checkoutPayload.installment = {
                maxInstallmentCount: selectedInstallments,
            }
        }

        const createRes = await fetch(`${baseUrl}/checkouts`, {
            method: "POST",
            headers: {
                access_token: config.api_key,
                "Content-Type": "application/json",
            },
            body: JSON.stringify(checkoutPayload),
        })

        const checkoutBody = await createRes.json()
        if (!createRes.ok || !checkoutBody?.id) {
            return NextResponse.json(
                {
                    error:
                        "Erro ao criar Checkout no Asaas: " +
                        (checkoutBody?.errors?.[0]?.description || "desconhecido"),
                },
                { status: 500 }
            )
        }

        const checkoutId: string = checkoutBody.id
        const checkoutUrl: string =
            checkoutBody.link || getAsaasCheckoutUrl(checkoutId, config.mode)

        // Store checkout tag on linked charges and clear stale Pix payload
        await supabase
            .from("financial_charges")
            .update({
                asaas_payment_id: buildCheckoutPaymentTag(checkoutId, externalReference),
                pix_qrcode: null,
                pix_copy_paste: null,
            })
            .in("id", ids)

        return NextResponse.json({
            checkoutId,
            checkoutUrl,
            maxInstallments,
            selectedInstallments,
            netAmount,
            feeAmount: gross.feeAmount,
            totalValue,
            installmentValue: gross.installmentValue,
        })
    } catch (error: any) {
        console.error("Create Checkout Exception:", error)
        return NextResponse.json(
            { error: error.message || "Erro interno do servidor." },
            { status: 500 }
        )
    }
}

