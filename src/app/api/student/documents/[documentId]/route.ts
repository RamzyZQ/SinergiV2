import { NextResponse } from "next/server"
import { createClient } from "@/lib/supabase/server"

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ documentId: string }> }
) {
  const { documentId } = await params
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) return new NextResponse("Unauthorized", { status: 401 })

  const { data: document, error: documentError } = await supabase
    .from("documents")
    .select("id, application_id, storage_path")
    .eq("id", documentId)
    .maybeSingle()

  if (documentError || !document) {
    return new NextResponse("Berkas tidak ditemukan", { status: 404 })
  }

  const { data: application, error: applicationError } = await supabase
    .from("applications")
    .select("id")
    .eq("id", document.application_id)
    .eq("user_id", user.id)
    .maybeSingle()

  if (applicationError || !application) {
    return new NextResponse("Forbidden", { status: 403 })
  }

  const { data: signedFile, error: signedUrlError } = await supabase.storage
    .from("documents")
    .createSignedUrl(document.storage_path, 300)

  if (signedUrlError || !signedFile) {
    console.error("Failed to create student document URL:", signedUrlError)
    return new NextResponse("Berkas tidak dapat dibuka saat ini", { status: 500 })
  }

  return NextResponse.redirect(signedFile.signedUrl, {
    headers: { "Cache-Control": "no-store" },
  })
}
