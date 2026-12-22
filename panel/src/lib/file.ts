/** Hands a text to the browser as a file to keep. Tests pass their own. */
export type SaveFile = (name: string, text: string) => void

/** Hands what a blob holds to the browser as a file to keep. */
export function saveBlob(name: string, blob: Blob) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement("a")
  a.href = url
  a.download = name
  a.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

export const saveFile: SaveFile = (name, text) => saveBlob(name, new Blob([text], { type: "application/json" }))

/** The text of a file that was picked or dropped. */
export const readText = (file: Blob) =>
  new Promise<string>((done, fail) => {
    const reader = new FileReader()
    reader.onload = () => done(String(reader.result))
    reader.onerror = () => fail(reader.error)
    reader.readAsText(file)
  })

/** A file's bytes as a data: address, the form a picture travels to the program in. */
export const readDataUrl = (file: Blob) =>
  new Promise<string>((done, fail) => {
    const reader = new FileReader()
    reader.onload = () => done(String(reader.result))
    reader.onerror = () => fail(reader.error)
    reader.readAsDataURL(file)
  })
