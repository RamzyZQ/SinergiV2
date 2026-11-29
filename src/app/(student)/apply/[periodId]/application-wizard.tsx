"use client"

import * as React from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import {
  GraduationCap,
  Users,
  Award,
  Upload,
  CheckCircle2,
  AlertCircle,
  FileText,
  Eye,
  Trash2,
  Camera,
  ArrowRight,
  ArrowLeft,
  Save,
  Check,
  Send,
  Loader2,
  FileCheck,
  AlertTriangle,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Progress } from "@/components/ui/progress"
import { StatusBadge } from "@/components/status-badge"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  saveApplicationDraft,
  submitApplication,
  uploadDocumentAction,
  deleteDocumentAction,
} from "./actions"

export interface CriteriaWithScales {
  id: string
  nama: string
  urutan: number
  criteria_scales: Array<{
    id: string
    label: string
  }>
}

export interface ApplicationWizardProps {
  period: {
    id: string
    nama: string
    status: string
    tgl_tutup: string
    kuota: number
  }
  application: {
    id: string
    status: string
    submitted_at: string | null
  }
  canRevise: boolean
  initialProfile: {
    nama: string
    nim: string | null
    prodi: string | null
    semester: number | null
  }
  criteriaList: CriteriaWithScales[]
  initialValues: Record<
    string,
    { nilai_mentah: number | null; selected_scale_id: string | null }
  >
  initialDocuments: Array<{
    id: string
    jenis: string
    storage_path: string
    status_verifikasi: string
    catatan: string | null
    created_at: string
  }>
}

const DEFAULT_DOC_TYPES = [
  {
    jenis: "Transkrip Nilai",
    label: "Transkrip Nilai / KHS Resmi Terakhir",
    desc: "Format PDF atau JPG/PNG scan legalisir (Maks 5 MB)",
    required: true,
  },
  {
    jenis: "Slip Gaji / Bukti Penghasilan",
    label: "Slip Gaji / Surat Keterangan Penghasilan / SKTM",
    desc: "Slip gaji resmi instansi atau surat keterangan dari kelurahan (Maks 5 MB)",
    required: true,
  },
  {
    jenis: "Kartu Tanda Mahasiswa",
    label: "Kartu Tanda Mahasiswa (KTM) / KTP",
    desc: "Foto atau scan KTM aktif berstempel (Maks 5 MB)",
    required: true,
  },
  {
    jenis: "Sertifikat Prestasi",
    label: "Sertifikat Prestasi / Keaktifan Organisasi",
    desc: "Bukti sertifikat lomba akademik/non-akademik atau SK kepengurusan (Opsional)",
    required: false,
  },
]

export function ApplicationWizard({
  period,
  application,
  canRevise,
  initialProfile,
  criteriaList,
  initialValues,
  initialDocuments,
}: ApplicationWizardProps) {
  const router = useRouter()
  const isRevision = canRevise && ["open", "verification"].includes(period.status)
  const isReadOnly =
    !(application.status === "draft" && period.status === "open") &&
    !isRevision

  // Step state (1 to 5)
  const [currentStep, setCurrentStep] = React.useState(1)

  // Profile data
  const [nama, setNama] = React.useState(initialProfile.nama || "")
  const [nim, setNim] = React.useState(initialProfile.nim || "")
  const [prodi, setProdi] = React.useState(initialProfile.prodi || "")
  const [semester, setSemester] = React.useState<number | "">(
    initialProfile.semester ?? ""
  )

  // Criteria values: raw input and the selected student-visible scale
  const [values, setValues] = React.useState<
    Record<
      string,
      { nilai_mentah: number | null; selected_scale_id: string | null }
    >
  >(initialValues)

  // Documents
  const [documents, setDocuments] = React.useState(initialDocuments)

  // Auto-save & Submission state
  const [savingStatus, setSavingStatus] = React.useState<
    "saved" | "saving" | "unsaved" | "error"
  >("saved")
  const [saveError, setSaveError] = React.useState<string | null>(null)
  const [lastSavedTime, setLastSavedTime] = React.useState<string | null>(null)
  const [submitDialogOpen, setSubmitDialogOpen] = React.useState(false)
  const [submitting, setSubmitting] = React.useState(false)
  const submittingRef = React.useRef(false)
  const [submitError, setSubmitError] = React.useState<string | null>(null)
  const [asyncActionMessage, setAsyncActionMessage] = React.useState<string | null>(null)

  // Uploading state per document type
  const [uploadingJenis, setUploadingJenis] = React.useState<string | null>(null)
  const [deletingDocumentId, setDeletingDocumentId] = React.useState<string | null>(null)

  // Classify criteria into steps
  const academicCriteria = criteriaList.filter((c) => {
    const n = c.nama.toLowerCase()
    return (
      n.includes("ipk") ||
      n.includes("akademik") ||
      n.includes("sks") ||
      n.includes("semester") ||
      n.includes("nilai")
    )
  })

  const familyCriteria = criteriaList.filter((c) => {
    const n = c.nama.toLowerCase()
    return (
      n.includes("penghasilan") ||
      n.includes("gaji") ||
      n.includes("keluarga") ||
      n.includes("tanggungan") ||
      n.includes("ekonomi") ||
      n.includes("pbb") ||
      n.includes("listrik")
    )
  })

  const achievementCriteria = criteriaList.filter((c) => {
    const n = c.nama.toLowerCase()
    return (
      n.includes("prestasi") ||
      n.includes("organisasi") ||
      n.includes("lomba") ||
      n.includes("kegiatan") ||
      n.includes("kejuaraan") ||
      n.includes("sertifikat")
    )
  })

  // Catch other criteria that didn't match the keywords
  const otherCriteria = criteriaList.filter(
    (c) =>
      !academicCriteria.includes(c) &&
      !familyCriteria.includes(c) &&
      !achievementCriteria.includes(c)
  )

  // Auto-save logic debounced
  const performSave = React.useCallback(async () => {
    if (isReadOnly) return true

    setSavingStatus("saving")
    setSaveError(null)
    const valuesArray = Object.entries(values).map(([criteria_id, v]) => ({
      criteria_id,
      nilai_mentah: v.nilai_mentah,
      selected_scale_id: v.selected_scale_id,
    }))

    try {
      const res = await saveApplicationDraft({
        application_id: application.id,
        period_id: period.id,
        nama,
        nim,
        prodi,
        semester: typeof semester === "number" ? semester : null,
        values: valuesArray,
      })

      if (res.success && res.data) {
        setSavingStatus("saved")
        setSaveError(null)
        setLastSavedTime(res.data.savedAt)
        return true
      }

      setSavingStatus("error")
      setSaveError(res.error || "Draf gagal disimpan.")
      return false
    } catch (error) {
      console.error("Failed to save application draft:", error)
      setSavingStatus("error")
      setSaveError("Draf gagal disimpan karena gangguan koneksi. Coba kembali.")
      return false
    }
  }, [
    isReadOnly,
    values,
    application.id,
    period.id,
    nama,
    nim,
    prodi,
    semester,
  ])

  const isFirstMount = React.useRef(true)

  // Trigger auto-save on value change with 1.5s debounce
  React.useEffect(() => {
    if (isFirstMount.current) {
      isFirstMount.current = false
      return
    }
    if (isReadOnly) return

    const timer = setTimeout(() => {
      performSave()
    }, 1500)

    return () => clearTimeout(timer)
  }, [nama, nim, prodi, semester, values, performSave, isReadOnly])

  // Handler for scale dropdown change
  const handleScaleSelect = (criterionId: string, scaleId: string) => {
    if (isReadOnly) return
    setSavingStatus("unsaved")
    setValues((prev) => ({
      ...prev,
      [criterionId]: {
        nilai_mentah: null,
        selected_scale_id: scaleId || null,
      },
    }))
  }

  // Handler for direct numeric input
  const handleNumericInput = (criterionId: string, valStr: string) => {
    if (isReadOnly) return
    setSavingStatus("unsaved")
    const num = parseFloat(valStr)
    if (isNaN(num)) {
      setValues((prev) => ({
        ...prev,
        [criterionId]: { nilai_mentah: null, selected_scale_id: null },
      }))
      return
    }

    setValues((prev) => ({
      ...prev,
      [criterionId]: {
        nilai_mentah: num,
        selected_scale_id: null,
      },
    }))
  }

  // Document upload handler
  const handleFileUpload = async (
    e: React.ChangeEvent<HTMLInputElement>,
    jenis: string
  ) => {
    if (isReadOnly) return
    const file = e.target.files?.[0]
    if (!file) return

    setUploadingJenis(jenis)
    const formData = new FormData()
    formData.append("file", file)
    formData.append("jenis", jenis)
    formData.append("applicationId", application.id)
    formData.append("periodId", period.id)

    try {
      const res = await uploadDocumentAction(formData)
      if (res.success && res.data) {
        setAsyncActionMessage(null)
        setDocuments((prev) => {
          const filtered = prev.filter((d) => d.jenis !== jenis)
          return [
            ...filtered,
            {
              id: res.data!.id,
              jenis: res.data!.jenis,
              storage_path: res.data!.storage_path,
              status_verifikasi: "pending",
              catatan: null,
              created_at: new Date().toISOString(),
            },
          ]
        })
      } else {
        setAsyncActionMessage(res.error || "Gagal mengunggah berkas.")
      }
    } catch (error) {
      console.error("Failed to upload application document:", error)
      setAsyncActionMessage("Berkas gagal diunggah karena gangguan koneksi. Coba kembali.")
    } finally {
      setUploadingJenis(null)
      e.target.value = ""
    }
  }

  // Document delete handler
  const handleDeleteDocument = async (docId: string) => {
    if (isReadOnly) return
    if (!confirm("Apakah Anda yakin ingin menghapus berkas ini?")) return

    setDeletingDocumentId(docId)
    try {
      const res = await deleteDocumentAction(docId, period.id)
      if (res.success) {
        setAsyncActionMessage(null)
        setDocuments((prev) => prev.filter((d) => d.id !== docId))
      } else {
        setAsyncActionMessage(res.error || "Gagal menghapus berkas.")
      }
    } catch (error) {
      console.error("Failed to delete application document:", error)
      setAsyncActionMessage("Berkas gagal dihapus karena gangguan koneksi. Coba kembali.")
    } finally {
      setDeletingDocumentId(null)
    }
  }

  // Final submission handler
  const handleFinalSubmit = async () => {
    if (submittingRef.current) return
    submittingRef.current = true
    setSubmitting(true)
    setSubmitError(null)

    try {
      const saved = await performSave()
      if (!saved) {
        setSubmitError("Draf belum berhasil disimpan. Periksa kelengkapan data lalu coba kembali.")
        return
      }

      const res = await submitApplication(application.id, period.id)
      if (res.success) {
        setSubmitDialogOpen(false)
        router.push("/dashboard")
        router.refresh()
      } else {
        setSubmitError(res.error || "Gagal mengirim formulir pendaftaran")
      }
    } catch (error) {
      console.error("Failed to submit application:", error)
      setSubmitError("Pengajuan gagal dikirim karena gangguan koneksi. Coba kembali.")
    } finally {
      submittingRef.current = false
      setSubmitting(false)
    }
  }

  // Calculate completeness for review step
  const totalCriteriaCount = criteriaList.length
  const filledCriteriaCount = Object.values(values).filter(
    (v) => v.nilai_mentah !== null || v.selected_scale_id !== null
  ).length
  const mandatoryDocsCount = DEFAULT_DOC_TYPES.filter((d) => d.required).length
  const uploadedMandatoryDocsCount = DEFAULT_DOC_TYPES.filter(
    (d) => d.required && documents.some((doc) => doc.jenis === d.jenis)
  ).length
  const missingCriteria = criteriaList.filter(
    (criterion) =>
      !values[criterion.id] ||
      (values[criterion.id].nilai_mentah === null &&
        values[criterion.id].selected_scale_id === null)
  )
  const isCriterionMissing = (criterionId: string) =>
    !values[criterionId] ||
    (values[criterionId].nilai_mentah === null &&
      values[criterionId].selected_scale_id === null)
  const missingDocuments = DEFAULT_DOC_TYPES.filter(
    (definition) =>
      definition.required && !documents.some((document) => document.jenis === definition.jenis)
  )
  const isProfileComplete =
    !!nama.trim() &&
    !!nim.trim() &&
    !!prodi.trim() &&
    typeof semester === "number" &&
    Number.isInteger(semester) &&
    semester >= 1 &&
    semester <= 14

  const isFormComplete =
    filledCriteriaCount === totalCriteriaCount &&
    uploadedMandatoryDocsCount === mandatoryDocsCount &&
    isProfileComplete &&
    !documents.some((document) => document.status_verifikasi === "rejected")

  const stepLabels = [
    { num: 1, title: "Akademik", icon: GraduationCap },
    { num: 2, title: "Keluarga", icon: Users },
    { num: 3, title: "Prestasi", icon: Award },
    { num: 4, title: "Dokumen", icon: Upload },
    { num: 5, title: "Review", icon: CheckCircle2 },
  ]

  const progressPercentage = (currentStep / 5) * 100
  const missingProfileFields = [
    !nama.trim() && "Nama lengkap",
    !nim.trim() && "NIM",
    !prodi.trim() && "Program studi",
    !(typeof semester === "number" && Number.isInteger(semester) && semester >= 1 && semester <= 14) &&
      "Semester (1–14)",
  ].filter((field): field is string => Boolean(field))

  return (
    <div className="space-y-6 pb-12 animate-in fade-in-50 duration-300">
      {/* Read-only notification banner */}
      {isReadOnly && (
        <div className="p-4 rounded-xl border border-blue-200 bg-blue-50/80 dark:bg-blue-950/40 dark:border-blue-800 flex items-start gap-3">
          <FileCheck className="size-5 text-blue-600 mt-0.5 shrink-0" />
          <div className="space-y-1">
            <h4 className="text-sm font-semibold text-blue-900 dark:text-blue-200">
              {canRevise
                ? "Pengajuan Memerlukan Perbaikan"
                : application.status !== "draft"
                ? "Formulir Pendaftaran Sudah Terkirim"
                : "Pendaftaran Tidak Lagi Bisa Diubah"}
            </h4>
            <p className="text-xs text-blue-700 dark:text-blue-300">
              {canRevise ? (
                "Perbaikan hanya dapat dilakukan saat periode sedang dibuka atau berada pada tahap verifikasi."
              ) : application.status !== "draft" ? (
                <>
                  Berkas Anda telah diajukan pada{" "}
                  {application.submitted_at
                    ? new Date(application.submitted_at).toLocaleString("id-ID")
                    : "periode aktif"}{" "}
                  dengan status <StatusBadge status={application.status} size="sm" />.
                  Data berada dalam mode hanya baca selama proses verifikasi panitia.
                </>
              ) : (
                "Periode pendaftaran sudah ditutup. Draf masih dapat dilihat, tetapi tidak dapat diubah."
              )}
            </p>
          </div>
        </div>
      )}

      {canRevise && isRevision && (
        <div role="status" className="flex items-start gap-3 rounded-xl border border-amber-300 bg-amber-50/70 p-4 text-amber-950 dark:border-amber-900 dark:bg-amber-950/20 dark:text-amber-100">
          <AlertTriangle className="mt-0.5 size-5 shrink-0" />
          <p className="text-sm">
            Pengajuan dikembalikan untuk diperbaiki. Perbarui data atau berkas yang ditolak, lalu kirim ulang untuk diverifikasi.
          </p>
        </div>
      )}

      {asyncActionMessage && (
        <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-foreground">
          {asyncActionMessage}
        </p>
      )}

      {/* Period Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-2 border-b">
        <div>
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold uppercase text-primary tracking-wider">
              Formulir Pendaftaran Beasiswa
            </span>
            <StatusBadge status={period.status} size="sm" />
          </div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight mt-0.5">
            {period.nama}
          </h1>
        </div>

        {/* Live Auto-save indicator */}
        {!isReadOnly && (
          <div
            role="status"
            aria-live="polite"
            className="flex items-center gap-2 text-xs text-muted-foreground self-start sm:self-auto bg-muted/40 px-3 py-1.5 rounded-full border"
          >
            {savingStatus === "saving" && (
              <>
                <Loader2 className="size-3.5 animate-spin text-primary" />
                <span>Menyimpan draf...</span>
              </>
            )}
            {savingStatus === "saved" && (
              <>
                <Check className="size-3.5 text-emerald-600" />
                <span>
                  {lastSavedTime
                    ? `Tersimpan pukul ${lastSavedTime}`
                    : "Draf tersimpan"}
                </span>
              </>
            )}
            {savingStatus === "unsaved" && (
              <>
                <span className="size-2 rounded-full bg-amber-500 animate-pulse" />
                <span>Perubahan belum disimpan</span>
              </>
            )}
            {savingStatus === "error" && (
              <>
                <AlertTriangle className="size-3.5 text-rose-500" />
                <span className="text-rose-600 font-medium">
                  {saveError || "Gagal simpan"}
                </span>
              </>
            )}
          </div>
        )}
      </div>

      {!isProfileComplete && (
        <div className="flex flex-col gap-3 rounded-xl border border-amber-300 bg-amber-50/70 p-4 text-amber-950 dark:border-amber-900 dark:bg-amber-950/20 dark:text-amber-100 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-sm font-semibold">Profil mahasiswa belum lengkap</p>
            <p className="mt-1 text-xs">
              Lengkapi {missingProfileFields.join(", ")} sebelum pengajuan dapat dikirim agar dokumen seleksi berisi data yang benar.
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={isReadOnly || savingStatus === "saving"}
            onClick={async () => {
              const saved = await performSave()
              if (saved) router.push("/profile")
            }}
          >
            Lengkapi Profil
          </Button>
        </div>
      )}

      {/* Stepper Progress Bar */}
      <div className="space-y-3 bg-card p-4 rounded-xl border shadow-2xs">
        <div className="flex justify-between items-center text-xs font-medium text-muted-foreground px-1">
          <span>Langkah {currentStep} dari 5</span>
          <span>{Math.round(progressPercentage)}% dari alur</span>
        </div>
        <Progress value={progressPercentage} className="h-2" />

        {/* Stepper Buttons */}
        <div className="grid grid-cols-5 gap-1.5 pt-2">
          {stepLabels.map((s) => {
            const isCurrent = currentStep === s.num
            const isDone = currentStep > s.num
            const StepIcon = s.icon

            return (
              <button
                key={s.num}
                type="button"
                onClick={() => setCurrentStep(s.num)}
                aria-current={isCurrent ? "step" : undefined}
                aria-label={`Langkah ${s.num}: ${s.title}`}
                className={`flex min-h-11 flex-col items-center justify-center py-2 px-1 rounded-lg text-xs font-medium transition-all ${
                  isCurrent
                    ? "bg-primary/10 text-primary font-semibold border border-primary/30"
                    : isDone
                    ? "bg-emerald-50 text-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-300"
                    : "text-muted-foreground hover:bg-muted"
                }`}
              >
                <div className="flex items-center gap-1">
                  <StepIcon className="size-3.5" />
                  <span className="hidden sm:inline">{s.title}</span>
                </div>
                <span className="text-[10px] sm:hidden mt-0.5">{s.num}</span>
              </button>
            )
          })}
        </div>
      </div>

      {/* ==================================================================== */}
      {/* STEP 1: DATA AKADEMIK */}
      {/* ==================================================================== */}
      {currentStep === 1 && (
        <Card className="shadow-xs animate-in fade-in-30">
          <CardHeader>
            <div className="flex items-center gap-2 text-primary font-semibold text-sm">
              <GraduationCap className="size-5" />
              <span>Langkah 1: Data Akademik</span>
            </div>
            <CardTitle className="text-lg">Informasi Akademik Mahasiswa</CardTitle>
            <CardDescription>
              Isi data identitas mahasiswa dan kriteria penilaian akademik sesuai transkrip resmi
            </CardDescription>
          </CardHeader>

          <CardContent className="space-y-6">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 p-4 rounded-xl bg-muted/30 border">
              <div className="space-y-1.5">
                <Label htmlFor="nama">Nama Lengkap</Label>
                <Input
                  id="nama"
                  value={nama}
                  onChange={(e) => {
                    setNama(e.target.value)
                    setSavingStatus("unsaved")
                  }}
                  disabled={isReadOnly}
                  placeholder="Contoh: Ahmad Fauzi"
                  aria-invalid={!nama.trim()}
                  aria-describedby="nama-hint"
                />
                <p id="nama-hint" className={`text-xs ${nama.trim() ? "text-muted-foreground" : "text-destructive"}`}>
                  {nama.trim() ? "Pastikan nama sesuai data resmi." : "Nama lengkap wajib diisi sebelum pengajuan dikirim."}
                </p>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="nim">Nomor Induk Mahasiswa (NIM)</Label>
                <Input
                  id="nim"
                  value={nim}
                  onChange={(e) => {
                    setNim(e.target.value)
                    setSavingStatus("unsaved")
                  }}
                  disabled={isReadOnly}
                  placeholder="Contoh: 210101001"
                  aria-invalid={!nim.trim()}
                  aria-describedby="nim-hint"
                />
                <p id="nim-hint" className={`text-xs ${nim.trim() ? "text-muted-foreground" : "text-destructive"}`}>
                  {nim.trim() ? " " : "NIM wajib diisi sebelum pengajuan dikirim."}
                </p>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="prodi">Program Studi</Label>
                <Input
                  id="prodi"
                  value={prodi}
                  onChange={(e) => {
                    setProdi(e.target.value)
                    setSavingStatus("unsaved")
                  }}
                  disabled={isReadOnly}
                  placeholder="Contoh: Sistem Informasi"
                  aria-invalid={!prodi.trim()}
                  aria-describedby="prodi-hint"
                />
                <p id="prodi-hint" className={`text-xs ${prodi.trim() ? "text-muted-foreground" : "text-destructive"}`}>
                  {prodi.trim() ? " " : "Program studi wajib diisi sebelum pengajuan dikirim."}
                </p>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="semester">Semester</Label>
                <Input
                  id="semester"
                  type="number"
                  min="1"
                  max="14"
                  value={semester}
                  onChange={(e) => {
                    setSemester(
                      e.target.value === "" ? "" : parseInt(e.target.value, 10)
                    )
                    setSavingStatus("unsaved")
                  }}
                  disabled={isReadOnly}
                  placeholder="1 - 14"
                  aria-invalid={
                    typeof semester !== "number" ||
                    !Number.isInteger(semester) ||
                    semester < 1 ||
                    semester > 14
                  }
                  aria-describedby="semester-hint"
                />
                <p id="semester-hint" className={`text-xs ${
                  typeof semester === "number" && Number.isInteger(semester) && semester >= 1 && semester <= 14
                    ? "text-muted-foreground"
                    : "text-destructive"
                }`}>
                  {typeof semester === "number" && Number.isInteger(semester) && semester >= 1 && semester <= 14
                    ? "Semester aktif."
                    : "Semester wajib berupa angka 1 sampai 14."}
                </p>
              </div>
            </div>

            {/* Criteria in Academic step */}
            <div className="space-y-4">
              <h4 className="text-sm font-semibold tracking-tight text-foreground border-b pb-2">
                Kriteria Penilaian Akademik
              </h4>

              {academicCriteria.length > 0 ? (
                academicCriteria.map((criterion) => {
                  const currentValue = values[criterion.id]
                  const hasScales =
                    criterion.criteria_scales &&
                    criterion.criteria_scales.length > 0

                  return (
                    <div
                      key={criterion.id}
                      className="p-4 rounded-xl border bg-card space-y-2"
                    >
                      <Label
                        htmlFor={`crit-${criterion.id}`}
                        className="font-semibold text-sm"
                      >
                        {criterion.nama}
                      </Label>

                      {hasScales ? (
                        <div className="space-y-1.5">
                          <select
                            id={`crit-${criterion.id}`}
                            disabled={isReadOnly}
                            value={currentValue?.selected_scale_id ?? ""}
                            aria-invalid={isCriterionMissing(criterion.id)}
                            aria-describedby={`crit-hint-${criterion.id}`}
                            onChange={(e) =>
                              handleScaleSelect(criterion.id, e.target.value)
                            }
                            className={`w-full h-9 rounded-md border bg-background px-3 py-1 text-sm shadow-2xs focus:outline-none focus:ring-2 focus:ring-ring ${
                              isCriterionMissing(criterion.id) ? "border-destructive focus:ring-destructive" : "border-input"
                            }`}
                          >
                            <option value="">-- Pilih Rentang Nilai --</option>
                            {criterion.criteria_scales.map((scale) => (
                              <option key={scale.id} value={scale.id}>
                                {scale.label}
                              </option>
                            ))}
                          </select>
                          <p id={`crit-hint-${criterion.id}`} className={`text-[11px] ${isCriterionMissing(criterion.id) ? "text-destructive" : "text-muted-foreground"}`}>
                            {isCriterionMissing(criterion.id)
                              ? "Kriteria wajib diisi sebelum pengajuan dikirim."
                              : "Pilih rentang nilai yang sesuai dengan transkrip nilai akademik Anda."}
                          </p>
                        </div>
                      ) : (
                        <div className="space-y-1.5">
                          <Input
                            id={`crit-${criterion.id}`}
                            type="number"
                            step="0.01"
                            disabled={isReadOnly}
                            value={currentValue?.nilai_mentah ?? ""}
                            aria-invalid={isCriterionMissing(criterion.id)}
                            aria-describedby={`crit-hint-${criterion.id}`}
                            onChange={(e) =>
                              handleNumericInput(
                                criterion.id,
                                e.target.value
                              )
                            }
                            placeholder="Masukkan nilai (misal: 3.75)"
                          />
                          <p id={`crit-hint-${criterion.id}`} className={`text-[11px] ${isCriterionMissing(criterion.id) ? "text-destructive" : "text-muted-foreground"}`}>
                            {isCriterionMissing(criterion.id)
                              ? "Kriteria wajib diisi sebelum pengajuan dikirim."
                              : "Masukkan angka riil sesuai berkas resmi."}
                          </p>
                        </div>
                      )}
                    </div>
                  )
                })
              ) : (
                <p className="text-xs text-muted-foreground italic">
                  Tidak ada kriteria akademik spesifik yang dikonfigurasi untuk periode ini.
                </p>
              )}
            </div>
          </CardContent>
        </Card>
      )}

      {/* ==================================================================== */}
      {/* STEP 2: DATA KELUARGA & SOSIAL EKONOMI */}
      {/* ==================================================================== */}
      {currentStep === 2 && (
        <Card className="shadow-xs animate-in fade-in-30">
          <CardHeader>
            <div className="flex items-center gap-2 text-primary font-semibold text-sm">
              <Users className="size-5" />
              <span>Langkah 2: Data Sosial Ekonomi Keluarga</span>
            </div>
            <CardTitle className="text-lg">Kondisi Ekonomi & Keluarga</CardTitle>
            <CardDescription>
              Isi informasi penghasilan dan tanggungan orang tua sesuai dokumen pendukung.
            </CardDescription>
          </CardHeader>

          <CardContent className="space-y-6">
            <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 text-amber-800 dark:text-amber-200 text-xs leading-relaxed flex items-start gap-2.5">
              <AlertCircle className="size-4 shrink-0 mt-0.5" />
              <div>
                <strong>Perlindungan Data Sensitif:</strong> Data ekonomi keluarga hanya dipergunakan untuk perangkingan sistem SPK beasiswa. Data ini bersifat rahasia dan tidak dipublikasikan ke mahasiswa lain.
              </div>
            </div>

            <div className="space-y-4">
              {familyCriteria.length > 0 ? (
                familyCriteria.map((criterion) => {
                  const currentValue = values[criterion.id]
                  const hasScales =
                    criterion.criteria_scales &&
                    criterion.criteria_scales.length > 0

                  return (
                    <div
                      key={criterion.id}
                      className="p-4 rounded-xl border bg-card space-y-2"
                    >
                      <Label
                        htmlFor={`crit-${criterion.id}`}
                        className="font-semibold text-sm"
                      >
                        {criterion.nama}
                      </Label>

                      {hasScales ? (
                        <div className="space-y-1.5">
                          <select
                            id={`crit-${criterion.id}`}
                            disabled={isReadOnly}
                            value={currentValue?.selected_scale_id ?? ""}
                            aria-invalid={isCriterionMissing(criterion.id)}
                            aria-describedby={`crit-hint-${criterion.id}`}
                            onChange={(e) =>
                              handleScaleSelect(criterion.id, e.target.value)
                            }
                            className={`w-full h-9 rounded-md border bg-background px-3 py-1 text-sm shadow-2xs focus:outline-none focus:ring-2 focus:ring-ring ${
                              isCriterionMissing(criterion.id) ? "border-destructive focus:ring-destructive" : "border-input"
                            }`}
                          >
                            <option value="">-- Pilih Rentang Penghasilan / Kategori --</option>
                            {criterion.criteria_scales.map((scale) => (
                              <option key={scale.id} value={scale.id}>
                                {scale.label}
                              </option>
                            ))}
                          </select>
                          <p id={`crit-hint-${criterion.id}`} className={`text-[11px] ${isCriterionMissing(criterion.id) ? "text-destructive" : "text-muted-foreground"}`}>
                            {isCriterionMissing(criterion.id)
                              ? "Kriteria wajib diisi sebelum pengajuan dikirim."
                              : "Pilih opsi yang paling sesuai dengan dokumen slip gaji atau SKTM terlampir."}
                          </p>
                        </div>
                      ) : (
                        <div className="space-y-1.5">
                          <Input
                            id={`crit-${criterion.id}`}
                            type="number"
                            disabled={isReadOnly}
                            value={currentValue?.nilai_mentah ?? ""}
                            aria-invalid={isCriterionMissing(criterion.id)}
                            aria-describedby={`crit-hint-${criterion.id}`}
                            onChange={(e) =>
                              handleNumericInput(
                                criterion.id,
                                e.target.value
                              )
                            }
                            placeholder="Contoh: 2000000"
                          />
                          <p id={`crit-hint-${criterion.id}`} className={`text-[11px] ${isCriterionMissing(criterion.id) ? "text-destructive" : "text-muted-foreground"}`}>
                            {isCriterionMissing(criterion.id)
                              ? "Kriteria wajib diisi sebelum pengajuan dikirim."
                              : "Masukkan nominal angka tanpa titik atau koma."}
                          </p>
                        </div>
                      )}
                    </div>
                  )
                })
              ) : (
                <p className="text-xs text-muted-foreground italic">
                  Tidak ada kriteria ekonomi keluarga pada periode ini.
                </p>
              )}
            </div>
          </CardContent>
        </Card>
      )}

      {/* ==================================================================== */}
      {/* STEP 3: PRESTASI & ORGANISASI */}
      {/* ==================================================================== */}
      {currentStep === 3 && (
        <Card className="shadow-xs animate-in fade-in-30">
          <CardHeader>
            <div className="flex items-center gap-2 text-primary font-semibold text-sm">
              <Award className="size-5" />
              <span>Langkah 3: Prestasi & Pengalaman Organisasi</span>
            </div>
            <CardTitle className="text-lg">Kriteria Tambahan & Prestasi</CardTitle>
            <CardDescription>
              Penilaian keaktifan mahasiswa dalam kegiatan ilmiah, kejuaraan, atau organisasi kemahasiswaan
            </CardDescription>
          </CardHeader>

          <CardContent className="space-y-4">
            {achievementCriteria.concat(otherCriteria).length > 0 ? (
              achievementCriteria.concat(otherCriteria).map((criterion) => {
                const currentValue = values[criterion.id]
                const hasScales =
                  criterion.criteria_scales &&
                  criterion.criteria_scales.length > 0

                return (
                  <div
                    key={criterion.id}
                    className="p-4 rounded-xl border bg-card space-y-2"
                  >
                    <Label
                      htmlFor={`crit-${criterion.id}`}
                      className="font-semibold text-sm"
                    >
                      {criterion.nama}
                    </Label>

                    {hasScales ? (
                      <div className="space-y-1.5">
                        <select
                          id={`crit-${criterion.id}`}
                          disabled={isReadOnly}
                          value={currentValue?.selected_scale_id ?? ""}
                          aria-invalid={isCriterionMissing(criterion.id)}
                          aria-describedby={`crit-hint-${criterion.id}`}
                          onChange={(e) =>
                            handleScaleSelect(criterion.id, e.target.value)
                          }
                          className={`w-full h-9 rounded-md border bg-background px-3 py-1 text-sm shadow-2xs focus:outline-none focus:ring-2 focus:ring-ring ${
                            isCriterionMissing(criterion.id) ? "border-destructive focus:ring-destructive" : "border-input"
                          }`}
                        >
                          <option value="">-- Pilih Tingkat Prestasi / Pengalaman --</option>
                          {criterion.criteria_scales.map((scale) => (
                            <option key={scale.id} value={scale.id}>
                              {scale.label}
                            </option>
                          ))}
                        </select>
                        <p id={`crit-hint-${criterion.id}`} className={`text-[11px] ${isCriterionMissing(criterion.id) ? "text-destructive" : "text-muted-foreground"}`}>
                          {isCriterionMissing(criterion.id)
                            ? "Kriteria wajib diisi sebelum pengajuan dikirim."
                            : "Pilih tingkatan capaian prestasi tertinggi yang dibuktikan dengan sertifikat."}
                        </p>
                      </div>
                    ) : (
                      <div className="space-y-1.5">
                        <Input
                          id={`crit-${criterion.id}`}
                          type="number"
                          disabled={isReadOnly}
                          value={currentValue?.nilai_mentah ?? ""}
                          aria-invalid={isCriterionMissing(criterion.id)}
                          aria-describedby={`crit-hint-${criterion.id}`}
                          onChange={(e) =>
                            handleNumericInput(
                              criterion.id,
                              e.target.value
                            )
                          }
                          placeholder="Masukkan angka capaian"
                        />
                        <p id={`crit-hint-${criterion.id}`} className={`text-[11px] ${isCriterionMissing(criterion.id) ? "text-destructive" : "text-muted-foreground"}`}>
                          {isCriterionMissing(criterion.id)
                            ? "Kriteria wajib diisi sebelum pengajuan dikirim."
                            : "Masukkan angka capaian sesuai dokumen pendukung."}
                        </p>
                      </div>
                    )}
                  </div>
                )
              })
            ) : (
              <p className="text-xs text-muted-foreground italic">
                Tidak ada kriteria prestasi tambahan untuk periode ini. Anda dapat lanjut ke langkah berikutnya.
              </p>
            )}
          </CardContent>
        </Card>
      )}

      {/* ==================================================================== */}
      {/* STEP 4: UPLOAD DOKUMEN */}
      {/* ==================================================================== */}
      {currentStep === 4 && (
        <Card className="shadow-xs animate-in fade-in-30">
          <CardHeader>
            <div className="flex items-center gap-2 text-primary font-semibold text-sm">
              <Upload className="size-5" />
              <span>Langkah 4: Unggah Berkas & Dokumen Pendukung</span>
            </div>
            <CardTitle className="text-lg">Dokumen Persyaratan Seleksi</CardTitle>
            <CardDescription>
              Unggah file dokumen asli dalam format PDF, JPG, atau PNG (maksimal 5 MB per berkas)
            </CardDescription>
          </CardHeader>

          <CardContent className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {DEFAULT_DOC_TYPES.map((docDef) => {
                const uploaded = documents.find((d) => d.jenis === docDef.jenis)
                const isUploading = uploadingJenis === docDef.jenis

                return (
                  <div
                    key={docDef.jenis}
                    className="p-4 rounded-xl border bg-card flex flex-col justify-between space-y-3"
                  >
                    <div className="space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-sm">
                          {docDef.label}
                        </span>
                        {docDef.required ? (
                          <span className="text-[10px] font-bold uppercase text-rose-600 bg-rose-50 px-1.5 py-0.5 rounded border border-rose-200">
                            Wajib
                          </span>
                        ) : (
                          <span className="text-[10px] font-medium text-muted-foreground bg-muted px-1.5 py-0.5 rounded">
                            Opsional
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-muted-foreground">
                        {docDef.desc}
                      </p>
                      {!isReadOnly &&
                        docDef.required &&
                        (!uploaded || uploaded.status_verifikasi === "rejected") && (
                          <p
                            id={`doc-error-${docDef.jenis}`}
                            className="text-xs text-destructive"
                          >
                            {uploaded
                              ? "Berkas ini ditolak. Unggah pengganti sebelum mengirim ulang."
                              : "Berkas wajib ini belum diunggah."}
                          </p>
                        )}
                    </div>

                    {/* Upload Status Card / Area */}
                    {uploaded ? (
                      <div className={`p-3 rounded-lg border space-y-2 ${
                        uploaded.status_verifikasi === "rejected"
                          ? "border-destructive/30 bg-destructive/5"
                          : "bg-muted/40"
                      }`}>
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 truncate">
                            <FileText className="size-4 text-primary shrink-0" />
                            <span className="text-xs font-medium truncate">
                              Berkas Telah Diunggah
                            </span>
                          </div>
                          <StatusBadge
                            status={uploaded.status_verifikasi}
                            size="sm"
                          />
                        </div>

                        {uploaded.catatan && (
                          <div className="text-[11px] p-2 rounded bg-destructive/5 text-foreground border border-destructive/30">
                            <strong>Catatan Penolakan:</strong> {uploaded.catatan}
                          </div>
                        )}

                        <div className="flex items-center gap-2 pt-1 border-t">
                          <a
                            href={`/api/student/documents/${uploaded.id}`}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex h-8 items-center justify-center gap-1 rounded-md border border-input bg-background px-2.5 text-xs font-medium shadow-2xs transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          >
                            <Eye className="size-3" />
                            Lihat Berkas
                          </a>

                          {!isReadOnly && (
                            <label className="inline-flex h-8 cursor-pointer items-center justify-center rounded-md border border-input bg-background px-2.5 text-xs font-medium shadow-2xs transition-colors hover:bg-accent hover:text-accent-foreground focus-within:ring-2 focus-within:ring-ring">
                              <input
                                type="file"
                                accept=".pdf,image/jpeg,image/png"
                                aria-invalid={
                                  docDef.required &&
                                  uploaded.status_verifikasi === "rejected"
                                }
                                aria-describedby={
                                  docDef.required &&
                                  uploaded.status_verifikasi === "rejected"
                                    ? `doc-error-${docDef.jenis}`
                                    : undefined
                                }
                                onChange={(e) =>
                                  handleFileUpload(e, docDef.jenis)
                                }
                                className="sr-only"
                                disabled={uploadingJenis !== null}
                              />
                              Ganti Berkas
                            </label>
                          )}

                          {!isReadOnly && (
                            <Button
                              type="button"
                              variant="ghost"
                              size="xs"
                              disabled={deletingDocumentId === uploaded.id}
                              onClick={() => handleDeleteDocument(uploaded.id)}
                              className="text-rose-600 hover:text-rose-700 hover:bg-rose-50 gap-1 text-xs ml-auto"
                            >
                              {deletingDocumentId === uploaded.id ? (
                                <Loader2 className="size-3 animate-spin" />
                              ) : (
                                <Trash2 className="size-3" />
                              )}
                              {deletingDocumentId === uploaded.id ? "Menghapus..." : "Hapus"}
                            </Button>
                          )}
                        </div>
                      </div>
                    ) : (
                      <div className="border border-dashed rounded-lg p-4 text-center bg-muted/10 hover:bg-muted/30 transition-colors flex flex-col items-center justify-center gap-2">
                        {isUploading ? (
                          <div className="flex items-center gap-2 text-xs text-primary font-medium py-2">
                            <Loader2 className="size-4 animate-spin" />
                            <span>Mengunggah berkas...</span>
                          </div>
                        ) : (
                          <>
                            <Upload className="size-6 text-muted-foreground/80" />
                            <div className="space-y-0.5">
                              <span className="text-xs font-medium text-foreground block">
                                Tarik berkas ke sini atau pilih
                              </span>
                              <span className="text-[10px] text-muted-foreground block">
                                PDF, JPG, PNG hingga 5MB
                              </span>
                            </div>

                            {!isReadOnly && (
                              <div className="flex items-center gap-2 pt-1">
                                <label className="cursor-pointer">
                                  <input
                                    type="file"
                                    accept=".pdf,image/jpeg,image/png"
                                    aria-invalid={docDef.required}
                                    aria-describedby={
                                      docDef.required ? `doc-error-${docDef.jenis}` : undefined
                                    }
                                    onChange={(e) =>
                                      handleFileUpload(e, docDef.jenis)
                                    }
                                    className="hidden"
                                    disabled={isReadOnly || uploadingJenis !== null}
                                  />
                                  <span className="inline-flex items-center justify-center rounded-lg border border-border bg-background px-2.5 py-1 text-xs font-medium hover:bg-muted transition-colors">
                                    Pilih Berkas
                                  </span>
                                </label>

                                {/* Mobile camera capture button */}
                                <label className="cursor-pointer sm:hidden">
                                  <input
                                    type="file"
                                    accept="image/*"
                                    capture="environment"
                                    aria-invalid={docDef.required}
                                    aria-describedby={
                                      docDef.required ? `doc-error-${docDef.jenis}` : undefined
                                    }
                                    onChange={(e) =>
                                      handleFileUpload(e, docDef.jenis)
                                    }
                                    className="hidden"
                                    disabled={isReadOnly || uploadingJenis !== null}
                                  />
                                  <span className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium hover:bg-muted transition-colors">
                                    <Camera className="size-3" />
                                    Foto
                                  </span>
                                </label>
                              </div>
                            )}
                          </>
                        )}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          </CardContent>
        </Card>
      )}

      {/* ==================================================================== */}
      {/* STEP 5: REVIEW & KIRIM */}
      {/* ==================================================================== */}
      {currentStep === 5 && (
        <Card className="shadow-xs animate-in fade-in-30">
          <CardHeader>
            <div className="flex items-center gap-2 text-primary font-semibold text-sm">
              <CheckCircle2 className="size-5" />
              <span>Langkah 5: Ringkasan & Konfirmasi Pengajuan</span>
            </div>
            <CardTitle className="text-lg">Review Data Pendaftaran</CardTitle>
            <CardDescription>
              Periksa kembali seluruh data dan kelengkapan dokumen sebelum mengirimkan pendaftaran
            </CardDescription>
          </CardHeader>

          <CardContent className="space-y-6">
            {/* Checklist Box */}
            <div
              className={`p-4 rounded-xl border flex items-start gap-3 ${
                isFormComplete
                  ? "bg-emerald-50/70 border-emerald-200 dark:bg-emerald-950/20 dark:border-emerald-900"
                  : "bg-amber-50/70 border-amber-200 dark:bg-amber-950/20 dark:border-amber-900"
              }`}
            >
              {isFormComplete ? (
                <CheckCircle2 className="size-5 text-emerald-600 shrink-0 mt-0.5" />
              ) : (
                <AlertTriangle className="size-5 text-amber-600 shrink-0 mt-0.5" />
              )}
              <div className="space-y-1">
                <h4
                  className={`text-sm font-bold ${
                    isFormComplete
                      ? "text-emerald-900 dark:text-emerald-300"
                      : "text-amber-900 dark:text-amber-300"
                  }`}
                >
                  {isFormComplete
                    ? "Semua Persyaratan Lengkap & Siap Diajukan"
                    : "Terdapat Data atau Berkas yang Belum Dilengkapi"}
                </h4>
                <p className="text-xs text-muted-foreground">
                  Kriteria terisi: {filledCriteriaCount} dari {totalCriteriaCount} |
                  Dokumen wajib: {uploadedMandatoryDocsCount} dari{" "}
                  {mandatoryDocsCount}
                </p>
              </div>
            </div>

            {!isFormComplete && (
              <ul
                role="alert"
                className="list-disc space-y-1 rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-foreground"
              >
                {missingProfileFields.length > 0 && (
                  <li>Lengkapi data profil: {missingProfileFields.join(", ")}.</li>
                )}
                {missingCriteria.length > 0 && (
                  <li>Isi kriteria berikut: {missingCriteria.map((criterion) => criterion.nama).join(", ")}.</li>
                )}
                {missingDocuments.length > 0 && (
                  <li>Unggah dokumen wajib: {missingDocuments.map((document) => document.jenis).join(", ")}.</li>
                )}
                {documents.some((document) => document.status_verifikasi === "rejected") && (
                  <li>Ganti dokumen yang ditolak panitia sebelum mengirim ulang.</li>
                )}
              </ul>
            )}

            {/* Summary Grid */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Identity summary */}
              <div className="p-4 rounded-xl border bg-muted/20 space-y-2">
                <h5 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  Identitas Pelamar
                </h5>
                <div className="text-xs space-y-1">
                  <div className="flex justify-between py-1 border-b">
                    <span className="text-muted-foreground">Nama:</span>
                    <span className="font-semibold text-foreground">{nama || "-"}</span>
                  </div>
                  <div className="flex justify-between py-1 border-b">
                    <span className="text-muted-foreground">NIM:</span>
                    <span className="font-semibold text-foreground">{nim || "-"}</span>
                  </div>
                  <div className="flex justify-between py-1 border-b">
                    <span className="text-muted-foreground">Prodi:</span>
                    <span className="font-semibold text-foreground">{prodi || "-"}</span>
                  </div>
                  <div className="flex justify-between py-1">
                    <span className="text-muted-foreground">Semester:</span>
                    <span className="font-semibold text-foreground">
                      {semester || "-"}
                    </span>
                  </div>
                </div>
              </div>

              {/* Document checklist */}
              <div className="p-4 rounded-xl border bg-muted/20 space-y-2">
                <h5 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  Kelengkapan Berkas
                </h5>
                <div className="text-xs space-y-1.5">
                  {DEFAULT_DOC_TYPES.map((d) => {
                    const isUploaded = documents.some((doc) => doc.jenis === d.jenis)
                    return (
                      <div
                        key={d.jenis}
                        className="flex items-center justify-between py-1 border-b last:border-b-0"
                      >
                        <span className="truncate max-w-[200px]">{d.jenis}</span>
                        {isUploaded ? (
                          <span className="flex items-center gap-1 text-emerald-600 font-semibold text-[11px]">
                            <Check className="size-3" />
                            Terunggah
                          </span>
                        ) : d.required ? (
                          <span className="text-rose-600 font-semibold text-[11px]">
                            Belum Ada
                          </span>
                        ) : (
                          <span className="text-muted-foreground text-[11px]">
                            Opsional
                          </span>
                        )}
                      </div>
                    )
                  })}
                </div>
              </div>
            </div>

            {/* Criteria summary */}
            <div className="border rounded-xl p-4 bg-muted/10 space-y-2">
              <h5 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                Ringkasan Isian Kriteria
              </h5>
              <div className="divide-y text-xs">
                {criteriaList.map((c) => {
                  const val = values[c.id]
                  const scale = c.criteria_scales.find(
                    (s) => s.id === val?.selected_scale_id
                  )
                  const displayValue = scale?.label ??
                    (val?.nilai_mentah !== null && val?.nilai_mentah !== undefined
                      ? `Nilai: ${val.nilai_mentah}`
                      : "Belum diisi")

                  return (
                    <div
                      key={c.id}
                      className="py-2 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <span className="font-medium text-foreground block">
                          {c.nama}
                        </span>
                        <span className="text-[11px] text-muted-foreground block">
                          {displayValue}
                        </span>
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>

            {/* Submit Action */}
            {!isReadOnly && (
              <div className="pt-4 border-t flex flex-col sm:flex-row items-center justify-between gap-3">
                <Button
                  type="button"
                  variant="outline"
                  onClick={performSave}
                  className="gap-2 w-full sm:w-auto"
                >
                  <Save className="size-4" />
                  Simpan Draf Sekarang
                </Button>

                <Button
                  type="button"
                  disabled={!isFormComplete || submitting}
                  onClick={() => setSubmitDialogOpen(true)}
                  className="w-full sm:w-auto gap-2 bg-primary font-semibold"
                >
                  <Send className="size-4" />
                  Ajukan Pendaftaran Beasiswa
                </Button>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Stepper Navigation Buttons (Bottom) */}
      <div className="flex items-center justify-between pt-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={async () => {
            if (currentStep === 1) {
              const saved = await performSave()
              if (saved) router.push("/dashboard")
              return
            }
            setCurrentStep((prev) => Math.max(prev - 1, 1))
          }}
          disabled={savingStatus === "saving" || submitting}
          className="gap-1.5 border-border text-primary shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:border-primary hover:bg-primary/10 hover:text-primary hover:shadow-md active:translate-y-0 active:scale-[0.98] focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ArrowLeft className="size-4" />
          {currentStep === 1 ? "Kembali ke Dashboard" : "Sebelumnya"}
        </Button>

        {currentStep < 5 ? (
          <Button
            type="button"
            size="sm"
            onClick={() => setCurrentStep((prev) => Math.min(prev + 1, 5))}
            className="gap-1.5"
          >
            Selanjutnya
            <ArrowRight className="size-4" />
          </Button>
        ) : (
          <Link href="/dashboard">
            <Button variant="ghost" size="sm">
              Kembali ke Dashboard
            </Button>
          </Link>
        )}
      </div>

      {/* Confirmation Dialog before Final Submit */}
      <Dialog open={submitDialogOpen} onOpenChange={setSubmitDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <div className="size-10 rounded-full bg-amber-100 text-amber-700 flex items-center justify-center mx-auto mb-2">
              <AlertTriangle className="size-5" />
            </div>
            <DialogTitle className="text-center">
              Konfirmasi Pengiriman Pendaftaran
            </DialogTitle>
            <DialogDescription className="text-center pt-1 text-xs sm:text-sm">
              Setelah dikirim, seluruh data kriteria dan berkas dokumen pendaftaran Anda akan dikunci dan{" "}
              <strong className="text-foreground">TIDAK BISA DIUBAH LAGI</strong>.
              Panitia akan memvalidasi data untuk proses perangkingan metode ELECTRE.
            </DialogDescription>
          </DialogHeader>

          {submitError && (
            <div role="alert" className="p-3 rounded-lg bg-destructive/5 text-foreground border border-destructive/30 text-xs">
              {submitError}
            </div>
          )}

          <DialogFooter className="sm:justify-between gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              disabled={submitting}
              onClick={() => setSubmitDialogOpen(false)}
            >
              Periksa Kembali
            </Button>
            <Button
              type="button"
              disabled={submitting}
              onClick={handleFinalSubmit}
              className="gap-2 bg-primary"
            >
              {submitting ? (
                <>
                  <Loader2 className="size-4 animate-spin" />
                  Mengirimkan...
                </>
              ) : (
                <>
                  <Send className="size-4" />
                  Ya, Kirim Sekarang
                </>
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
