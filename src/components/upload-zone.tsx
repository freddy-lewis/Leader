import { useRef } from "react"
import { UploadIcon } from "lucide-react"
import { toast } from "react-toastify"

import { Button } from "@/components/ui/button"
import { toDataset, type Dataset } from "@/lib/csv"

export function UploadButton({ onLoad, label = "Upload CSV" }: { onLoad: (data: Dataset) => void; label?: string }) {
  const inputRef = useRef<HTMLInputElement>(null)

  async function handleFile(file: File | undefined) {
    if (!file) return
    if (!/\.csv$/i.test(file.name) && file.type !== "text/csv") {
      toast.error(`“${file.name}” doesn’t look like a CSV file.`)
      return
    }
    try {
      onLoad(toDataset(file.name, await file.text()))
    } catch (e) {
      toast.error(`Couldn’t read “${file.name}”: ${e instanceof Error ? e.message : "unknown error"}`)
    }
  }

  return (
    <>
      <Button onClick={() => inputRef.current?.click()} title="Guests are saved to the Leader database on this computer">
        <UploadIcon />
        {label}
      </Button>
      <input
        ref={inputRef}
        type="file"
        accept=".csv,text/csv"
        className="hidden"
        onChange={(e) => {
          handleFile(e.target.files?.[0])
          e.target.value = ""
        }}
      />
    </>
  )
}
