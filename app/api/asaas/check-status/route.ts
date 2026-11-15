import { NextResponse } from "next/server"
import { createClient } from "@supabase/supabase-js"
import {
    getAsaasBaseUrl,
    markAsaasChargesPaid,
    parseCheckoutPaymentTag,
} from "@/lib/asaas"

export async function POST(req: Request) {
    try {
        const { chargeId, chargeIds } = await req.json()
        const ids: string[] = chargeIds || (chargeId ? [chargeId] : [])

        if (ids.length === 0) {
            return NextResponse.json({ error: "Nenhuma fatura informada para checagem." }, { status: 400 })
        }

        const supabase = createClient(
            process.env.NEXT_PUBLIC_SUPABASE_URL!,
            process.env.SUPABASE_SERVICE_ROLE_KEY!
        )

        const { data: charges } = await supabase
            .from("financial_charges")
            .select("*")
            .in("id", ids)

        if (!charges || charges.length === 0) {
            return NextResponse.json({ error: "Cobrança não encontrada." }, { status: 404 })
        }

        if (charges.every((c: any) => c.status === "paid")) {
            return NextResponse.json({ status: "paid" })
        }

        const asaasPaymentId = charges.find((c: any) => c.asaas_payment_id)?.asaas_payment_id
        if (!asaasPaymentId) {
            return NextResponse.json({ error: "Cobrança no Asaas não encontrada." }, { status: 404 })
        }

        const { data: config } = await supabase
            .from("asaas_config")
            .select("*")
            .limit(1)
            .single()

        if (!config?.api_key) {
            return NextResponse.json({ error: "API Key do Asaas não configurada." }, { status: 500 })
        }

        const baseUrl = getAsaasBaseUrl(config.mode)
        const checkoutTag = parseCheckoutPaymentTag(asaasPaymentId)

        // Checkout sessions link underlying Asaas payments via externalReference
        if (checkoutTag) {
            const listRes = await fetch(
                `${baseUrl}/payments?externalReference=${encodeURIComponent(checkoutTag.externalReference)}`,
                { headers: { access_token: config.api_key } }
            )

            if (!listRes.ok) {
                return NextResponse.json({ error: "Erro ao consultar Checkout no Asaas." }, { status: 500 })
            }

            const listBody = await listRes.json()
            const payments: any[] = listBody?.data || []
            const settled = payments.find(
                (p) => p.status === "RECEIVED" || p.status === "CONFIRMED"
            )

            if (settled) {
                await markAsaasChargesPaid(supabase, {
                    ids,
                    billingType: settled.billingType || "CREDIT_CARD",
                })
                return NextResponse.json({
                    status: "paid",
                    billingType: settled.billingType || "CREDIT_CARD",
                })
            }

            return NextResponse.json({ status: payments[0]?.status || "PENDING" })
        }

        const res = await fetch(`${baseUrl}/payments/${asaasPaymentId}`, {
            headers: { access_token: config.api_key },
        })

        if (!res.ok) {
            return NextResponse.json({ error: "Erro ao consultar status no Asaas." }, { status: 500 })
        }

        const payment = await res.json()

        if (payment.status === "RECEIVED" || payment.status === "CONFIRMED") {
            await markAsaasChargesPaid(supabase, {
                ids,
                billingType: payment.billingType,
            })
            return NextResponse.json({ status: "paid", billingType: payment.billingType })
        }

        return NextResponse.json({ status: payment.status })
    } catch (error: any) {
        console.error("Check Payment Status Error:", error)
        return NextResponse.json({ error: error.message }, { status: 500 })
    }
}
