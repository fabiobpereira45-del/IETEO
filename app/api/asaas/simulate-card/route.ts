import { NextResponse } from "next/server"
import { createClient } from "@supabase/supabase-js"
import {
    DEFAULT_ASAAS_CARD_FEES,
    fetchAsaasCardFeeTable,
    getAsaasBaseUrl,
} from "@/lib/asaas"
import { buildCardInstallmentOptions, calculateChargesTotal } from "@/lib/tuition"

export async function POST(req: Request) {
    try {
        const body = await req.json()
        const { chargeIds, netAmount: rawNetAmount } = body as {
            chargeIds?: string[]
            netAmount?: number
        }

        const supabase = createClient(
            process.env.NEXT_PUBLIC_SUPABASE_URL!,
            process.env.SUPABASE_SERVICE_ROLE_KEY!
        )

        let netAmount = Number(rawNetAmount || 0)

        if (chargeIds && chargeIds.length > 0) {
            const { data: charges, error } = await supabase
                .from("financial_charges")
                .select("id, type, amount, status")
                .in("id", chargeIds)

            if (error || !charges || charges.length === 0) {
                return NextResponse.json(
                    { error: "Faturas não encontradas para simulação." },
                    { status: 404 }
                )
            }

            // Card charges NEVER receive any discount
            netAmount = calculateChargesTotal(charges, {
                paymentMethod: "card",
                disableDiscount: true,
            }).totalAmount
        }

        if (!Number.isFinite(netAmount) || netAmount <= 0) {
            return NextResponse.json(
                { error: "Valor inválido para simulação no cartão." },
                { status: 400 }
            )
        }

        const { data: config } = await supabase
            .from("asaas_config")
            .select("mode, api_key")
            .limit(1)
            .maybeSingle()

        const fees = config?.api_key
            ? await fetchAsaasCardFeeTable(getAsaasBaseUrl(config.mode), config.api_key)
            : DEFAULT_ASAAS_CARD_FEES

        const installments = buildCardInstallmentOptions(netAmount, fees, 12)

        return NextResponse.json({
            netAmount: Number(netAmount.toFixed(2)),
            operationValue: fees.operationValue,
            installments,
        })
    } catch (error: any) {
        return NextResponse.json(
            { error: error.message || "Erro ao simular taxas do cartão." },
            { status: 500 }
        )
    }
}

