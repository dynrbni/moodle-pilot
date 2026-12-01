import { expect, it } from 'vitest'
import { academicAccountKey } from '../src/renderer/src/features/academic/hooks'

it('separates academic query entries by the account identity derived from site and remote user', () => {
  expect(academicAccountKey('account-a')).toEqual(['moodle', 'academic', 'account-a'])
  expect(academicAccountKey('account-a')).not.toEqual(academicAccountKey('account-b'))
  expect(academicAccountKey(undefined)).not.toEqual(academicAccountKey('account-a'))
})
