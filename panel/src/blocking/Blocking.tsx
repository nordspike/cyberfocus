import { Plus, X } from "lucide-react"
import { AnimatePresence, motion } from "motion/react"
import { useRef, useState } from "react"
import type { FormEvent } from "react"

import type { Program, Rule, Status } from "@/api/program"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { soft } from "@/lib/motion"
import { clockAt } from "@/lib/time"
import { Absent, Page } from "@/shell/Page"

type Kind = "sites" | "apps"
/** Makes one change to the list as it then stands. Null when it was taken, or the sentence that says why not. */
type Change = (make: (rule: Rule) => Partial<Rule>, grows?: Kind) => Promise<string | null>

const H2 = "text-lg font-semibold"
const QUIET = "text-sm text-muted-foreground"

type ListProps = {
  kind: Kind
  title: string
  items: string[]
  none: string
  label: string
  placeholder: string
  button: string
  /** Nothing comes off while the list is closed. */
  held: boolean
  change: Change
}

/** One list of names: each can be taken off, and a field adds one, or several at once. */
function Names({ kind, title, items, none, label, placeholder, button, held, change }: ListProps) {
  const [text, setText] = useState("")
  const [wrong, setWrong] = useState<string | null>(null)
  const field = useRef<HTMLInputElement>(null)
  const id = `${kind}-new`
  const add = (e: FormEvent) => {
    e.preventDefault()
    // Sites may come several at once, as pasted links; an app's name may hold spaces, so it comes alone.
    const parts = (kind === "sites" ? text.split(/[\s,]+/) : [text.trim()]).filter(Boolean)
    if (!parts.length) return
    // The field is free at once: what is typed next is its own, and no answer wipes it.
    setText("")
    field.current?.focus()
    void change((rule) => ({ [kind]: [...rule[kind], ...parts] }), kind).then((why) => {
      setWrong(why)
      // Refused, the words come back to be mended, unless new ones were typed meanwhile.
      if (why) setText((typed) => typed || text)
    })
  }
  return (
    <section aria-labelledby={`h-${kind}`}>
      <h2 id={`h-${kind}`} className={H2}>
        {title}
      </h2>
      {items.length === 0 ? (
        <p className="text-muted-foreground">{none}</p>
      ) : (
        // A site or an app put on the list pops in, and one taken off shrinks away (transitions.dev, chip add and remove).
        <ul aria-labelledby={`h-${kind}`} className="mt-2 flex flex-wrap gap-2">
          <AnimatePresence initial={false}>
            {items.map((name) => (
              <motion.li key={name} {...soft("chip")} className="flex items-center gap-1 rounded-lg border py-1 pr-1 pl-3">
                <span className="[overflow-wrap:anywhere]">{name}</span>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={`Remove ${name}`}
                  disabled={held}
                  onClick={async () => setWrong(await change((rule) => ({ [kind]: rule[kind].filter((x) => x !== name) })))}
                >
                  <X />
                </Button>
              </motion.li>
            ))}
          </AnimatePresence>
        </ul>
      )}
      <form noValidate onSubmit={add} className="mt-3 flex flex-wrap gap-2">
        <label htmlFor={id} className="sr-only">
          {label}
        </label>
        <Input
          id={id}
          ref={field}
          value={text}
          onChange={(e) => {
            setText(e.target.value)
            setWrong(null)
          }}
          aria-invalid={wrong ? true : undefined}
          aria-describedby={wrong ? `${id}-wrong` : undefined}
          placeholder={placeholder}
          autoComplete="off"
          className="h-10 min-w-48 flex-1 text-base md:text-base"
        />
        <Button type="submit" variant="outline" size="lg">
          <Plus />
          {button}
        </Button>
        {wrong && (
          <p id={`${id}-wrong`} role="alert" className="basis-full">
            {wrong}
          </p>
        )}
      </form>
    </section>
  )
}

function Hours({ rule, change }: { rule: Rule; change: Change }) {
  // What is typed and not yet set. Without it the fields show the list's own hours.
  const [draft, setDraft] = useState<{ from: string; to: string } | null>(null)
  const { from, to } = draft ?? rule
  const [wrong, setWrong] = useState<string | null>(null)
  const send = async (next: { from: string; to: string }) => {
    const why = await change(() => next)
    setWrong(why)
    if (!why) setDraft(null)
  }
  const set = (e: FormEvent) => {
    e.preventDefault()
    void send({ from, to })
  }
  const time = (id: string, label: string, value: string, onValue: (v: string) => void) => (
    <span className="flex items-center gap-2">
      <label htmlFor={id}>{label}</label>
      <Input
        id={id}
        type="time"
        value={value}
        onChange={(e) => {
          onValue(e.target.value)
          setWrong(null)
        }}
        // The time is typed. The browser's own picker button is left out: two fields would make two buttons of one name.
        className="h-10 w-auto text-base md:text-base [&::-webkit-calendar-picker-indicator]:hidden"
      />
    </span>
  )
  return (
    <section aria-labelledby="h-hours">
      <h2 id="h-hours" className={H2}>
        Daily hours
      </h2>
      <p className={QUIET}>Besides blocks, the list can close every day between two times. Leave them empty for blocks only.</p>
      <form noValidate onSubmit={set} className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
        {time("hours-from", "From", from, (v) => setDraft({ from: v, to }))}
        {time("hours-to", "To", to, (v) => setDraft({ from, to: v }))}
        <Button type="submit" variant="outline" size="lg">
          Set the hours
        </Button>
        {rule.from && (
          <Button type="button" variant="ghost" size="lg" onClick={() => void send({ from: "", to: "" })}>
            Clear the hours
          </Button>
        )}
        {wrong && (
          <p role="alert" className="basis-full">
            {wrong}
          </p>
        )}
      </form>
    </section>
  )
}

const CODE = "rounded border px-1 select-all [overflow-wrap:anywhere]"

function Browser({ status, extension, own, now }: { status: Status; extension: string | null; own: boolean; now: number }) {
  const mac = status.os === "darwin"
  return (
    <section aria-labelledby="h-browser">
      <h2 id="h-browser" className={H2}>
        {own ? "Browsers" : "This browser"}
      </h2>
      {status.gate === "proven" && <p>Every browser on this computer: the listed sites are closed by CYBERFOCUS itself, with no extension.</p>}
      {(status.gate === "written" || status.gate === "obeyed") && (
        <p>
          CYBERFOCUS' own setting is written, but it is not proven in a browser yet.{" "}
          <a href="#settings" className="inline-block min-h-[24px] underline underline-offset-4">
            Settings has the check
          </a>
          . Until it is proven, the extension closes sites:
        </p>
      )}
      {status.gate === "other" && <p>This computer already uses a proxy script of its own, so only a browser with the extension closes sites.</p>}
      {extension ? (
        <p>This browser has the CYBERFOCUS extension. Tabs on closed sites are sent back.</p>
      ) : status.gate === "proven" ? null : (
        <>
          <p>
            {own ? "Sites are closed by the CYBERFOCUS extension, in each browser that has it." : "This browser has no CYBERFOCUS extension, so sites stay open in it."}{" "}
            Three steps, once in each browser:
          </p>
          <ol aria-label="Set up a browser" className="mt-2 grid list-decimal gap-1 pl-6">
            <li>
              Open the extensions page in a browser window: type <code className={CODE}>brave://extensions</code> in its address bar (in Chrome{" "}
              <code className={CODE}>chrome://extensions</code>, in Edge <code className={CODE}>edge://extensions</code>).
            </li>
            <li>Switch on Developer mode, at the top right.</li>
            <li>
              Press Load unpacked and pick this folder: <code className={CODE}>{status.extDir}</code>
              {mac ? ". In the file window, Cmd Shift G takes a pasted path." : ". The file window's address field takes a pasted path."}{" "}
              {own ? "The browser is then named below." : "This page then reloads by itself and says the browser has the extension."}
            </li>
          </ol>
        </>
      )}
      {Object.entries(status.heard).map(([name, at]) => (
        <p key={name} className={QUIET}>
          {now - at < 90_000 ? `${name}: reporting now.` : `${name}: last heard from at ${clockAt(at)}.`}
        </p>
      ))}
      <p className={`mt-2 ${QUIET}`}>
        {status.gate === "proven"
          ? "What this cannot do: while CYBERFOCUS is not running everything is open, and a VPN or a browser with a proxy of its own goes round it."
          : "What this cannot do: a browser without the extension stays open, and so does a private window unless the extension is allowed in it. Switching the extension off opens everything. A browser that cannot take it (Safari, Firefox) can go on the list of apps, and is then closed with the sites."}
      </p>
    </section>
  )
}

type Props = { program: Program; extension: string | null; own: boolean; now: number }

/** The one list of sites and apps that closes in a block, its daily hours, and this browser's part in it. */
export function Blocking({ program, extension, own, now }: Props) {
  const { status, reach } = program
  if (!status || reach === "down") {
    return (
      <Page title="Blocking">
        <Absent reach={reach} what="list" />
      </Page>
    )
  }
  const { rule } = status
  const closed = status.closed && status.until > now
  const change: Change = async (make, grows) => {
    const out = await program.change(make)
    if (typeof out === "string") return out
    if (grows && out.after[grows].length === out.before[grows].length) {
      return grows === "sites"
        ? "Nothing new in that. A site is a name like youtube.com."
        : "Nothing new in that. It is on the list already."
    }
    return null
  }
  const when = `Closed in every block${rule.from ? `, and every day from ${rule.from} to ${rule.to}` : ""}.`
  return (
    <Page title="Blocking">
      {status.ruleDamaged && (
        <p role="alert" className="rounded-lg border border-foreground px-4 py-3">
          The saved list could not be read. It was set aside, and the starter list holds.
        </p>
      )}
      <p>{closed ? `Closed until ${clockAt(status.until)}. The list can grow now, and be cut when it opens.` : when}</p>
      <Names
        kind="sites"
        title="Sites"
        items={rule.sites}
        none="No sites on the list."
        label="A site to close"
        placeholder="A site or a link, or several"
        button="Add the site"
        held={closed}
        change={change}
      />
      <Names
        kind="apps"
        title="Apps"
        items={rule.apps}
        none="No apps on the list."
        label="An app to close"
        placeholder={status.os === "windows" ? "A program's name, like steam" : "An app's name, as the Dock shows it"}
        button="Add the app"
        held={closed}
        change={change}
      />
      <p className={`-mt-3 ${QUIET}`}>
        An app on the list is asked to quit while the list is closed. It is not asked to save first, so list only what holds no work.
      </p>
      <Hours rule={rule} change={change} />
      <Browser status={status} extension={extension} own={own} now={now} />
    </Page>
  )
}
