"use server"

import { revalidatePath } from "next/cache"
import { createClient } from "@/lib/supabase/server"
import {
  saveApplicationDraftSchema,
  SaveApplicationDraftInput,
} from "@/lib/validators/application"

export interface ActionResponse<T = unknown> {
  success: boolean
  message?: string
  data?: T
  error?: string
}

type EditableApplicationClient = Awaited<ReturnType<typeof createClient>>

async function getEditableApplication(
  supabase: EditableApplicationClient,
  applicationId: string,
  periodId: string,
  userId: string
) {
  const { data: application, error: applicationError } = await supabase
    .from("applications")
    .select("id, status, period_id")
    .eq("id", applicationId)
    .eq("user_id", userId)
    .maybeSingle()

  if (applicationError || !application || application.period_id !== periodId) {
    return { success: false as const, error: "Pendaftaran tidak ditemukan." }
  }

  const [{ data: period, error: periodError }, { data: documents, error: documentsError }] =
    await Promise.all([
      supabase
        .from("scholarship_periods")
        .select("id, status, nama")
        .eq("id", periodId)
        .maybeSingle(),
      supabase
        .from("documents")
        .select("status_verifikasi")
        .eq("application_id", applicationId),
    ])

  if (periodError || !period) {
    return { success: false as const, error: "Periode pendaftaran tidak ditemukan." }
  }
  if (documentsError) {
    return { success: false as const, error: "Status berkas belum berhasil diperiksa. Silakan coba kembali." }
  }

  const hasRejectedDocument = (documents || []).some(
    (document) => document.status_verifikasi === "rejected"
  )
  const revisionWindow = ["open", "verification"].includes(period.status)
  const isDraft = application.status === "draft" && period.status === "open"
  const isRejectedApplication =
    application.status === "rejected" && revisionWindow
  const isRejectedDocumentRevision =
    hasRejectedDocument &&
    revisionWindow &&
    ["submitted", "verified"].includes(application.status)

  if (!isDraft && !isRejectedApplication && !isRejectedDocumentRevision) {
    return {
      success: false as const,
      error: period.status === "open" || period.status === "verification"
        ? "Pengajuan ini tidak sedang menunggu revisi."
        : "Periode pendaftaran sudah ditutup dan tidak dapat diubah.",
    }
  }

  return { success: true as const, application, period, hasRejectedDocument }
}

// ---------------------------------------------------------------------------
// 1. Save Application Draft
// ---------------------------------------------------------------------------
export async function saveApplicationDraft(
  input: SaveApplicationDraftInput
): Promise<ActionResponse<{ savedAt: string }>> {
  const parsed = saveApplicationDraftSchema.safeParse(input)
  if (!parsed.success) {
    return {
      success: false,
      error: parsed.error.issues[0]?.message || "Data formulir tidak valid",
    }
  }

  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) {
    return { success: false, error: "Sesi telah berakhir. Silakan masuk kembali." }
  }

  const editable = await getEditableApplication(
    supabase,
    parsed.data.application_id,
    parsed.data.period_id,
    user.id
  )
  if (!editable.success) return { success: false, error: editable.error }

  // Update profile identity if provided
  if (parsed.data.nama || parsed.data.nim || parsed.data.prodi || parsed.data.semester) {
    const { error: profileErr } = await supabase
      .from("profiles")
      .update({
        nama: parsed.data.nama,
        nim: parsed.data.nim || null,
        prodi: parsed.data.prodi || null,
        semester: parsed.data.semester ?? null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", user.id)

    if (profileErr) {
      console.error("Error updating student profile:", profileErr)
      return { success: false, error: "Gagal menyimpan data identitas." }
    }
  }

  const { error: valuesErr } = await supabase.rpc(
    "save_student_application_values",
    {
      p_application_id: parsed.data.application_id,
      p_period_id: parsed.data.period_id,
      p_values: parsed.data.values,
    }
  )

  if (valuesErr) {
    console.error("Error saving student application values:", valuesErr)
    return { success: false, error: "Gagal menyimpan data kriteria." }
  }

  if (
    editable.application.status !== "draft" &&
    editable.application.status !== "rejected" &&
    editable.hasRejectedDocument
  ) {
    const { error: statusError } = await supabase
      .from("applications")
      .update({ status: "rejected", updated_at: new Date().toISOString() })
      .eq("id", editable.application.id)
      .eq("user_id", user.id)
      .eq("status", editable.application.status)

    if (statusError) {
      console.error("Error marking application for revision:", statusError)
      return { success: false, error: "Data revisi tersimpan, tetapi status pengajuan gagal diperbarui." }
    }
  }

  // Touch application updated_at
  const { error: updateErr } = await supabase
    .from("applications")
    .update({ updated_at: new Date().toISOString() })
    .eq("id", parsed.data.application_id)
    .eq("user_id", user.id)

  if (updateErr) {
    console.error("Error updating application timestamp:", updateErr)
    return { success: false, error: "Gagal memperbarui waktu penyimpanan." }
  }

  const savedAt = new Date().toLocaleTimeString("id-ID", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  })

  revalidatePath(`/apply/${parsed.data.period_id}`)
  revalidatePath("/dashboard")

  return {
    success: true,
    message: "Draf berhasil disimpan otomatis",
    data: { savedAt },
  }
}

// ---------------------------------------------------------------------------
// 2. Submit Application
// ---------------------------------------------------------------------------
export async function submitApplication(
  applicationId: string,
  periodId: string
): Promise<ActionResponse> {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) {
    return { success: false, error: "Sesi telah berakhir. Silakan masuk kembali." }
  }

  const editable = await getEditableApplication(
    supabase,
    applicationId,
    periodId,
    user.id
  )
  if (!editable.success) return { success: false, error: editable.error }
  const { application: app, period } = editable

  if (!["draft", "rejected"].includes(app.status)) {
    return {
      success: false,
      error: "Simpan revisi terlebih dahulu sebelum mengirim ulang pengajuan.",
    }
  }

  const canSubmit =
    (app.status === "draft" && period.status === "open") ||
    (app.status === "rejected" && ["open", "verification"].includes(period.status))
  if (!canSubmit) {
    return { success: false, error: "Periode ini tidak sedang menerima pengajuan atau revisi." }
  }

  // Check all criteria have been filled
  const { data: formRows, error: formError } = await supabase.rpc(
    "get_student_application_form",
    { p_application_id: applicationId }
  )

  if (formError) {
    console.error("Failed to validate student application form:", formError)
    return { success: false, error: "Gagal memeriksa kelengkapan data." }
  }

  const criteriaStatus = new Map<string, { nama: string; filled: boolean }>()
  for (const row of formRows || []) {
    if (!criteriaStatus.has(row.criteria_id)) {
      criteriaStatus.set(row.criteria_id, {
        nama: row.nama,
        filled: row.nilai_mentah !== null,
      })
    }
  }
  const missingCriteria = Array.from(criteriaStatus.values()).filter(
    (criterion) => !criterion.filled
  )

  if (missingCriteria.length > 0) {
    return {
      success: false,
      error: `Harap lengkapi semua data kriteria. Kriteria belum diisi: ${missingCriteria
        .map((c) => c.nama)
        .join(", ")}`,
    }
  }

  // Check required documents and ensure rejected files have been replaced.
  const { data: docs, error: docsError } = await supabase
    .from("documents")
    .select("id, jenis, status_verifikasi")
    .eq("application_id", applicationId)

  if (docsError) {
    return { success: false, error: "Gagal memeriksa kelengkapan berkas." }
  }

  const requiredDocuments = [
    "Transkrip Nilai",
    "Slip Gaji / Bukti Penghasilan",
    "Kartu Tanda Mahasiswa",
  ]
  const missingDocuments = requiredDocuments.filter(
    (jenis) => !docs?.some((document) => document.jenis === jenis)
  )
  if (missingDocuments.length > 0) {
    return {
      success: false,
      error: `Lengkapi dokumen wajib sebelum mengirim: ${missingDocuments.join(", ")}.`,
    }
  }
  if (docs?.some((document) => document.status_verifikasi === "rejected")) {
    return {
      success: false,
      error: "Ganti semua berkas yang ditolak panitia sebelum mengirim ulang.",
    }
  }

  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("nim, prodi, semester")
    .eq("id", user.id)
    .maybeSingle()
  if (
    profileError ||
    !profile?.nim?.trim() ||
    !profile.prodi?.trim() ||
    typeof profile.semester !== "number" ||
    !Number.isInteger(profile.semester) ||
    profile.semester < 1 ||
    profile.semester > 14
  ) {
    return {
      success: false,
      error: "Lengkapi NIM, program studi, dan semester pada profil sebelum mengirim pengajuan.",
    }
  }

  // Submit the application
  const nowIso = new Date().toISOString()
  const { data: submittedApplication, error: updateErr } = await supabase
    .from("applications")
    .update({
      status: "submitted",
      submitted_at: nowIso,
      updated_at: nowIso,
    })
    .eq("id", applicationId)
    .eq("user_id", user.id)
    .eq("status", app.status)
    .select("id")
    .maybeSingle()

  if (updateErr || !submittedApplication) {
    return {
      success: false,
      error: updateErr
        ? "Gagal memperbarui status pendaftaran. Silakan coba kembali."
        : "Status pengajuan berubah. Muat ulang halaman sebelum mencoba lagi.",
    }
  }

  revalidatePath(`/apply/${periodId}`)
  revalidatePath("/dashboard")

  return {
    success: true,
    message: "Pendaftaran beasiswa Anda berhasil dikirim!",
  }
}

// ---------------------------------------------------------------------------
// 3. Upload Document
// ---------------------------------------------------------------------------
export async function uploadDocumentAction(
  formData: FormData
): Promise<ActionResponse<{ id: string; jenis: string; storage_path: string }>> {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) {
    return { success: false, error: "Sesi telah berakhir. Silakan masuk kembali." }
  }

  const file = formData.get("file") as File | null
  const jenis = formData.get("jenis") as string | null
  const applicationId = formData.get("applicationId") as string | null
  const periodId = formData.get("periodId") as string | null

  if (!file || !jenis || !applicationId || !periodId) {
    return { success: false, error: "Parameter unggahan berkas tidak lengkap." }
  }

  // Validate file size (max 5MB)
  const MAX_SIZE = 5 * 1024 * 1024
  if (file.size > MAX_SIZE) {
    return {
      success: false,
      error: "Ukuran berkas melebihi batas maksimal 5 MB.",
    }
  }

  // Validate MIME type
  const allowedTypes = ["application/pdf", "image/jpeg", "image/png"]
  if (!allowedTypes.includes(file.type)) {
    return {
      success: false,
      error: "Format berkas tidak didukung. Harap gunakan PDF, JPG, atau PNG.",
    }
  }

  const editable = await getEditableApplication(supabase, applicationId, periodId, user.id)
  if (!editable.success) return { success: false, error: editable.error }

  // Sanitize file name & generate storage path
  const sanitizedName = file.name.replace(/[^a-zA-Z0-9.-]/g, "_")
  const storagePath = `${periodId}/${user.id}/${encodeURIComponent(jenis)}/${Date.now()}_${sanitizedName}`

  const bytes = await file.arrayBuffer()
  const buffer = Buffer.from(bytes)

  const { error: storageErr } = await supabase.storage
    .from("documents")
    .upload(storagePath, buffer, {
      contentType: file.type,
      upsert: true,
    })

  if (storageErr) {
    console.error("Storage upload error:", storageErr)
    return {
      success: false,
      error: "Gagal menyimpan berkas ke server: " + storageErr.message,
    }
  }

  // Check if document of this jenis already exists for this application
  const { data: existingDoc } = await supabase
    .from("documents")
    .select("id, storage_path")
    .eq("application_id", applicationId)
    .eq("jenis", jenis)
    .maybeSingle()

  let docId = existingDoc?.id

  if (existingDoc) {
    // Update existing document record
    const { error: dbErr } = await supabase
      .from("documents")
      .update({
        storage_path: storagePath,
        status_verifikasi: "pending",
        catatan: null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", existingDoc.id)

    if (dbErr) {
      return { success: false, error: "Gagal memperbarui catatan dokumen." }
    }
  } else {
    // Insert new document record
    const { data: newDoc, error: dbErr } = await supabase
      .from("documents")
      .insert({
        application_id: applicationId,
        jenis,
        storage_path: storagePath,
        status_verifikasi: "pending",
      })
      .select("id")
      .single()

    if (dbErr || !newDoc) {
      return { success: false, error: "Gagal menyimpan metadata dokumen." }
    }
    docId = newDoc.id
  }

  if (
    editable.application.status !== "draft" &&
    editable.application.status !== "rejected"
  ) {
    const { error: statusError } = await supabase
      .from("applications")
      .update({ status: "rejected", updated_at: new Date().toISOString() })
      .eq("id", applicationId)
      .eq("user_id", user.id)
      .eq("status", editable.application.status)
    if (statusError) {
      console.error("Error marking application for revision:", statusError)
      return { success: false, error: "Berkas tersimpan, tetapi status revisi gagal diperbarui." }
    }
  }

  revalidatePath(`/apply/${periodId}`)

  return {
    success: true,
    message: "Berkas berhasil diunggah",
    data: {
      id: docId!,
      jenis,
      storage_path: storagePath,
    },
  }
}

// ---------------------------------------------------------------------------
// 4. Get Short-lived Signed URL for Document Preview
// ---------------------------------------------------------------------------
export async function getDocumentSignedUrlAction(
  documentId: string
): Promise<ActionResponse<{ signedUrl: string }>> {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) {
    return { success: false, error: "Sesi telah berakhir. Silakan masuk kembali." }
  }

  const { data: document, error: documentError } = await supabase
    .from("documents")
    .select("id, application_id, storage_path")
    .eq("id", documentId)
    .maybeSingle()

  if (documentError || !document) {
    return { success: false, error: "Berkas tidak ditemukan." }
  }

  const { data: application, error: applicationError } = await supabase
    .from("applications")
    .select("id")
    .eq("id", document.application_id)
    .eq("user_id", user.id)
    .maybeSingle()

  if (applicationError || !application) {
    return { success: false, error: "Anda tidak memiliki akses ke berkas ini." }
  }

  const { data, error } = await supabase.storage
    .from("documents")
    .createSignedUrl(document.storage_path, 300)

  if (error || !data) {
    return {
      success: false,
      error: "Tidak dapat membuka preview berkas: " + (error?.message || "File tidak ditemukan"),
    }
  }

  return {
    success: true,
    data: { signedUrl: data.signedUrl },
  }
}

// ---------------------------------------------------------------------------
// 5. Delete Document
// ---------------------------------------------------------------------------
export async function deleteDocumentAction(
  documentId: string,
  periodId: string
): Promise<ActionResponse> {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) {
    return { success: false, error: "Sesi telah berakhir." }
  }

  const { data: document, error: documentError } = await supabase
    .from("documents")
    .select("id, application_id, storage_path")
    .eq("id", documentId)
    .maybeSingle()
  if (documentError || !document) {
    return { success: false, error: "Berkas tidak ditemukan." }
  }

  const editable = await getEditableApplication(
    supabase,
    document.application_id,
    periodId,
    user.id
  )
  if (!editable.success) return { success: false, error: editable.error }

  if (
    editable.application.status !== "draft" &&
    editable.application.status !== "rejected"
  ) {
    const { error: statusError } = await supabase
      .from("applications")
      .update({ status: "rejected", updated_at: new Date().toISOString() })
      .eq("id", editable.application.id)
      .eq("user_id", user.id)
      .eq("status", editable.application.status)
    if (statusError) {
      return { success: false, error: "Status pengajuan tidak berhasil disiapkan untuk revisi." }
    }
  }

  const { error: storageError } = await supabase.storage
    .from("documents")
    .remove([document.storage_path])
  if (storageError) {
    return { success: false, error: "Gagal menghapus berkas dari penyimpanan." }
  }

  // Remove from DB
  const { error } = await supabase
    .from("documents")
    .delete()
    .eq("id", documentId)
    .eq("application_id", document.application_id)

  if (error) {
    return { success: false, error: "Gagal menghapus berkas: " + error.message }
  }

  revalidatePath(`/apply/${periodId}`)
  return { success: true, message: "Berkas berhasil dihapus" }
}
