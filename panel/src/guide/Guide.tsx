import { Compass } from "lucide-react"
import { Fragment } from "react"
import type { ReactNode } from "react"

import { Button } from "@/components/ui/button"
import { Kbd } from "@/components/ui/kbd"
import { onMac } from "@/lib/keys"
import { Page } from "@/shell/Page"

const Keys = ({ list }: { list: string[] }) =>
  list.map((k, i) => (
    <Fragment key={k}>
      {i > 0 && " "}
      <Kbd>{k}</Kbd>
    </Fragment>
  ))

function Part({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section aria-labelledby={`g-${id}`} className="grid gap-2">
      <h2 id={`g-${id}`} className="text-lg font-semibold">
        {title}
      </h2>
      {children}
    </section>
  )
}

/** How the app is used, in the app: a few lines for the day, for each screen that needs words, and for this computer. */
export function Guide({ onTour }: { onTour: () => void }) {
  const mac = onMac()
  return (
    <Page
      title="Guide"
      aside={
        <>
          Every key: <Kbd>?</Kbd>
        </>
      }
    >
      <div className="grid max-w-[44rem] gap-8 leading-relaxed">
        <p>
          <Button variant="outline" size="lg" onClick={onTour}>
            <Compass />
            Take the tour
          </Button>
        </p>
        <Part id="day" title="The day">
          <p>
            Today holds three lines at most: the steps that matter today. <Kbd>L</Kbd> puts the caret in the line field, and Enter adds the line.
          </p>
          <p>
            <Kbd>B</Kbd> starts a block on one step. For as long as it runs, the sites and apps on your Blocking list are closed.
          </p>
          <p>
            A block also starts each time CyberFocus opens, on your first open line, unless Settings, On opening, is off. A reload is no opening, and a
            block that runs is kept.
          </p>
          <p>
            <Kbd>B</Kbd> or Enter opens the ritual: what you will do and for how long, the first two minutes, the room. Enter goes from step to
            step. What you write there stays on this computer.
          </p>
          <p>
            A block that ends with an end word ends with a chime, the week's count and a line to say out loud. Settings turns the chime off or
            down.
          </p>
          <p>
            In a block <Kbd>R</Kbd> writes the step again, <Kbd>B</Kbd> is the boring break and <Kbd>E</Kbd> ends it. <Kbd>?</Kbd> lists every key.
          </p>
        </Part>
        <Part id="notes" title="Notes">
          <p>The first line of a note is its title. A note is saved as you write it.</p>
          <p>
            A picture is pasted in, or its file is dropped on the page. A piece of the screen:{" "}
            <Keys list={mac ? ["Ctrl", "Shift", "Cmd", "4"] : ["Win", "Shift", "S"]} />, then <Keys list={[mac ? "Cmd" : "Ctrl", "V"]} />. A press on a
            picture shows it in full size.
          </p>
          <p>A deleted note has Undo for a moment. It is set aside on the disk, never thrown away. Notes stay on this computer, and are in no report.</p>
        </Part>
        <Part id="tasks" title="Tasks">
          <p>
            Your open tasks from the CRM, the nearest date first. Its key is pasted in once and kept on this computer. Press your own name once.
          </p>
          <p>
            A press opens a task. Tick its steps as you go, write a note under it, and mark it done at the end. All of it is kept in the CRM, so the
            team and Hermes see the same task.
          </p>
          <p>Put on Today sets the open task among Today's lines.</p>
        </Part>
        <Part id="blocking" title="Blocking">
          <p>One list of sites and apps. It is closed in every block, and in daily hours if you set them.</p>
          <p>
            On Windows the listed sites are closed in every browser by CyberFocus itself, once a browser has proved it. Until then the CyberFocus
            extension, added once to a browser, closes them. Blocking says how, in three steps.
          </p>
          <p>A listed app is asked to quit, and is not asked to save first: list only what holds no work.</p>
          <p>Settings, Make blocking work: the hours, the proof that your browser obeys, and the apps to close.</p>
        </Part>
        <Part id="record" title="The record">
          <p>
            Week shows the record of this computer: the app in front, the site and the window's title, and when the computer sat idle. Never the keys you
            press, never what is on a page, never a private window.
          </p>
          <p>You can pause it there. The rail says Recording for as long as it runs.</p>
          <p>
            Every half hour at work (every hour on a firm's computer) it asks what you were doing. The answer is part of the record and of the
            report. Pictures of the screen are off unless you switch them on: they stay on this computer, for you alone, and are in no report.
            Settings holds how often, how it asks, and the pictures.
          </p>
          <p>
            Save a report writes one file: the record of the last four weeks, your blocks and lines, and the windows open at that moment with their
            titles. The app sends the record nowhere: the file is yours to send. What your employer sees, beside it, shows that file field by field.
          </p>
        </Part>
        <Part id="updates" title="Updates">
          <p>
            On Windows the app asks once an hour for a newer release, once the update token is kept in Settings. It takes only one signed by Nordspike,
            and then loads this page anew.
          </p>
          <p>Settings says under Version whether this copy is up to date, and Check now asks at once.</p>
        </Part>
        <Part id="windows" title="On Windows">
          <p>CyberFocus opens when you sign in, for as long as Start at login is on in Settings.</p>
          <p>To keep it on the taskbar: open Start, type CyberFocus, right-click it and choose Pin to taskbar.</p>
          <p>A second start opens a second window. Close the one you do not need: both show the same lines.</p>
        </Part>
        <Part id="trouble" title="When a part does not work">
          <p>Settings says of every part whether it works, and what is open now.</p>
          <p>
            Save diagnostics, at its foot, makes one file of what that page shows, the open windows and their titles among it. No token and no key is in
            it. Send it with a line on what you saw.
          </p>
        </Part>
      </div>
    </Page>
  )
}
