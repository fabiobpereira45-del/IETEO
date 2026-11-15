import { NextResponse } from "next/server"
import { createClient } from "@supabase/supabase-js"
import { prepareAsaasChargeContext } from "@/lib/asaas"

export async function POST(req: Request) {
    try {
        const { chargeId, chargeIds } = await req.json()
        const ids: string[] = chargeIds || (chargeId ? [chargeId] : [])

        const supabase = createClient(
            process.env.NEXT_PUBLIC_SUPABASE_URL!,
            process.env.SUPABASE_SERVICE_ROLE_KEY!
        )

        const ctx = await prepareAsaasChargeContext(supabase, ids, "o Pix", {
            paymentMethod: "pix",
        })
        if (!ctx.ok) {
            return NextResponse.json({ error: ctx.error }, { status: ctx.status })
        }

        const { charges, config, baseUrl, asaasCustomerId, finalAmount, dueDate, description } = ctx.data

        // Reuse existing Pix payment when single charge matches amount and is still pending Pix
        if (ids.length === 1 && charges[0].asaas_payment_id && charges[0].pix_qrcode) {
            try {
                const verifyRes = await fetch(`${baseUrl}/payments/${charges[0].asaas_payment_id}`, {
                    headers: { access_token: config.api_key },
                })
                if (verifyRes.ok) {
                    const verifyData = await verifyRes.json()
                    if (
                        verifyData.billingType === "PIX" &&
                        verifyData.status === "PENDING" &&
                        Number(verifyData.value) === Number(finalAmount.toFixed(2))
                    ) {
                        const idPart = charges[0].asaas_payment_id.replace("pay_", "")
                        const invoiceUrl = config.mode === "production"
                            ? `https://www.asaas.com/i/${idPart}`
                            : `https://sandbox.asaas.com/i/${idPart}`

                        return NextResponse.json({
                            asaasPaymentId: charges[0].asaas_payment_id,
                            pixQrcode: charges[0].pix_qrcode,
                            pixCopyPaste: charges[0].pix_copy_paste,
                            invoiceUrl,
                        })
                    }
                }
            } catch (e) {
                console.error("Error verifying cached pix", e)
            }
        }

        const createPaymentRes = await fetch(`${baseUrl}/payments`, {
            method: "POST",
            headers: { access_token: config.api_key, "Content-Type": "application/json" },
            body: JSON.stringify({
                customer: asaasCustomerId,
                billingType: "PIX",
                value: Number(finalAmount.toFixed(2)),
                dueDate,
                description,
                externalReference: ids.length === 1 ? ids[0] : null,
            }),
        })
        const paymentBody = await createPaymentRes.json()
        if (!createPaymentRes.ok) {
            return NextResponse.json(
                { error: "Erro ao criar cobrança Pix: " + (paymentBody.errors?.[0]?.description || "desconhecido") },
                { status: 500 }
            )
        }

        const asaasPaymentId = paymentBody.id
        const invoiceUrl = paymentBody.invoiceUrl

        const qrRes = await fetch(`${baseUrl}/payments/${asaasPaymentId}/pixQrCode`, {
            headers: { access_token: config.api_key },
        })
        const qrBody = await qrRes.json()
        const pixQrcode = qrBody.encodedImage || ""
        const pixCopyPaste = qrBody.payload || ""

        await supabase
            .from("financial_charges")
            .update({
                asaas_payment_id: asaasPaymentId,
                pix_qrcode: pixQrcode,
                pix_copy_paste: pixCopyPaste,
            })
            .in("id", ids)

        return NextResponse.json({ asaasPaymentId, pixQrcode, pixCopyPaste, invoiceUrl })
    } catch (error: any) {
        console.error("Create Pix Exception:", error)
        return NextResponse.json({ error: error.message || "Erro interno do servidor." }, { status: 500 })
    }
}
