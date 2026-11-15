import { NextResponse } from "next/server"
import { createClient } from "@supabase/supabase-js"
import { markAsaasChargesPaid } from "@/lib/asaas"

export async function POST(req: Request) {
    try {
        const payload = await req.json()
        const eventType = payload?.event
        const payment = payload?.payment
        const checkout = payload?.checkout

        const isPaymentSettled =
            !!payment && (eventType === "PAYMENT_RECEIVED" || eventType === "PAYMENT_CONFIRMED")
        const isCheckoutSettled = !!checkout && eventType === "CHECKOUT_PAID"

        if (!isPaymentSettled && !isCheckoutSettled) {
            return NextResponse.json({ received: true })
        }

        const supabase = createClient(
            process.env.NEXT_PUBLIC_SUPABASE_URL!,
            process.env.SUPABASE_SERVICE_ROLE_KEY!
        )

        if (isCheckoutSettled) {
            await markAsaasChargesPaid(supabase, {
                checkoutId: checkout.id,
                externalReference: checkout.externalReference,
                billingType: checkout.billingType || "CREDIT_CARD",
            })
        }

        if (isPaymentSettled) {
            await markAsaasChargesPaid(supabase, {
                externalReference: payment.externalReference,
                asaasPaymentId: payment.id,
                checkoutId: payment.checkoutSession,
                billingType: payment.billingType,
            })
        }

        return NextResponse.json({ received: true })
    } catch (error: any) {
        console.error("Asaas Webhook Error:", error)
        return NextResponse.json({ error: "Webhook error" }, { status: 500 })
    }
}
