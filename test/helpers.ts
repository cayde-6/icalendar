/** Undo RFC 5545 line folding so assertions can match whole content lines. */
export const unfold = (ics: string): string => ics.replace(/\r\n[ \t]/g, '')
