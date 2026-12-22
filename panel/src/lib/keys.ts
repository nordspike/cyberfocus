/** A Mac's keyboard, or an iPhone's or iPad's, which print keys the same way. */
export function onMac(platform: string = navigator.platform): boolean {
  return /Mac|iPhone|iPad/.test(platform)
}

/** A key as that keyboard prints it. The letters are the same on both; Escape is "esc" on a Mac. */
export function cap(key: string, mac: boolean = onMac()): string {
  return key === "Esc" && mac ? "esc" : key
}
