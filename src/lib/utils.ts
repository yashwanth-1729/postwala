/** Joins class names and leaves out the ones that do not apply. */
export const cn = (...names: (string | false | null | undefined)[]): string => names.filter(Boolean).join(" ");
