import { z } from 'zod'

function numeric(value: unknown) {
  if (typeof value === 'string' && /^-?\d+(?:\.\d+)?$/.test(value)) return Number(value)
  return value
}

export const remoteId = z.preprocess(numeric, z.int().positive())
export const integer = z.preprocess(numeric, z.int())
export const timestamp = integer.nullish().transform((value) => value ?? undefined)
export const decimal = z
  .preprocess(numeric, z.number().nullish())
  .transform((value) => value ?? undefined)
export const flag = z
  .preprocess((value) => {
    if (value === 0 || value === '0') return false
    if (value === 1 || value === '1') return true
    return value
  }, z.boolean().nullish())
  .transform((value) => value ?? undefined)
export const optionalText = z
  .string()
  .nullish()
  .transform((value) => value ?? undefined)
