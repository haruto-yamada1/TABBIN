import { expect, it } from 'vitest'

import { renderSystemPrompt } from './systemPromptPolicy'

it('preserves literal dollar sequences in saved URL data and appends the policy', () => {
  expect(
    renderSystemPrompt('before {{saved_url_context}} after', '$& $$', 'policy'),
  ).toBe('before $& $$ after\n\npolicy')
})
