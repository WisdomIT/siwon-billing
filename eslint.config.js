import js from '@eslint/js';
import globals from 'globals';
import reactHooks from 'eslint-plugin-react-hooks';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: ['**/dist/**', '**/node_modules/**', '**/src-tauri/target/**', '**/src-tauri/gen/**'],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['**/*.{ts,tsx}'],
    languageOptions: { globals: { ...globals.browser } },
  },
  {
    files: ['scripts/**/*.mjs', '*.config.{js,ts}'],
    languageOptions: { globals: { ...globals.node } },
  },
  {
    files: ['apps/desktop/src/**/*.{ts,tsx}'],
    plugins: { 'react-hooks': reactHooks },
    rules: reactHooks.configs.recommended.rules,
  },
  {
    // 엔진·명령은 순수 함수: 현재 시각·Date 객체 사용 금지 (AGENTS.md 절대 규칙 2, 4)
    // 시각이 필요하면 호출하는 쪽이 넘긴다(Clock).
    files: ['packages/engine/src/**/*.ts', 'packages/commands/src/**/*.ts'],
    rules: {
      'no-restricted-globals': [
        'error',
        {
          name: 'Date',
          message: "날짜는 'YYYY-MM-DD' 문자열로 다룬다. 엔진은 현재 시각에 접근하지 않는다.",
        },
      ],
    },
  },
);
