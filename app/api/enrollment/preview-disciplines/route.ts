import { NextResponse } from "next/server"
import { createClient } from "@supabase/supabase-js"
import { previewTuitionSchedule } from "@/lib/student-tuition-server"

export async function GET(req: Request) {
    try {
        const { searchParams } = new URL(req.url)
        const classId = searchParams.get("classId")
        const modality = searchParams.get("modality") || "presencial"
        const poloId = searchParams.get("poloId")

        const supabase = createClient(
            process.env.NEXT_PUBLIC_SUPABASE_URL!,
            process.env.SUPABASE_SERVICE_ROLE_KEY!
        )

        const preview = await previewTuitionSchedule(supabase, {
            classId,
            modality,
            poloId,
        })

        return NextResponse.json(preview)
    } catch (error: any) {
        console.error("Preview Disciplines Error:", error)
        return NextResponse.json(
            { error: error.message || "Erro ao carregar grade de disciplinas." },
            { status: 500 }
        )
    }
}

