import { NextResponse } from "next/server"
import { createClient } from "@supabase/supabase-js"
import { previewTuitionSchedule, syncStudentTuitionWithClient } from "@/lib/student-tuition-server"
import type { EnrollmentPlan, PaymentMethod } from "@/lib/tuition"

function parseBirthDate(dateStr: string): string | null {
    if (!dateStr) return null
    dateStr = dateStr.trim()
    if (/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
        return dateStr
    }
    const parts = dateStr.split('/')
    if (parts.length === 3) {
        const [d, m, y] = parts
        if (y.length === 4 && d.length <= 2 && m.length <= 2) {
            return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`
        }
    }
    return dateStr
}

export async function POST(req: Request) {
    try {
        const body = await req.json()
        const { name, cpf, phone, address, church, pastor, classId, amount, poloId, modality, email, birthDate, cep, enrollmentPlan, paymentMethod } = body

        const plan: EnrollmentPlan =
            enrollmentPlan === "trimester" || enrollmentPlan === "semester"
                ? enrollmentPlan
                : "single"
        const resolvedMethod: PaymentMethod = paymentMethod === "card" ? "card" : "pix"

        if (!name || !cpf || !phone || !address || !church || !pastor) {
            return NextResponse.json({ error: "Todos os campos obrigatórios devem ser preenchidos." }, { status: 400 })
        }

        const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!
        const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY!
        const supabase = createClient(supabaseUrl, supabaseKey)

        // Check if CPF already enrolled and CONFIRMED (not pending/abandoned)
        const { data: existing } = await supabase
            .from('students')
            .select('id, status')
            .eq('cpf', cpf.replace(/\D/g, ''))
            .not('status', 'eq', 'pending')
            .maybeSingle()

        if (existing) {
            return NextResponse.json({ error: "Este CPF já possui uma matrícula confirmada." }, { status: 409 })
        }

        // Clean up any abandoned pending enrollment for this CPF
        await supabase
            .from('students')
            .delete()
            .eq('cpf', cpf.replace(/\D/g, ''))
            .eq('status', 'pending')

        // Vacancy check
        if (classId) {
            const { data: cls } = await supabase.from('classes').select('max_students').eq('id', classId).single()
            if (cls) {
                const { count } = await supabase.from('students').select('*', { count: 'exact', head: true }).eq('class_id', classId)
                if (count !== null && count >= cls.max_students) {
                    return NextResponse.json({ error: "Esta turma já está com as vagas esgotadas." }, { status: 403 })
                }
            }
        }

        // Generate enrollment number
        const enrollmentNumber = `IETEO-${Date.now().toString().slice(-8)}`
        const cleanCpf = cpf.replace(/\D/g, '')
        const studentEmail = (email && email.trim()) ? email.trim().toLowerCase() : `${cleanCpf}@student.ieteo.com`

        // Create Auth User
        let authUserId: string | undefined

        const nameUC = (name || "").toUpperCase().trim()

        const resolvedBirthDate = parseBirthDate(birthDate)

        const { data: authUser, error: authError } = await supabase.auth.admin.createUser({
            email: studentEmail,
            password: "123456", // Senha padrão para primeiro acesso
            email_confirm: true,
            user_metadata: { name: nameUC, type: 'student', birth_date: resolvedBirthDate, cep }
        })

        if (authError) {
            if (authError.message === 'User already registered' || authError.code === 'email_exists') {
                // If user exists, fetch their ID
                const { data: users } = await supabase.auth.admin.listUsers()
                const existingUser = users?.users.find(u => u.email === studentEmail)
                authUserId = existingUser?.id
            } else {
                console.error("Erro ao criar usuário Auth:", authError)
            }
        } else {
            authUserId = authUser?.user?.id
        }

        // Create student record with status 'pending' (awaiting payment)
        const studentPayload: any = {
            auth_user_id: authUserId,
            name: nameUC,
            cpf: cleanCpf,
            email: studentEmail,
            enrollment_number: enrollmentNumber,
            phone: phone.trim(),
            address: address.trim(),
            church: church.trim(),
            pastor_name: pastor.trim(),
            class_id: classId || null,
            polo_id: poloId || 'polo-tancredo-neves',
            modality: modality || 'presencial',
            status: 'pending'
        }
        if (resolvedBirthDate) studentPayload.birth_date = resolvedBirthDate
        if (cep) studentPayload.cep = cep

        let { data: student, error: studentErr } = await supabase
            .from('students')
            .insert(studentPayload)
            .select()
            .single()

        if (studentErr && (studentErr.message.includes('column') || studentErr.message.includes('birth_date') || studentErr.message.includes('cep'))) {
            delete studentPayload.birth_date
            delete studentPayload.cep
            const retry = await supabase.from('students').insert(studentPayload).select().single()
            student = retry.data
            studentErr = retry.error
        }

        if (studentErr) {
            console.error("Erro ao criar aluno:", studentErr)
            return NextResponse.json({ error: `Erro ao registrar candidato: ${studentErr.message}` }, { status: 500 })
        }


        // Validate upcoming discipline count for trimester/semester packages
        if (plan === "trimester" || plan === "semester") {
            const schedule = await previewTuitionSchedule(supabase, {
                classId: classId || null,
                modality: modality || "presencial",
                poloId: poloId || "polo-tancredo-neves",
            })
            const required = plan === "semester" ? 6 : 3
            if (schedule.upcomingDisciplines.length < required) {
                return NextResponse.json(
                    {
                        error: `Esta turma possui apenas ${schedule.upcomingDisciplines.length} disciplina(s) a partir do mês atual. São necessárias pelo menos ${required} para o pacote selecionado.`,
                    },
                    { status: 400 }
                )
            }
        }

        // Generate all canonical charges (enrollment + monthly, with pre-enrollment past months disabled)
        const syncResult = await syncStudentTuitionWithClient(supabase, student.id, {
            enrollmentPlan: plan,
            paymentMethod: resolvedMethod,
            baseEnrollmentFeeOverride: amount !== undefined && amount !== null ? Number(amount) : undefined,
        })

        const primaryChargeId = syncResult.enrollmentChargeId || syncResult.payableChargeIds[0] || null

        if (!primaryChargeId && syncResult.payableChargeIds.length === 0) {
            return NextResponse.json({ error: "Erro ao criar cobranças da matrícula." }, { status: 500 })
        }

        return NextResponse.json({
            chargeId: primaryChargeId,
            chargeIds: syncResult.payableChargeIds,
            studentId: student.id,
            enrollmentNumber,
            plan,
        })
    } catch (error: any) {
        console.error("Enrollment Error:", error)
        return NextResponse.json({ error: error.message }, { status: 500 })
    }
}
