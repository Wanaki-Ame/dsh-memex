export function buildPromptSections(store, { profileOrder = 0, indexOrder = 0 } = {}) {
  return [
    {
      name: 'memex-profile',
      order: profileOrder,
      interpolate: false,
      // DSH trims each section's boundary whitespace; a zero-width guard keeps
      // the newline that separates this block from the next section.
      text: () => {
        const text = store.renderProfile()
        return text ? `${text}\n\u200B` : ''
      },
    },
    {
      name: 'memex-index',
      order: indexOrder,
      interpolate: false,
      // Keep the prompt section stable across L2/L3 record changes; version and
      // counts remain available through memex_index and status.
      text: () => `${store.renderIndex({ includeMeta: false }).text}\n\u200B`,
    },
  ]
}
