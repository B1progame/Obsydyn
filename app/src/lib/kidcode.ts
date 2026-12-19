/** Digits of a time code (kidtime.rs has the same number). */
export const DIGITS = 6
/** 123456 as "123 456". */
export const groupCode = (c: string) => c.replace(/\D/g, '').replace(/^(\d{3})(\d+)$/, '$1 $2')
