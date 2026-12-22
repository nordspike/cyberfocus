import { useState } from "react"

import type { Program } from "@/api/program"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog"

/** The firm this computer works for, from its org.json, with the staff notice in English and in formal Estonian. */
export type Team = {
  name: string
  contact: string
  notice: number
  en: string
  et: string
  acked: boolean
  /** The firm names a CRM, so Tasks is there. */
  tasks: boolean
}

const WORDS = {
  et: { read: "Olen teate läbi lugenud", lang: "Eesti" },
  en: { read: "I have read this", lang: "English" },
}

/**
 * The firm's notice (GDPR Art. 13), shown before the first run and before anything is recorded, and again when the
 * firm sends a newer one. It does not go away by itself; "I have read this" keeps that it was read on this computer.
 * Estonian first: the notice is owed in Estonian. No consent is asked for: the footing is the firm's legitimate interest.
 */
export function FirmNotice({ program, team }: { program: Program; team: Team }) {
  const [lang, setLang] = useState<"et" | "en">("et")
  const [said, setSaid] = useState("")
  const [busy, setBusy] = useState(false)
  const read = async () => {
    setBusy(true)
    const out = await program.send("/api/team/ack", { notice: team.notice })
    setSaid(typeof out === "string" ? out : "")
    setBusy(false)
  }
  return (
    <Dialog open>
      <DialogContent
        showCloseButton={false}
        aria-describedby={undefined}
        className="text-base sm:max-w-2xl"
        onEscapeKeyDown={(e) => e.preventDefault()}
        onInteractOutside={(e) => e.preventDefault()}
      >
        <DialogTitle className="text-lg font-semibold">A notice from {team.name}</DialogTitle>
        <p className="flex gap-2">
          {(["et", "en"] as const).map((l) => (
            <Button key={l} variant={l === lang ? "default" : "outline"} aria-pressed={l === lang} onClick={() => setLang(l)}>
              {WORDS[l].lang}
            </Button>
          ))}
        </p>
        <div lang={lang} className="grid max-h-[55vh] gap-3 overflow-auto pr-2 leading-relaxed">
          {team[lang].split(/\n\s*\n/).map((p, i) => (
            <p key={i} className="whitespace-pre-line">
              {p}
            </p>
          ))}
        </div>
        {said && <p role="alert">{said}</p>}
        <p>
          <Button size="lg" disabled={busy} onClick={() => void read()}>
            {WORDS[lang].read}
          </Button>
        </p>
      </DialogContent>
    </Dialog>
  )
}
