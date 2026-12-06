import {
    buildDisciplineDueDate,
    calculateEnrollmentPlanSummary,
    type EnrollmentPlan,
    type PaymentMethod,
    isMonthBefore,
    toYearMonthBR,
} from "@/lib/tuition"

export interface PreviewDisciplineItem {
    disciplineId: string
    name: string
    dueDate: string
    yearMonth: string
    isPast: boolean
    amount: number
}

function parseSettingsMeta(raw?: string | null): Record<string, any> {
    if (!raw) return {}
    const match = raw.match(/<!--FIN_META:(.*?)-->/)
    if (!match) return {}
    try {
        return JSON.parse(match[1]) || {}
    } catch {
        return {}
    }
}

export async function loadFinancialFees(
    supabase: any,
    modality: string
): Promise<{ enrollmentFee: number; monthlyFee: number } | null> {
    const { data: row } = await supabase
        .from("financial_settings")
        .select("*")
        .limit(1)
        .maybeSingle()

    if (!row) return null
    const meta = parseSettingsMeta(row.credit_card_url)
    const baseEnrollment = Number(row.enrollment_fee || 0)
    const baseMonthly = Number(row.monthly_fee || 0)

    if (modality === "online") {
        return {
            enrollmentFee:
                meta.enrollmentFeeOnline !== undefined
                    ? Number(meta.enrollmentFeeOnline)
                    : baseEnrollment,
            monthlyFee:
                meta.monthlyFeeOnline !== undefined
                    ? Number(meta.monthlyFeeOnline)
                    : baseMonthly,
        }
    }

    return { enrollmentFee: baseEnrollment, monthlyFee: baseMonthly }
}

export async function resolveDisciplinesForStudent(
    supabase: any,
    params: { classId?: string | null; modality?: string | null; poloId?: string | null }
): Promise<Array<{ id: string; name: string; applicationMonth?: string | null; applicationYear?: string | null }>> {
    let studentModality = params.modality || "presencial"

    if (params.classId) {
        const { data: cls } = await supabase
            .from("classes")
            .select("id, modality, polo_id")
            .eq("id", params.classId)
            .maybeSingle()

        if (cls?.modality) {
            studentModality = cls.modality
        }

        const { data: curriculumRows } = await supabase
            .from("class_curriculum")
            .select("*")
            .eq("class_id", params.classId)
            .order("order", { ascending: true })

        if (curriculumRows && curriculumRows.length > 0) {
            const { data: allDisciplineRows } = await supabase.from("disciplines").select("*")
            const discMap = new Map<string, any>(
                (allDisciplineRows || []).map((d: any) => [d.id, d])
            )
            const resolved = curriculumRows
                .map((item: any) => {
                    const disc = discMap.get(item.discipline_id)
                    if (!disc) return null
                    return {
                        id: disc.id,
                        name: disc.name,
                        applicationMonth: item.application_month ?? disc.application_month,
                        applicationYear: item.application_year ?? disc.application_year,
                    }
                })
                .filter(Boolean)

            if (resolved.length > 0) {
                return resolved
            }
        }
    }

    // Fallback to global grade by modality & polo
    const semesterModality =
        studentModality === "online" || studentModality === "semi_presencial"
            ? "semi_presencial"
            : "presencial"

    const [{ data: semData }, { data: discData }] = await Promise.all([
        supabase
            .from("semesters")
            .select("*")
            .eq("modality", semesterModality)
            .order("order", { ascending: true }),
        supabase.from("disciplines").select("*"),
    ])

    let semesters: any[] = semData || []
    if (params.poloId) {
        const ownPoloSemesters = semesters.filter((s: any) => s.polo_id === params.poloId)
        semesters =
            ownPoloSemesters.length > 0
                ? ownPoloSemesters
                : semesters.filter((s: any) => !s.polo_id)
    }
    const semesterIds = new Set(semesters.map((s: any) => s.id))

    return (discData || [])
        .filter((d: any) => d.semester_id && semesterIds.has(d.semester_id))
        .sort((a: any, b: any) => {
            const semA = semesters.find((s: any) => s.id === a.semester_id)
            const semB = semesters.find((s: any) => s.id === b.semester_id)
            const semOrderA = semA?.order ?? 999
            const semOrderB = semB?.order ?? 999
            if (semOrderA !== semOrderB) return semOrderA - semOrderB
            return (a.order ?? 0) - (b.order ?? 0)
        })
        .map((d: any) => ({
            id: d.id,
            name: d.name,
            applicationMonth: d.application_month,
            applicationYear: d.application_year,
        }))
}

export async function previewTuitionSchedule(
    supabase: any,
    params: { classId?: string | null; modality?: string | null; poloId?: string | null }
): Promise<{
    enrollmentFee: number
    monthlyFee: number
    disciplines: PreviewDisciplineItem[]
    upcomingDisciplines: PreviewDisciplineItem[]
    pastDisciplines: PreviewDisciplineItem[]
}> {
    const modality = params.modality || "presencial"
    const [fees, rawDisciplines] = await Promise.all([
        loadFinancialFees(supabase, modality),
        resolveDisciplinesForStudent(supabase, params),
    ])

    const enrollmentFee = fees?.enrollmentFee ?? 60
    const monthlyFee = fees?.monthlyFee ?? 60
    const currentYM = toYearMonthBR(new Date())

    const disciplines: PreviewDisciplineItem[] = rawDisciplines
        .map((d) => {
            const dueDate = buildDisciplineDueDate(d.applicationYear, d.applicationMonth)
            const yearMonth = dueDate.slice(0, 7)
            return {
                disciplineId: d.id,
                name: d.name,
                dueDate,
                yearMonth,
                isPast: yearMonth < currentYM,
                amount: monthlyFee,
            }
        })
        .sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.name.localeCompare(b.name))

    return {
        enrollmentFee,
        monthlyFee,
        disciplines,
        upcomingDisciplines: disciplines.filter((d) => !d.isPast),
        pastDisciplines: disciplines.filter((d) => d.isPast),
    }
}

export async function syncStudentTuitionWithClient(
    supabase: any,
    studentId: string,
    options?: {
        enrollmentPlan?: EnrollmentPlan
        paymentMethod?: PaymentMethod
        baseEnrollmentFeeOverride?: number
    }
): Promise<{
    enrollmentChargeId: string | null
    payableChargeIds: string[]
    allCharges: any[]
}> {
    const { data: student } = await supabase
        .from("students")
        .select("id, class_id, created_at, modality, polo_id")
        .eq("id", studentId)
        .single()

    if (!student) {
        return { enrollmentChargeId: null, payableChargeIds: [], allCharges: [] }
    }

    let studentModality: string = student.modality || "presencial"
    if (student.class_id) {
        const { data: cls } = await supabase
            .from("classes")
            .select("id, modality")
            .eq("id", student.class_id)
            .maybeSingle()
        if (cls?.modality) {
            studentModality = cls.modality
        }
    }

    const [disciplines, fees] = await Promise.all([
        resolveDisciplinesForStudent(supabase, {
            classId: student.class_id,
            modality: studentModality,
            poloId: student.polo_id,
        }),
        loadFinancialFees(supabase, studentModality),
    ])

    if (!fees) {
        return { enrollmentChargeId: null, payableChargeIds: [], allCharges: [] }
    }

    const activeEnrollmentFee =
        options?.baseEnrollmentFeeOverride !== undefined
            ? options.baseEnrollmentFeeOverride
            : fees.enrollmentFee
    const activeMonthlyFee = fees.monthlyFee

    const enrollmentYM = toYearMonthBR(student.created_at || new Date())
    const enrollmentDate = new Date(student.created_at || Date.now())
    enrollmentDate.setHours(0, 0, 0, 0)
    const enrollmentDateStr = enrollmentDate.toISOString().split("T")[0]

    const plan = options?.enrollmentPlan
    const paymentMethod: PaymentMethod = options?.paymentMethod === "card" ? "card" : "pix"
    const isCard = paymentMethod === "card"

    let enrollmentChargeAmount = activeEnrollmentFee
    let enrollmentChargeStatus: "pending" | "isento" = "pending"
    let enrollmentDescription =
        studentModality === "online" ? "Taxa de Matrícula (Online)" : "Taxa de Matrícula"

    if (plan === "trimester" && !isCard) {
        enrollmentChargeAmount = Number((activeEnrollmentFee * 0.5).toFixed(2))
        enrollmentDescription = `${enrollmentDescription} (50% - Trimestre)`
    } else if (plan === "semester" && !isCard) {
        enrollmentChargeAmount = 0
        enrollmentChargeStatus = "isento"
        enrollmentDescription = `${enrollmentDescription} (Isenta - Semestre)`
    } else if (plan === "trimester" && isCard) {
        enrollmentDescription = `${enrollmentDescription} (Trimestre • Cartão)`
    } else if (plan === "semester" && isCard) {
        enrollmentDescription = `${enrollmentDescription} (Semestre • Cartão)`
    }

    const charges: any[] = [
        {
            student_id: studentId,
            type: "enrollment",
            description: enrollmentDescription,
            amount: enrollmentChargeAmount,
            due_date: enrollmentDateStr,
            status: enrollmentChargeStatus,
            created_at: new Date().toISOString(),
        },
    ]

    disciplines.forEach((disp) => {
        const dueDateStr = buildDisciplineDueDate(disp.applicationYear, disp.applicationMonth)
        // Disciplines from months strictly prior to enrollment are created disabled ('cancelled')
        // so students cannot select or pay them unless explicitly reactivated by the Master.
        const isPreEnrollmentPast = isMonthBefore(dueDateStr, enrollmentYM)

        charges.push({
            student_id: studentId,
            type: "monthly",
            description: `Mensalidade: ${disp.name}`,
            discipline_id: disp.id,
            amount: activeMonthlyFee,
            due_date: dueDateStr,
            status: isPreEnrollmentPast ? "cancelled" : "pending",
            created_at: new Date().toISOString(),
        })
    })

    // Reconcile against existing charges while preserving paid, bolsa, isento, and cancelled/reactivated decisions
    const { data: existing } = await supabase
        .from("financial_charges")
        .select("*")
        .eq("student_id", studentId)
        .neq("type", "expense")

    const preservedStatuses = ["paid", "bolsa100", "bolsa50", "isento", "cancelled"]
    const DESCRIPTION_SYNONYMS: Record<string, string> = {
        "evangelismo e missoes": "evangelismo e missiologia",
    }
    const norm = (s: string) => {
        const base = (s || "")
            .toLowerCase()
            .normalize("NFD")
            .replace(/[\u0300-\u036f]/g, "")
            .trim()
        return DESCRIPTION_SYNONYMS[base] || base
    }

    const toInsert: any[] = []
    const handledExistingIds = new Set<string>()
    const toDeleteIds = new Set<string>()

    for (const nc of charges) {
        const matches = (existing || []).filter((ex: any) => {
            if (handledExistingIds.has(ex.id)) return false
            if (nc.type === "enrollment" && ex.type === "enrollment") return true
            if (nc.type === "monthly" && ex.type === "monthly") {
                if (ex.discipline_id && ex.discipline_id === nc.discipline_id) return true
                if (norm(ex.description) === norm(nc.description)) return true
            }
            return false
        })

        if (matches.length > 0) {
            const paidMatch = matches.find((m: any) => m.status === "paid")
            const preservedMatch = matches.find((m: any) => preservedStatuses.includes(m.status))
            const chosen = paidMatch || preservedMatch || matches[0]

            handledExistingIds.add(chosen.id)

            if (preservedStatuses.includes(chosen.status)) {
                await supabase
                    .from("financial_charges")
                    .update({
                        due_date: nc.due_date,
                        discipline_id: nc.discipline_id,
                        description: nc.description,
                    })
                    .eq("id", chosen.id)
            } else {
                await supabase
                    .from("financial_charges")
                    .update({
                        due_date: nc.due_date,
                        amount: nc.amount,
                        discipline_id: nc.discipline_id,
                        description: nc.description,
                    })
                    .eq("id", chosen.id)
            }

            matches.forEach((m: any) => {
                if (m.id !== chosen.id && m.status !== "paid") {
                    toDeleteIds.add(m.id)
                }
            })
        } else {
            toInsert.push(nc)
        }
    }

    ;(existing || []).forEach((ex: any) => {
        if (!handledExistingIds.has(ex.id) && ex.status !== "paid") {
            toDeleteIds.add(ex.id)
        }
    })

    if (toDeleteIds.size > 0) {
        await supabase.from("financial_charges").delete().in("id", Array.from(toDeleteIds))
    }

    if (toInsert.length > 0) {
        const { error } = await supabase.from("financial_charges").insert(toInsert)
        if (error) throw new Error(error.message)
    }

    const { data: finalRows } = await supabase
        .from("financial_charges")
        .select("*")
        .eq("student_id", studentId)
        .neq("type", "expense")
        .order("due_date", { ascending: true })

    const allCharges = finalRows || []
    const enrollmentCharge = allCharges.find((c: any) => c.type === "enrollment") || null

    let payableChargeIds: string[] = []
    if (plan === "trimester" || plan === "semester") {
        const summary = calculateEnrollmentPlanSummary({
            plan,
            baseEnrollmentFee: activeEnrollmentFee,
            monthlyCharges: allCharges.filter((c: any) => c.type === "monthly"),
            paymentMethod,
        })
        const packageMonthIds = summary.includedMonths.map((m: any) => m.id)
        const shouldIncludeEnrollment =
            enrollmentCharge && enrollmentCharge.status !== "isento"
        payableChargeIds = shouldIncludeEnrollment
            ? [enrollmentCharge.id, ...packageMonthIds]
            : packageMonthIds
    } else if (enrollmentCharge && enrollmentCharge.status !== "isento") {
        payableChargeIds = [enrollmentCharge.id]
    }

    return {
        enrollmentChargeId: enrollmentCharge?.id || null,
        payableChargeIds,
        allCharges,
    }
}

