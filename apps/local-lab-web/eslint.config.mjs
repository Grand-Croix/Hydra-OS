import { reactConfig } from '@repo/eslint-config/react';
import jsxA11y from 'eslint-plugin-jsx-a11y';

export default [
  ...reactConfig,
  jsxA11y.flatConfigs.recommended,
  {
    rules: {
      'jsx-a11y/no-autofocus': 'off',
      'jsx-a11y/click-events-have-key-events': 'off',
      // the picker radio cards nest their label text three elements below the <label>
      'jsx-a11y/label-has-associated-control': ['error', { depth: 3 }],
      // axe accepts a glyph as an accessible name, so only this rule catches a button named "✕"
      'no-restricted-syntax': [
        'error',
        {
          selector:
            "JSXElement[openingElement.name.name='button'][children.length=1] > JSXText[value=/^\\s*[✕↑↓←→]\\s*$/]",
          message: 'a glyph-only button needs IconButton with a label naming its action',
        },
      ],
    },
  },
  {
    ignores: ['dist/**', 'eslint.config.mjs', 'src/routeTree.gen.ts'],
  },
];
