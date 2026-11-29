"use client"

import * as React from "react"
import { ChevronDown, ChevronRight } from "lucide-react"

interface AuditPayloadCollapsibleProps {
  label: "SEBELUM" | "SESUDAH"
  data: unknown
  variant: "before" | "after"
}

function summarizePayload(data: unknown, byteLength: number): string {
  const sizeLabel =
    byteLength >= 1024 ? `${(byteLength / 1024).toFixed(1)} KB` : `${byteLength} B`

  if (Array.isArray(data)) {
    return `Array (${data.length} item) • ${sizeLabel}`
  }

  if (data !== null && typeof data === "object") {
    const keys = Object.keys(data as Record<string, unknown>)
    const previewKeys = keys.slice(0, 4).join(", ")
    const suffix = keys.length > 4 ? `, +${keys.length - 4} lainnya` : ""
    return `${keys.length} field (${previewKeys}${suffix}) • ${sizeLabel}`
  }

  return sizeLabel
}

export function AuditPayloadCollapsible({
  label,
  data,
  variant,
}: AuditPayloadCollapsibleProps) {
  const serialized = React.useMemo(() => {
    try {
      return JSON.stringify(data, null, 2) ?? ""
    } catch {
      return String(data)
    }
  }, [data])

  const lineCount = React.useMemo(() => serialized.split("\n").length, [serialized])
  const isLarge = serialized.length > 260 || lineCount > 8
  const [expanded, setExpanded] = React.useState(!isLarge)

  const summary = React.useMemo(
    () => summarizePayload(data, serialized.length),
    [data, serialized.length]
  )

  const containerClass =
    variant === "before"
      ? "p-2.5 rounded bg-rose-50/70 border border-rose-200 dark:bg-rose-950/20 dark:border-rose-900/40 text-rose-900 dark:text-rose-300 overflow-x-auto"
      : "p-2.5 rounded bg-emerald-50/70 border border-emerald-200 dark:bg-emerald-950/20 dark:border-emerald-900/40 text-emerald-900 dark:text-emerald-300 overflow-x-auto"

  const labelClass =
    variant === "before"
      ? "font-semibold text-[10px] text-rose-600 dark:text-rose-400"
      : "font-semibold text-[10px] text-emerald-600 dark:text-emerald-400"

  return (
    <div className={containerClass}>
      <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
        <span className={labelClass}>{label}:</span>
        {isLarge && (
          <button
            type="button"
            aria-expanded={expanded}
            onClick={() => setExpanded((prev) => !prev)}
            className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-sans font-medium bg-background/80 border border-current/20 hover:bg-background transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {expanded ? (
              <>
                <ChevronDown className="size-3" />
                Sembunyikan JSON
              </>
            ) : (
              <>
                <ChevronRight className="size-3" />
                Lihat Detail ({summary})
              </>
            )}
          </button>
        )}
      </div>

      {expanded ? (
        <pre className="text-[11px] whitespace-pre-wrap break-all max-h-72 overflow-y-auto">
          {serialized}
        </pre>
      ) : (
        <p className="text-[11px] opacity-80 font-sans">
          Payload diringkas: {summary}
        </p>
      )}
    </div>
  )
}
